import type {
  ConteosBandeja,
  NivelPrioridad,
  PrioridadHilo,
  SlaEstado,
} from "@tres-cielos/shared";

/**
 * Orden fijo de atención (docs/producto/04 §5.1):
 * escalación → listo para cotizar → calificado sin contactar → resto.
 * La función es pura para poder probarla y para que la lista y el encabezado
 * del hilo pinten exactamente el mismo veredicto.
 */
export type HiloPriorizable = {
  estadoBot: string | null | undefined;
  estadoAtencion: string | null | undefined;
  asesorAsignadoId: string | null | undefined;
  slaVenceEn: string | null | undefined;
  listoParaCotizar: boolean;
  propuestaEnviada: boolean;
  primerContactoHumano: boolean;
  calificado: boolean;
  etapa: string | null | undefined;
  esperandoRespuesta: boolean;
  ultimoContactoEn: string;
};

export type HiloPriorizado<T extends HiloPriorizable> = {
  fila: T;
  prioridad: PrioridadHilo;
};

const NIVEL_ORDEN: Record<NivelPrioridad, number> = {
  critica: 0,
  alta: 1,
  media: 2,
  baja: 3,
  cerrada: 4,
};

/** Base por nivel; el resto del score sólo desempata dentro del nivel. */
const NIVEL_BASE: Record<NivelPrioridad, number> = {
  critica: 1000,
  alta: 700,
  media: 400,
  baja: 100,
  cerrada: 0,
};

const POR_VENCER_MS = 5 * 60 * 1000;

export function priorizarHilo(
  hilo: HiloPriorizable,
  ahora = Date.now(),
): PrioridadHilo {
  const sinDueno = !hilo.asesorAsignadoId;
  const escalado =
    hilo.estadoBot === "escalado" || hilo.estadoAtencion === "escalado";
  const enHumano =
    hilo.estadoBot === "humano" || hilo.estadoAtencion === "en_atencion";
  const sla = fechaMs(hilo.slaVenceEn);
  const slaEstado = estadoSla(sla, ahora, escalado);
  const cerrado =
    hilo.etapa === "ganado" ||
    hilo.etapa === "perdido" ||
    hilo.estadoAtencion === "cerrado";
  // El reloj de SLA nace en la escalación: sin escalado es dato viejo y no manda.
  const slaRelevante = escalado && sla != null;

  const nivel = nivelDe({
    cerrado,
    escalado,
    slaEstado,
    slaRelevante,
    sinDueno,
    listoParaCotizar: hilo.listoParaCotizar && !hilo.propuestaEnviada,
    calificado: hilo.calificado,
    sinContactoHumano: !hilo.primerContactoHumano,
    enHumano,
  });

  const { etiqueta, motivo } = relatoDe({
    sinDueno,
    escalado,
    sla: slaRelevante ? sla : null,
    slaEstado: slaRelevante ? slaEstado : "sin_sla",
    ahora,
    listoParaCotizar: hilo.listoParaCotizar && !hilo.propuestaEnviada,
    calificado: hilo.calificado,
    sinContactoHumano: !hilo.primerContactoHumano,
    enHumano,
    esperandoRespuesta: hilo.esperandoRespuesta,
    cerrado,
  });

  return {
    nivel,
    etiqueta,
    motivo,
    score: scoreDe(nivel, {
      sla: slaRelevante ? sla : null,
      ahora,
      esperandoRespuesta: hilo.esperandoRespuesta,
      ultimoContactoEn: hilo.ultimoContactoEn,
    }),
    slaVenceEn: slaRelevante && sla != null ? new Date(sla).toISOString() : null,
    slaEstado: slaRelevante ? slaEstado : "sin_sla",
    esperandoRespuesta: hilo.esperandoRespuesta,
    sinDueno,
  };
}

export function ordenarPorPrioridad<T extends HiloPriorizable>(
  filas: T[],
  ahora = Date.now(),
): HiloPriorizado<T>[] {
  return filas
    .map((fila) => ({ fila, prioridad: priorizarHilo(fila, ahora) }))
    .sort((a, b) => {
      const nivel = NIVEL_ORDEN[a.prioridad.nivel] - NIVEL_ORDEN[b.prioridad.nivel];
      if (nivel !== 0) return nivel;
      if (b.prioridad.score !== a.prioridad.score) {
        return b.prioridad.score - a.prioridad.score;
      }
      return a.fila.ultimoContactoEn.localeCompare(b.fila.ultimoContactoEn) * -1;
    });
}

