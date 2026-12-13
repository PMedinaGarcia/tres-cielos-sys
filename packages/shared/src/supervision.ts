import { z } from "zod";
import type { RolUsuario } from "./auth";
import { ETAPA_COTIZACION } from "./cliente";

/** Roles que pueden ver y actuar en `/supervision`. El asesor queda fuera. */
export const ROLES_SUPERVISION = ["coordinador", "admin"] as const;
export type RolSupervision = (typeof ROLES_SUPERVISION)[number];

export function puedeVerSupervision(rol: RolUsuario): boolean {
  return rol === "coordinador" || rol === "admin";
}

export function puedeActuarSupervision(rol: RolUsuario): boolean {
  return puedeVerSupervision(rol);
}

export const MOTIVO_CALIENTE = [
  "visita",
  "ejecutivo",
  "escalado",
  "listo_para_cotizar",
  "intencion_alta",
  "atencion_general",
] as const;
export type MotivoCaliente = (typeof MOTIVO_CALIENTE)[number];
export const MotivoCalienteSchema = z.enum(MOTIVO_CALIENTE);

export const MOTIVO_CALIENTE_LABEL: Record<MotivoCaliente, string> = {
  visita: "Visita",
  ejecutivo: "Ejecutivo",
  escalado: "Escalado",
  listo_para_cotizar: "Listo para cotizar",
  intencion_alta: "Intención alta",
  atencion_general: "Atención general",
};

export const SEGMENTO_SUPERVISION = [
  "calientes",
  "vencidos",
  "atorados",
  "sin_dueno",
  "abiertos",
] as const;
export type SegmentoSupervision = (typeof SEGMENTO_SUPERVISION)[number];
export const SegmentoSupervisionSchema = z.enum(SEGMENTO_SUPERVISION);

export const SEGMENTO_SUPERVISION_LABEL: Record<SegmentoSupervision, string> = {
  calientes: "Calientes por atender",
  vencidos: "Sin respuesta > 24 h",
  atorados: "Atorados",
  sin_dueno: "Sin dueño",
  abiertos: "Todos abiertos",
};

export const RANGO_ESPERA_HUMANA = ["lt2", "2_12", "12_24", "gt24"] as const;
export type RangoEsperaHumana = (typeof RANGO_ESPERA_HUMANA)[number];
export const RangoEsperaHumanaSchema = z.enum(RANGO_ESPERA_HUMANA);

export const RANGO_ESPERA_HUMANA_LABEL: Record<RangoEsperaHumana, string> = {
  lt2: "< 2 h",
  "2_12": "2–12 h",
  "12_24": "12–24 h",
  gt24: "> 24 h",
};

export const URGENCIA_ESPERA = [
  "ok",
  "media",
  "por_vencer",
  "vencida",
  "sin_espera",
] as const;
export type UrgenciaEspera = (typeof URGENCIA_ESPERA)[number];
export const UrgenciaEsperaSchema = z.enum(URGENCIA_ESPERA);

export const ULTIMO_AUTOR_SUPERVISION = ["prospecto", "bot", "asesor"] as const;
export type UltimoAutorSupervision = (typeof ULTIMO_AUTOR_SUPERVISION)[number];
export const UltimoAutorSupervisionSchema = z.enum(ULTIMO_AUTOR_SUPERVISION);

export const ULTIMO_AUTOR_SUPERVISION_LABEL: Record<
  UltimoAutorSupervision,
  string
> = {
  prospecto: "Cliente",
  bot: "Bot",
  asesor: "Asesor",
};

export const VENTANA_WHATSAPP_FILTRO = ["abierta", "cerrada"] as const;
export type VentanaWhatsAppFiltro = (typeof VENTANA_WHATSAPP_FILTRO)[number];
export const VentanaWhatsAppFiltroSchema = z.enum(VENTANA_WHATSAPP_FILTRO);

export const ESPERA_2H_MS = 2 * 60 * 60 * 1000;
export const ESPERA_12H_MS = 12 * 60 * 60 * 1000;
export const ESPERA_24H_MS = 24 * 60 * 60 * 1000;

export type SenalCalienteInput = {
  ctaGuion?: string | null;
  visitaEstado?: string | null;
  intencionVisita?: boolean | null;
  rutaComercial?: string | null;
  motivoHandoff?: string | null;
  estadoBot?: string | null;
  estadoAtencion?: string | null;
  listoParaCotizar?: boolean | null;
  intencionNivel?: string | null;
};

/**
 * Señales de «caliente» en el orden del riel operativo.
 * Un cliente puede caer en más de una; el primero es el badge principal.
 */
