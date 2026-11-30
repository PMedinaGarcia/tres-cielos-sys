import { z } from "zod";

/** Resultado de una asignación manual desde la bandeja. */
export const ASIGNACION_MANUAL_ESTADO = ["asignado", "sin_cambios"] as const;
export type AsignacionManualEstado = (typeof ASIGNACION_MANUAL_ESTADO)[number];

/** Resultado de quitar el dueño de un lead. */
export const SOLTAR_LEAD_ESTADO = ["liberado", "sin_dueno"] as const;
export type SoltarLeadEstado = (typeof SOLTAR_LEAD_ESTADO)[number];

export const AsesorAsignadoDtoSchema = z.object({
  asesorId: z.string(),
  nombre: z.string(),
});
export type AsesorAsignadoDto = z.infer<typeof AsesorAsignadoDtoSchema>;

export const CandidatoAsignacionSchema = z.object({
  asesorId: z.string(),
  nombre: z.string(),
  activo: z.boolean(),
  disponible: z.boolean(),
  recibeAsignacion: z.boolean(),
  dentroDeHorario: z.boolean(),
  abiertas: z.number().int().nonnegative(),
  sinContactar: z.number().int().nonnegative(),
  listosSinPropuesta: z.number().int().nonnegative(),
  fueraDeSla: z.number().int().nonnegative(),
  peso: z.number().positive(),
  especialidades: z.array(z.string()),
  elegible: z.boolean(),
  /** Código de descarte del motor (`tope_abiertas`, `fuera_de_horario`…). */
  descarte: z.string().nullable(),
  esActual: z.boolean(),
  esRecomendado: z.boolean(),
});
export type CandidatoAsignacion = z.infer<typeof CandidatoAsignacionSchema>;

export const CandidatosAsignacionSchema = z.object({
  clienteId: z.string(),
  oportunidadId: z.string().nullable(),
  sedeId: z.string().nullable(),
  actual: AsesorAsignadoDtoSchema.nullable(),
  recomendadoId: z.string().nullable(),
  /** Lenguaje claro del motor: “Menor carga: 2 sin contactar · 5 abiertas”. */
  motivoRecomendacion: z.string().nullable(),
  candidatos: z.array(CandidatoAsignacionSchema),
});
export type CandidatosAsignacion = z.infer<typeof CandidatosAsignacionSchema>;

const idLead = {
  clienteId: z.string().min(1).optional(),
  oportunidadId: z.string().min(1).optional(),
};

function requiereLead(
  data: { clienteId?: string; oportunidadId?: string },
  ctx: z.RefinementCtx,
) {
  if (!data.clienteId && !data.oportunidadId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "CLIENTE_U_OPORTUNIDAD_REQUERIDO",
    });
  }
}

export const AsignarLeadRequestSchema = z
  .object({
    ...idLead,
    asesorId: z.string().min(1),
    motivo: z.string().trim().max(280).optional(),
  })
  .superRefine(requiereLead);
export type AsignarLeadRequest = z.infer<typeof AsignarLeadRequestSchema>;

export const AsignacionManualResultadoSchema = z.object({
  clienteId: z.string(),
  oportunidadId: z.string(),
  asesorId: z.string().nullable(),
  asesorNombre: z.string().nullable(),
  regla: z.literal("manual"),
  estado: z.enum(ASIGNACION_MANUAL_ESTADO),
});
export type AsignacionManualResultado = z.infer<
  typeof AsignacionManualResultadoSchema
>;

export const SoltarLeadRequestSchema = z
  .object({ ...idLead, motivo: z.string().trim().max(280).optional() })
  .superRefine(requiereLead);
export type SoltarLeadRequest = z.infer<typeof SoltarLeadRequestSchema>;

export const SoltarLeadResultadoSchema = z.object({
  clienteId: z.string(),
  oportunidadId: z.string(),
  estado: z.enum(SOLTAR_LEAD_ESTADO),
});
export type SoltarLeadResultado = z.infer<typeof SoltarLeadResultadoSchema>;

/** Códigos que la UI traduce; el engine los devuelve en `error.code`. */
export const ASIGNACION_ERROR = [
  "ASIGNACION_NO_DISPONIBLE",
  "ASESOR_NO_ELEGIBLE",
  "ASESOR_FUERA_DE_SEDE",
  "OPORTUNIDAD_NOT_FOUND",
  "CLIENTE_NOT_FOUND",
  "DATOS_INCOMPLETOS",
  "NO_SE_PUDO_REASIGNAR",
] as const;
export type AsignacionError = (typeof ASIGNACION_ERROR)[number];

export function mensajeAsignacionError(code: string | null | undefined): string {
  switch (code) {
    case "ASIGNACION_NO_DISPONIBLE":
      return "La asignación no está disponible en este entorno.";
    case "ASESOR_NO_ELEGIBLE":
      return "Ese usuario no puede recibir leads.";
    case "ASESOR_FUERA_DE_SEDE":
      return "El asesor no pertenece a la sede del lead.";
    case "OPORTUNIDAD_NOT_FOUND":
      return "El lead ya no tiene una oportunidad abierta.";
    case "CLIENTE_NOT_FOUND":
      return "No se encontró el cliente.";
    case "DATOS_INCOMPLETOS":
      return "Elige un asesor para continuar.";
    case "NO_SE_PUDO_REASIGNAR":
      return "No se pudo asignar. Inténtalo otra vez.";
    default:
      return "No se pudo completar la asignación.";
  }
}