export function contarBandeja(
  filas: HiloPriorizable[],
  ahora = Date.now(),
): ConteosBandeja {
  const conteos: ConteosBandeja = {
    urgentes: 0,
    listos: 0,
    sinDueno: 0,
    abiertos: 0,
  };
  for (const fila of filas) {
    const p = priorizarHilo(fila, ahora);
    if (p.nivel === "cerrada") continue;
    conteos.abiertos += 1;
    if (p.nivel === "critica") conteos.urgentes += 1;
    if (p.etiqueta === ETIQUETA_LISTO) conteos.listos += 1;
    if (p.sinDueno) conteos.sinDueno += 1;
  }
  return conteos;
}

export function nivelDe(input: {
  cerrado: boolean;
  escalado: boolean;
  slaEstado: SlaEstado;
  slaRelevante: boolean;
  sinDueno: boolean;
  listoParaCotizar: boolean;
  calificado: boolean;
  sinContactoHumano: boolean;
  enHumano: boolean;
}): NivelPrioridad {
  if (input.cerrado) return "cerrada";
  if (input.slaRelevante && input.slaEstado === "fuera") return "critica";
  if (input.escalado) return "alta";
  if (input.listoParaCotizar) return "alta";
  if (input.sinDueno && input.calificado) return "alta";
  if (input.calificado && input.sinContactoHumano) return "media";
  if (input.enHumano) return "media";
  return "baja";
}

const ETIQUETA_LISTO = "Listo para cotizar";

function relatoDe(input: {
  sinDueno: boolean;
  escalado: boolean;
  sla: number | null;
  slaEstado: SlaEstado;
  ahora: number;
  listoParaCotizar: boolean;
  calificado: boolean;
  sinContactoHumano: boolean;
  enHumano: boolean;
  esperandoRespuesta: boolean;
  cerrado: boolean;
}): { etiqueta: string; motivo: string } {
  if (input.cerrado) return { etiqueta: "Cerrado", motivo: "Etapa terminada" };
  if (input.slaEstado === "fuera") {
    const mins = minutosPasados(input.sla, input.ahora);
    return {
      etiqueta: "Fuera de ventana",
      motivo: `Escalado hace ${mins} min sin contacto humano`,
    };
  }
  if (input.escalado && input.sla != null) {
    return {
      etiqueta: `SLA ${minutosRestantes(input.sla, input.ahora)} min`,
      motivo: "Escalado dentro de la ventana de contacto",
    };
  }
  if (input.escalado) {
    return {
      etiqueta: "Escalado",
      motivo: "Pidió atención humana; aún sin ventana de SLA",
    };
  }
  if (input.listoParaCotizar) {
    return {
      etiqueta: ETIQUETA_LISTO,
      motivo: "El brief está completo y no se envió propuesta",
    };
  }
  if (input.sinDueno && input.calificado) {
    return {
      etiqueta: "Sin dueño",
      motivo: "Lead calificado sin asesor asignado",
    };
  }
  if (input.calificado && input.sinContactoHumano) {
    return {
      etiqueta: "Sin contactar",
      motivo: "Calificado y sin primer mensaje humano",
    };
  }
  if (input.esperandoRespuesta) {
    return {
      etiqueta: "Te espera",
      motivo: "El cliente respondió y el último mensaje es suyo",
    };
  }
  if (input.enHumano) {
    return { etiqueta: "En atención", motivo: "Bot silenciado, hilo en humano" };
  }
  return { etiqueta: "Bot activo", motivo: "Sigue la conversación automática" };
}

function scoreDe(
  nivel: NivelPrioridad,
  input: {
    sla: number | null;
    ahora: number;
    esperandoRespuesta: boolean;
    ultimoContactoEn: string;
  },
): number {
  let score = NIVEL_BASE[nivel];
  if (input.sla != null) {
    const restante = input.sla - input.ahora;
    // Vencido suma hasta 100; cerca de vencer suma menos.
    score += restante <= 0 ? Math.min(100, 20 + -restante / 60_000) : -restante / 60_000;
  }
  if (input.esperandoRespuesta) score += 50;
  const hace = input.ahora - fechaMs(input.ultimoContactoEn)!;
  if (Number.isFinite(hace) && hace > 0) {
    score += Math.min(30, hace / (60 * 60_000));
  }
  return Math.round(score * 100) / 100;
}

function estadoSla(
  sla: number | null,
  ahora: number,
  escalado: boolean,
): SlaEstado {
  if (sla == null) return "sin_sla";
  if (sla <= ahora) return "fuera";
  if (escalado && sla - ahora <= POR_VENCER_MS) return "por_vencer";
  return "dentro";
}

function fechaMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function minutosRestantes(sla: number, ahora: number): number {
  return Math.max(1, Math.round((sla - ahora) / 60_000));
}

function minutosPasados(sla: number | null, ahora: number): number {
  if (sla == null) return 0;
  return Math.max(1, Math.round((ahora - sla) / 60_000));
}
