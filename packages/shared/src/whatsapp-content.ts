import { z } from "zod";

/** Payload canónico del CTA de asesor (Twilio ButtonPayload / ListId). */
export const HABLAR_ASESOR_PAYLOAD = "hablar_asesor";

/** Título de botón WhatsApp (máx. 20 caracteres). */
export const HABLAR_ASESOR_TITLE = "Hablar con asesor";

/** Texto inbound que también matchea el regex de pedido humano. */
export const HABLAR_ASESOR_TEXTO = "Hablar con un asesor";

/** Payload del reinicio de prueba (Twilio ButtonPayload). */
export const REINICIAR_FLUJO_PAYLOAD = "reiniciar_flujo";

/** Título de botón WhatsApp (máx. 20 caracteres). */
export const REINICIAR_FLUJO_TITLE = "Reiniciar prueba";

/** Texto inbound canónico cuando llega el payload o la palabra clave. */
export const REINICIAR_FLUJO_TEXTO = "REINICIAR";

/** Título del botón que reabre el recorrido (máx. 20 caracteres). */
export const CONTINUAR_FLUJO_TITLE = "Continuar";

/**
 * Cuerpo fijo de la plantilla `canal.reinicio_prueba`.
 * También se guarda en la bandeja para que se vea la misma decisión.
 */
export const REINICIO_PRUEBA_CUERPO =
  "Si quieres recorrer de nuevo las opciones, toca Continuar. Si prefieres esperar al ejecutivo, toca Esperar.";

/** Línea histórica. El cierre ya no la manda: usa `REINICIO_PRUEBA_CUERPO`. */
export const REINICIAR_FLUJO_LINEA =
  "Para volver a probar el flujo, responde REINICIAR.";

/** El cliente se queda en el cierre, sin reiniciar el guion. */
export const REINICIO_ESPERAR_PAYLOAD = "reinicio.esperar";

/** Título de botón WhatsApp (máx. 20 caracteres). */
export const REINICIO_ESPERAR_TITLE = "Esperar";

/** Texto inbound canónico del botón Esperar. */
export const REINICIO_ESPERAR_TEXTO = "Esperar";

/** Quick-reply del handoff v4. El título cabe en el límite de 20 caracteres. */
export const REINICIO_GUION_PAYLOAD = "flujo.reiniciar";
export const REINICIO_GUION_TITLE = "Volver al inicio";

export const WA_BUTTON_TITLE_MAX = 20;
export const WA_LIST_ITEM_TITLE_MAX = 24;
export const WA_QUICK_REPLY_MAX = 3;

export const WaContentKindSchema = z.enum([
  "text",
  "quick-reply",
  "list-picker",
]);
export type WaContentKind = z.infer<typeof WaContentKindSchema>;

export const WaButtonSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(WA_BUTTON_TITLE_MAX),
});
export type WaButton = z.infer<typeof WaButtonSchema>;

export const WaListItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(WA_LIST_ITEM_TITLE_MAX),
  description: z.string().max(72).optional(),
});
export type WaListItem = z.infer<typeof WaListItemSchema>;

export const WaListSchema = z.object({
  button: z.string().min(1).max(WA_BUTTON_TITLE_MAX),
  items: z.array(WaListItemSchema).min(1).max(10),
});
export type WaList = z.infer<typeof WaListSchema>;

export const WaDocumentSchema = z.object({
  filename: z.string().min(1),
  mime: z.literal("application/pdf"),
  url: z.string().min(1),
  /**
   * `media` cabe en WhatsApp (máx. 16 MB por Twilio).
   * `link` se manda como texto con la URL pública.
   */
  delivery: z.enum(["media", "link"]).optional(),
});
export type WaDocument = z.infer<typeof WaDocumentSchema>;

export const WaImageSchema = z.object({
  url: z.string().min(1),
  caption: z.string().max(120).optional(),
});
export type WaImage = z.infer<typeof WaImageSchema>;

export const WaContentSchema = z.object({
  templateId: z.string().min(1),
  kind: WaContentKindSchema,
  body: z.string(),
  buttons: z.array(WaButtonSchema).max(WA_QUICK_REPLY_MAX).optional(),
  list: WaListSchema.optional(),
  contentSid: z.string().optional(),
  /** Placeholders {{1}}, {{2}} del ContentSid. El body visible sigue siendo el texto ya armado. */
  contentVariables: z.record(z.string()).optional(),
  document: WaDocumentSchema.optional(),
  /** PDF del guion. Si viene, reemplaza a `document` al enviar. */
  documents: z.array(WaDocumentSchema).max(5).optional(),
  images: z.array(WaImageSchema).max(10).optional(),
});
export type WaContent = z.infer<typeof WaContentSchema>;
