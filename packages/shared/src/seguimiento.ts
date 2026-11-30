import { z } from "zod";

/**
 * Banda de presupuesto para agrupar y ordenar el follow-up.
 * `orden` es descendente por capacidad de gasto: sirve para pintar primero
 * a quien más puede invertir. `sin_dato` va al final.
 */
export const BANDA_PRESUPUESTO = [
  "r500_mas",
  "r350_499",
  "r250_349",
  "r200_250",
  "fuera_piso",
  "por_definir",
  "sin_dato",
] as const;
export type BandaPresupuesto = (typeof BANDA_PRESUPUESTO)[number];
export const BandaPresupuestoSchema = z.enum(BANDA_PRESUPUESTO);

export const BANDA_PRESUPUESTO_META: Record<
  BandaPresupuesto,
  { etiqueta: string; corta: string; orden: number }
> = {
  r500_mas: { etiqueta: "500 mil o más", corta: "500k+", orden: 6 },
  r350_499: { etiqueta: "350–499 mil", corta: "350–499k", orden: 5 },
  r250_349: { etiqueta: "250–349 mil", corta: "250–349k", orden: 4 },
  r200_250: { etiqueta: "200–250 mil (bajo piso)", corta: "200–250k", orden: 3 },
  fuera_piso: { etiqueta: "Fuera de piso", corta: "Fuera", orden: 2 },
  por_definir: { etiqueta: "Por definir", corta: "Por definir", orden: 1 },
  sin_dato: { etiqueta: "Sin presupuesto", corta: "Sin dato", orden: 0 },
};

/** Cada paso del guion puede estar cumplido, pendiente o no aplicar a ese hilo. */
export const SEGUIMIENTO_PASO_ESTADO = ["ok", "pendiente", "na"] as const;
export type SeguimientoPasoEstado =
  (typeof SEGUIMIENTO_PASO_ESTADO)[number];

export const SeguimientoPasoSchema = z.object({
  id: z.string(),
  etiqueta: z.string(),
  estado: z.enum(SEGUIMIENTO_PASO_ESTADO),
});
export type SeguimientoPaso = z.infer<typeof SeguimientoPasoSchema>;

export const SeguimientoProgresoSchema = z.object({
  pasos: z.array(SeguimientoPasoSchema),
  /** Pasos cumplidos. */
  completos: z.number().int().min(0),
  /** Pasos aplicables (excluye los `na`). */
  total: z.number().int().min(0),
  /** El bot ya no tiene nada que capturar en este hilo. */
  completa: z.boolean(),
  /** Etiquetas de los pasos que faltan, en orden de conversación. */
  falta: z.array(z.string()),
  pasoGuion: z.string().nullable(),
  guionVersion: z.string().nullable(),
});
export type SeguimientoProgreso = z.infer<typeof SeguimientoProgresoSchema>;

export const SeguimientoPresupuestoSchema = z.object({
  banda: BandaPresupuestoSchema,
  etiqueta: z.string().nullable(),
  orden: z.number().int(),
  rangoInversion: z.string().nullable(),
  rangoPresupuestoFuera: z.string().nullable(),
});
export type SeguimientoPresupuesto = z.infer<
  typeof SeguimientoPresupuestoSchema
>;

export const SeguimientoClienteSchema = z.object({
  clienteId: z.string(),
  oportunidadId: z.string(),
  conversacionId: z.string().nullable(),
  nombre: z.string().nullable(),
  telefono: z.string().nullable(),
  canalOrigen: z.string().nullable(),
  asesorAsignadoId: z.string().nullable(),
  fechaEvento: z.string().nullable(),
  presupuesto: SeguimientoPresupuestoSchema,
  progresoBot: SeguimientoProgresoSchema,
  ultimaRespuestaEn: z.string().nullable(),
  /**
   * Solo restringe a WhatsApp: si es `false`, el texto libre rebota y hace
   * falta plantilla. En otros canales siempre es `true`.
   */
  ventanaWhatsAppAbierta: z.boolean(),
  estadoAtencion: z.string(),
  etapaCotizacion: z.string(),
  estancado: z.boolean(),
  siguienteAccion: z.string(),
});
export type SeguimientoCliente = z.infer<typeof SeguimientoClienteSchema>;

export const SeguimientoBandaConteoSchema = z.object({
  banda: BandaPresupuestoSchema,
  total: z.number().int().min(0),
});
export type SeguimientoBandaConteo = z.infer<
  typeof SeguimientoBandaConteoSchema
>;

export const SeguimientoGrupoMesSchema = z.object({
  /** `YYYY-MM` en la fecha del evento. */
  mes: z.string(),
  etiqueta: z.string(),
  total: z.number().int().min(0),
  listosBot: z.number().int().min(0),
  porBanda: z.array(SeguimientoBandaConteoSchema),
  clientes: z.array(SeguimientoClienteSchema),
});
export type SeguimientoGrupoMes = z.infer<typeof SeguimientoGrupoMesSchema>;

export const SeguimientoResponseSchema = z.object({
  data: z.object({
    meses: z.array(SeguimientoGrupoMesSchema),
  }),
  meta: z.object({
    total: z.number().int().min(0),
    totalListosBot: z.number().int().min(0),
    /** Cuántos clientes respondieron al menos una vez. */
    totalConRespuesta: z.number().int().min(0),
    generadoEn: z.string(),
    /** `true` cuando el recorte por mes trajo más filas que el tope. */
    truncado: z.boolean(),
  }),
});
export type SeguimientoResponse = z.infer<typeof SeguimientoResponseSchema>;

export const SEGUIMIENTO_ORDEN = ["evento", "respuesta"] as const;
export type SeguimientoOrden = (typeof SEGUIMIENTO_ORDEN)[number];
