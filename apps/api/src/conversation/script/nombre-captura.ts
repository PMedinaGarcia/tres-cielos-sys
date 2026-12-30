import type { PasoGuion } from "../types";
import {
  esNombrePersona,
  extraerAutorreferencia,
  mensajeEsSoloNombre,
  normalizarNombre,
  proporcionNombre,
  terceroAntesDelNombre,
} from "./nombre-reglas";
import type { DetectorNombresLocal } from "./nombre-ner.local";

/**
 * Captura del nombre en el guion.
 *
 * Orden de decisión:
 * 1. Pista explícita (“me llamo X”, “soy X”, “mi nombre es X”).
 * 2. Modelo local NER cuando hay que decidir sobre texto libre.
 * 3. Regla “el mensaje completo es el nombre” (turno enfocado en nombre).
 *
 * El modelo solo propone el fragmento; `normalizarNombre` + `esNombrePersona`
 * deciden qué se guarda, para no persistir frases como “Quiero reservar”.
 */

export type NombreFuente = "pista" | "modelo" | "mensaje";

export interface NombreDetectado {
  nombre: string;
  fuente: NombreFuente;
  score: number;
}

export interface DetectarNombreInput {
  texto: string;
  pasoGuion?: PasoGuion | null;
  /** Nombre ya guardado: el turno solo lo reemplaza con una pista explícita. */
  nombreExistente?: string | null;
  detector?: DetectorNombresLocal | null;
}

/** Pasos donde el nombre es el dato que se está pidiendo. */
const PASOS_DE_NOMBRE = new Set<PasoGuion>(["saludo", "nombre", "nombre_fecha"]);

export function esPasoDeNombre(paso?: PasoGuion | null): boolean {
  return !paso || PASOS_DE_NOMBRE.has(paso);
}

const PISTAS_NOMBRE: RegExp[] = [
  /\b(?:me llamo|mi nombre es|mi nombre|nombre)\s*:?\s+(.+)$/iu,
  /\b(?:yo\s+)?soy\s+(.+)$/iu,
  /\b(?:le habla|habla|le atiende|les saluda)\s+(.+)$/iu,
  /\baqu[ií]\s+(.+)$/iu,
];

/** “soy de Monterrey” habla del origen, no del nombre. */
const ORIGEN_NO_NOMBRE =
  /^(?:de|del|en|desde|para|por|con|sin|un|una|el|la|los|las|muy|mas|más|nuev[oa]|client[ea]|prospect[oa])\b/iu;

/** Extrae el nombre que sigue a una pista explícita del propio mensaje. */
export function nombrePorPista(texto: string): string | null {
  const limpio = texto.replace(/\s+/g, " ").trim();
  if (!limpio) return null;
  for (const patron of PISTAS_NOMBRE) {
    const m = patron.exec(limpio);
    if (!m?.[1]) continue;
    if (ORIGEN_NO_NOMBRE.test(m[1].trim())) continue;
    const candidato = recortarCandidato(m[1]);
    if (candidato && esNombrePersona(candidato)) return candidato;
  }
  return null;
}

/** Corta el fragmento en la primera coma o palabra que cierra la frase. */
function recortarCandidato(fragmento: string): string | null {
  const sinCierre = fragmento.split(/[,.!?;:¡¿]/)[0]?.trim() ?? "";
  if (!sinCierre) return null;
  return normalizarNombre(sinCierre);
}

/**
 * Nombre del turno según reglas + modelo local.
 * Devuelve `null` cuando el mensaje no aporta un nombre utilizable.
 */
export async function detectarNombre(
  input: DetectarNombreInput,
): Promise<NombreDetectado | null> {
  const texto = input.texto?.trim() ?? "";
  if (!texto) return null;

  const porPista = nombrePorPista(texto);
  if (porPista) return { nombre: porPista, fuente: "pista", score: 1 };

  // “Mi esposo Luis y yo Ana”: el nombre propio del prospecto es el de “yo”.
  const auto = extraerAutorreferencia(texto);
  if (auto) {
    const nombre = normalizarNombre(auto);
    if (nombre && esNombrePersona(nombre)) {
      return { nombre, fuente: "pista", score: 1 };
    }
  }

  const pasoDeNombre = esPasoDeNombre(input.pasoGuion);
  const soloNombre = mensajeEsSoloNombre(texto);

  if (input.nombreExistente && !soloNombre) return null;

  if (input.detector) {
    const deteccion = await input.detector.detectar(texto);
    const elegido = elegirEntidad(deteccion.entidades, {
      texto,
      pasoDeNombre,
      soloNombre,
    });
    // Un tercero nombrado (“mi hija Ximena”) no es el contacto del hilo.
    if (elegido && !terceroAntesDelNombre(texto, elegido.nombre)) {
      return { nombre: elegido.nombre, fuente: "modelo", score: elegido.score };
    }
  }

  if (soloNombre) {
    const nombre = normalizarNombre(texto);
    if (nombre && esNombrePersona(nombre) && !terceroAntesDelNombre(texto, nombre)) {
      return { nombre, fuente: "mensaje", score: 1 };
    }
  }

  return null;
}

function elegirEntidad(
  entidades: Array<{ texto: string; score: number }>,
  ctx: { texto: string; pasoDeNombre: boolean; soloNombre: boolean },
): { nombre: string; score: number } | null {
  let mejor: { nombre: string; score: number } | null = null;
  for (const entidad of entidades) {
    const nombre = normalizarNombre(entidad.texto);
    if (!nombre || !esNombrePersona(nombre)) continue;
    const dominio = proporcionNombre(nombre, ctx.texto);
    const cubreMensaje = dominio >= 0.5;

    if (!ctx.pasoDeNombre && !cubreMensaje) continue;
    if (ctx.pasoDeNombre && !cubreMensaje && entidad.score < 0.85) continue;
    if (cubreMensaje && entidad.score < 0.45) continue;
    if (!mejor || entidad.score > mejor.score) {
      mejor = { nombre, score: entidad.score };
    }
  }
  return mejor;
}