export function motivosCaliente(input: SenalCalienteInput): MotivoCaliente[] {
  const motivos: MotivoCaliente[] = [];
  if (
    input.ctaGuion === "visita" ||
    input.visitaEstado === "solicitada" ||
    input.intencionVisita === true
  ) {
    motivos.push("visita");
  }
  if (
    input.ctaGuion === "ejecutivo" ||
    (input.rutaComercial === "handoff" &&
      input.motivoHandoff === "solicitud_usuario")
  ) {
    motivos.push("ejecutivo");
  }
  if (input.estadoBot === "escalado" || input.estadoAtencion === "escalado") {
    motivos.push("escalado");
  }
  if (input.listoParaCotizar === true) {
    motivos.push("listo_para_cotizar");
  }
  if (input.intencionNivel === "alta") {
    motivos.push("intencion_alta");
  }
  if (input.rutaComercial === "atencion_general") {
    motivos.push("atencion_general");
  }
  return motivos;
}

export function esCaliente(input: SenalCalienteInput): boolean {
  return motivosCaliente(input).length > 0;
}

export type MensajeRelojHumano = {
  autor: string;
  creadoEn: Date | string;
};

export type EsperaHumana = {
  esperaDesde: string | null;
  esperaMs: number | null;
  atorado: boolean;
  huboRespuestaAsesor: boolean;
};

/**
 * Reloj de respuesta humana en horas corridas.
 *
 * - Solo un mensaje `autor = 'asesor'` limpia o reinicia la espera.
 * - Los mensajes del bot no cuentan.
 * - Si el cliente vuelve a escribir después de un asesor, el reloj arranca
 *   en el primer mensaje del cliente posterior a esa respuesta humana.
 */
export function esperaHumana(
  mensajes: MensajeRelojHumano[],
  ahora = Date.now(),
): EsperaHumana {
  const ordenados = [...mensajes].sort(
    (a, b) => fechaMs(a.creadoEn) - fechaMs(b.creadoEn),
  );
  let lastAsesorMs: number | null = null;
  for (const m of ordenados) {
    if (m.autor === "asesor") lastAsesorMs = fechaMs(m.creadoEn);
  }
  let esperaDesdeMs: number | null = null;
  for (const m of ordenados) {
    if (m.autor !== "prospecto") continue;
    const t = fechaMs(m.creadoEn);
    if (lastAsesorMs == null || t > lastAsesorMs) {
      esperaDesdeMs = t;
      break;
    }
  }
  if (esperaDesdeMs == null) {
    return {
      esperaDesde: null,
      esperaMs: null,
      atorado: false,
      huboRespuestaAsesor: lastAsesorMs != null,
    };
  }
  return {
    esperaDesde: new Date(esperaDesdeMs).toISOString(),
    esperaMs: Math.max(0, ahora - esperaDesdeMs),
    atorado: lastAsesorMs != null,
    huboRespuestaAsesor: lastAsesorMs != null,
  };
}

export function rangoEsperaHumana(
  esperaMs: number | null,
): RangoEsperaHumana | null {
  if (esperaMs == null) return null;
  if (esperaMs < ESPERA_2H_MS) return "lt2";
  if (esperaMs < ESPERA_12H_MS) return "2_12";
  if (esperaMs < ESPERA_24H_MS) return "12_24";
  return "gt24";
}

export function urgenciaEspera(esperaMs: number | null): UrgenciaEspera {
  const rango = rangoEsperaHumana(esperaMs);
  if (rango == null) return "sin_espera";
  if (rango === "lt2") return "ok";
  if (rango === "2_12") return "media";
  if (rango === "12_24") return "por_vencer";
  return "vencida";
}

