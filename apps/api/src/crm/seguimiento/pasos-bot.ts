import type {
  SeguimientoPaso,
  SeguimientoProgreso,
  SeguimientoPasoEstado,
} from "@tres-cielos/shared";
import {
  isCapturaPendienteV2,
  isCapturaPendienteV3,
  isCapturaPendienteV4,
} from "../../conversation/conversation-flow";
import type {
  CamposCapturados,
  ConversacionState,
} from "../../conversation/types";

/**
 * Vista mínima de la conversación que necesita la línea de pasos.
 * Permite reutilizar `isCapturaPendiente*` sin inventar un `ConversacionState`.
 */
export type ConversacionProgreso = Pick<
  ConversacionState,
  "pasoGuion" | "camposCapturados"
> & { guionVersion?: string | null };

type PasoDef = {
  id: string;
  etiqueta: string;
  cumple: (campos: CamposCapturados) => boolean;
  /** No aplica: el lead ya salió del embudo por precio. */
  noAplica?: (campos: CamposCapturados) => boolean;
};

const PASOS_V4: PasoDef[] = [
  {
    id: "fecha",
    etiqueta: "Fecha",
    cumple: (c) => Boolean(c.fechaTentativa),
  },
  { id: "nombre", etiqueta: "Nombre", cumple: (c) => Boolean(c.nombre) },
  { id: "accion", etiqueta: "Cómo seguir", cumple: (c) => Boolean(c.ctaGuion) },
  {
    id: "presupuesto",
    etiqueta: "Rango de presupuesto",
    cumple: (c) => Boolean(c.rangoPresupuestoFuera),
    // Solo se pregunta cuando el lead eligió «fuera de presupuesto».
    noAplica: (c) => c.ctaGuion !== "fuera_presupuesto",
  },
];

const PASOS_V2: PasoDef[] = [
  {
    id: "nombre_fecha",
    etiqueta: "Nombre y fecha",
    cumple: (c) => Boolean(c.nombre && c.fechaTentativa),
  },
  {
    id: "aforo_inversion",
    etiqueta: "Aforo e inversión",
    cumple: (c) => Boolean(c.aforo != null && c.rangoInversion),
    noAplica: (c) => c.rangoInversion === "por_definir",
  },
  {
    id: "accion",
    etiqueta: "Cómo seguir",
    cumple: (c) => Boolean(c.pdfEnviado && c.ctaGuion),
  },
  {
    id: "presupuesto",
    etiqueta: "Rango de presupuesto",
    cumple: (c) => Boolean(c.rangoPresupuestoFuera),
    // Igual que en v4: solo existe si el lead eligió «fuera de presupuesto».
    noAplica: (c) => c.ctaGuion !== "fuera_presupuesto",
  },
];

/** Guion v1: pedía los datos de uno en uno antes de la intención. */
const PASOS_V1: PasoDef[] = [
  { id: "nombre", etiqueta: "Nombre", cumple: (c) => Boolean(c.nombre) },
  {
    id: "ocasion",
    etiqueta: "Ocasión",
    cumple: (c) => Boolean(c.tipoEvento),
  },
  { id: "fecha", etiqueta: "Fecha", cumple: (c) => Boolean(c.fechaTentativa) },
  { id: "aforo", etiqueta: "Aforo", cumple: (c) => c.aforo != null },
  {
    id: "sede",
    etiqueta: "Sede",
    cumple: (c) => Boolean(c.sedeId || c.sedeNombre),
  },
  {
    id: "intencion",
    etiqueta: "Intención",
    cumple: (c) => c.intencionCotizar != null,
  },
];

export function checklistDe(guionVersion: string | null | undefined): PasoDef[] {
  if (guionVersion === "v4") return PASOS_V4;
  if (guionVersion === "v3" || guionVersion === "v2") return PASOS_V2;
  return PASOS_V1;
}

/** Una sola definición de "el bot ya terminó" por versión de guion. */
export function capturaPendiente(conv: ConversacionProgreso): boolean {
  if (conv.guionVersion === "v4") {
    return isCapturaPendienteV4(conv as ConversacionState);
  }
  if (conv.guionVersion === "v3") {
    return isCapturaPendienteV3(conv as ConversacionState);
  }
  // v2 es el guion por defecto: también cubre hilos legacy sin versión guardada.
  return isCapturaPendienteV2(conv as ConversacionState);
}

export function derivarProgresoBot(
  conv: ConversacionProgreso,
): SeguimientoProgreso {
  const campos = conv.camposCapturados ?? {};
  const pasos: SeguimientoPaso[] = checklistDe(conv.guionVersion).map((def) => {
    let estado: SeguimientoPasoEstado = "pendiente";
    if (def.cumple(campos)) estado = "ok";
    else if (def.noAplica?.(campos)) estado = "na";
    return { id: def.id, etiqueta: def.etiqueta, estado };
  });

  const aplicables = pasos.filter((p) => p.estado !== "na");
  const completos = aplicables.filter((p) => p.estado === "ok").length;
  const falta = aplicables
    .filter((p) => p.estado === "pendiente")
    .map((p) => p.etiqueta);

  return {
    pasos,
    completos,
    total: aplicables.length,
    completa: falta.length === 0 && !capturaPendiente(conv),
    falta,
    pasoGuion: conv.pasoGuion ?? null,
    guionVersion: conv.guionVersion ?? null,
  };
}

/** Texto corto para la línea del panel: `3/4 · falta presupuesto`. */
export function lineaProgresoTexto(progreso: SeguimientoProgreso): string {
  const marca = `${progreso.completos}/${progreso.total}`;
  if (progreso.falta.length === 0) return `${marca} · bot completo`;
  const falta = progreso.falta.map((f) => f.toLocaleLowerCase("es-MX"));
  return `${marca} · falta ${listaHumana(falta)}`;
}

function listaHumana(items: string[]): string {
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} y ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}