export function formatEsperaHumana(esperaMs: number | null): string {
  if (esperaMs == null) return "Al día";
  if (esperaMs < 60_000) return "< 1 min";
  const min = Math.floor(esperaMs / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  if (h < 48) return resto ? `${h} h ${resto} min` : `${h} h`;
  const d = Math.floor(h / 24);
  const horas = h % 24;
  return horas ? `${d} d ${horas} h` : `${d} d`;
}

export type FilaSupervisionFiltro = {
  caliente: boolean;
  esperaMs: number | null;
  atorado: boolean;
  sinDueno: boolean;
  motivos: MotivoCaliente[];
  asesorAsignadoId: string | null;
  etapaCotizacion: string;
  ventanaWhatsAppAbierta: boolean;
  nombre: string | null;
  telefono: string | null;
};

export function coincideSegmento(
  fila: Pick<
    FilaSupervisionFiltro,
    "caliente" | "esperaMs" | "atorado" | "sinDueno"
  >,
  segmento: SegmentoSupervision,
): boolean {
  switch (segmento) {
    case "calientes":
      return fila.caliente;
    case "vencidos":
      return fila.esperaMs != null && fila.esperaMs >= ESPERA_24H_MS;
    case "atorados":
      return fila.atorado;
    case "sin_dueno":
      return fila.sinDueno;
    case "abiertos":
      return true;
  }
}

export function coincideFiltrosSupervision(
  fila: FilaSupervisionFiltro,
  filtros: {
    segmento?: SegmentoSupervision;
    asesorId?: string;
    motivo?: MotivoCaliente;
    etapa?: string;
    espera?: RangoEsperaHumana;
    ventana?: VentanaWhatsAppFiltro;
    q?: string;
  },
): boolean {
  if (filtros.segmento && !coincideSegmento(fila, filtros.segmento)) {
    return false;
  }
  if (filtros.asesorId === "sin_dueno") {
    if (!fila.sinDueno) return false;
  } else if (filtros.asesorId && fila.asesorAsignadoId !== filtros.asesorId) {
    return false;
  }
  if (filtros.motivo && !fila.motivos.includes(filtros.motivo)) return false;
  if (filtros.etapa && fila.etapaCotizacion !== filtros.etapa) return false;
  if (filtros.espera && rangoEsperaHumana(fila.esperaMs) !== filtros.espera) {
    return false;
  }
  if (filtros.ventana === "abierta" && !fila.ventanaWhatsAppAbierta) {
    return false;
  }
  if (filtros.ventana === "cerrada" && fila.ventanaWhatsAppAbierta) {
    return false;
  }
  const q = normalizarBusqueda(filtros.q);
  if (q) {
    const nombre = normalizarBusqueda(fila.nombre);
    const telefono = normalizarBusqueda(fila.telefono);
    if (!nombre.includes(q) && !telefono.includes(q)) return false;
  }
  return true;
}

function normalizarBusqueda(value?: string | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

export const SupervisionClienteSchema = z.object({
  clienteId: z.string(),
  oportunidadId: z.string(),
  conversacionId: z.string().nullable(),
  nombre: z.string().nullable(),
  telefono: z.string().nullable(),
  asesorAsignadoId: z.string().nullable(),
  asesorNombre: z.string().nullable(),
  sinDueno: z.boolean(),
  motivos: z.array(MotivoCalienteSchema),
  motivoPrincipal: MotivoCalienteSchema.nullable(),
  caliente: z.boolean(),
  etapa: z.string(),
  etapaCotizacion: z.string(),
  etapaLabel: z.string(),
  esperaDesde: z.string().nullable(),
  esperaMs: z.number().nullable(),
  urgencia: UrgenciaEsperaSchema,
  atorado: z.boolean(),
  ultimoAutor: UltimoAutorSupervisionSchema.nullable(),
  ultimoMensajeEn: z.string().nullable(),
  presionadoEn: z.string().nullable(),
  ventanaWhatsAppAbierta: z.boolean(),
  estadoAtencion: z.string(),
  estadoBot: z.string().nullable(),
});
export type SupervisionCliente = z.infer<typeof SupervisionClienteSchema>;

export const SupervisionEjecutivoSchema = z.object({
  asesorId: z.string().nullable(),
  nombre: z.string(),
  calientesEsperando: z.number().int().min(0),
  vencidos24h: z.number().int().min(0),
  esperaMasAntiguaMs: z.number().nullable(),
});
export type SupervisionEjecutivo = z.infer<typeof SupervisionEjecutivoSchema>;

export const SupervisionGrupoSchema = z.object({
  asesorId: z.string().nullable(),
  nombre: z.string(),
  total: z.number().int().min(0),
  calientesEsperando: z.number().int().min(0),
  vencidos24h: z.number().int().min(0),
  esperaMasAntiguaMs: z.number().nullable(),
  clientes: z.array(SupervisionClienteSchema),
});
export type SupervisionGrupo = z.infer<typeof SupervisionGrupoSchema>;

export const SupervisionKpisSchema = z.object({
  calientesEsperando: z.number().int().min(0),
  vencidos24h: z.number().int().min(0),
  porVencer: z.number().int().min(0),
  sinDueno: z.number().int().min(0),
});
export type SupervisionKpis = z.infer<typeof SupervisionKpisSchema>;

export const SupervisionResponseSchema = z.object({
  data: z.object({
    kpis: SupervisionKpisSchema,
    ejecutivos: z.array(SupervisionEjecutivoSchema),
    grupos: z.array(SupervisionGrupoSchema),
  }),
  meta: z.object({
    totalAbiertos: z.number().int().min(0),
    totalFiltrado: z.number().int().min(0),
    generadoEn: z.string(),
    truncado: z.boolean(),
  }),
});
export type SupervisionResponse = z.infer<typeof SupervisionResponseSchema>;

export const ETAPAS_COTIZACION_SUPERVISION = ETAPA_COTIZACION.filter(
  (e) => e !== "ganado" && e !== "perdido",
);

function fechaMs(value: Date | string): number {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}
