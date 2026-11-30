import {
  CONTINUAR_FLUJO_TITLE,
  REINICIAR_FLUJO_PAYLOAD,
  REINICIO_ESPERAR_PAYLOAD,
  REINICIO_ESPERAR_TITLE,
  REINICIO_PRUEBA_CUERPO,
  type WaButton,
  type WaContent,
  type WaDocument,
  type WaImage,
  type WaListItem,
} from "@tres-cielos/shared";
import type { FechaTentativa } from "../conversation/types";
import {
  COPY_V4_B1_RETRY,
  COPY_V4_CTA_RETRY,
  COPY_V4_PRESUPUESTO_FUERA_RETRY,
  HANDOFF_EJECUTIVO_CUERPO,
  HANDOFF_VISITA_CUERPO,
} from "../conversation/script/script-v4.copy";
import {
  ACCION_CTA_ITEMS,
  PRESUPUESTO_FUERA_ITEMS,
  ACLARACION_NO_BUTTON,
  ACLARACION_SI_BUTTON,
  FECHA_VENTANA_ITEMS,
  INTENCION_NO_BUTTON,
  INTENCION_SI_BUTTON,
  INVERSION_ITEMS,
  OCASION_ITEMS,
  VOLVER_INICIO_BUTTON,
  WA_LIST_OPEN_BUTTON,
  contentSidFor,
} from "./wa-templates.catalog";

export type AccionModo = "cta_v4" | "legacy";

export function composeWaContent(input: {
  texto: string;
  ruta: string;
  pasoGuion?: string | null;
  document?: WaDocument;
  documents?: WaDocument[];
  aforo?: number | null;
  fechaTentativa?: FechaTentativa | null;
  accionModo?: AccionModo;
  nombre?: string | null;
}): WaContent | undefined {
  const body = input.texto.trim();
  if (!body || input.ruta === "silencio") return undefined;

  let content: WaContent | undefined;
  if (input.ruta === "handoff") {
    content = composeHandoff(body);
  } else if (input.ruta === "catalogo") {
    content = textTemplate("canal.catalogo", body);
  } else if (input.ruta === "rag") {
    content = textTemplate("canal.rag", body);
  } else if (input.ruta === "safe") {
    content = textTemplate(
      input.pasoGuion === "faq_libre" ? "canal.nutricion" : "canal.safe",
      body,
    );
  } else {
    content = composeGuionPaso(
      body,
      input.pasoGuion,
      input.aforo,
      input.fechaTentativa,
      input.accionModo,
      input.nombre,
    );
  }

  if (!content) return undefined;
  let merged = content;
  if (input.documents?.length) {
    merged = { ...merged, documents: input.documents, document: input.documents[0] };
  } else if (input.document) {
    merged = { ...merged, document: input.document };
  }
  return merged;
}

function composeGuionPaso(
  body: string,
  pasoGuion?: string | null,
  aforo?: number | null,
  fechaTentativa?: FechaTentativa | null,
  accionModo?: AccionModo,
  nombre?: string | null,
): WaContent {
  switch (pasoGuion) {
    case "fecha_ventana":
      return listPicker(
        body === COPY_V4_B1_RETRY
          ? "guion.fecha_ventana_retry"
          : "guion.fecha_ventana",
        body,
        FECHA_VENTANA_ITEMS,
      );
    case "ocasion":
      return {
        templateId: "guion.ocasion",
        kind: "list-picker",
        body,
        list: { button: WA_LIST_OPEN_BUTTON, items: OCASION_ITEMS },
        contentSid: contentSidFor("guion.ocasion"),
      };
    case "aforo_inversion":
      if (aforo == null) {
        return textTemplate("guion.aforo", body);
      }
      return {
        templateId: "guion.aforo_inversion",
        kind: "list-picker",
        body,
        list: { button: WA_LIST_OPEN_BUTTON, items: INVERSION_ITEMS },
        contentSid: contentSidFor("guion.aforo_inversion"),
      };
    case "aclaracion_piso":
      return quickReply("guion.aclaracion_piso", body, [
        ACLARACION_SI_BUTTON,
        ACLARACION_NO_BUTTON,
      ]);
    case "nombre_fecha":
      if (!fechaTentativa) {
        return listPicker("guion.nombre_fecha", body, FECHA_VENTANA_ITEMS);
      }
      return textTemplate("guion.nombre_fecha", body);
    case "accion":
      if (accionModo !== "cta_v4") return textTemplate("guion.accion", body);
      return listPicker(
        body === COPY_V4_CTA_RETRY
          ? "guion.accion_cta_retry"
          : "guion.accion_cta",
        body,
        ACCION_CTA_ITEMS,
        body === COPY_V4_CTA_RETRY || !nombre?.trim()
          ? undefined
          : { "1": nombre.trim() },
      );
    case "presupuesto_fuera":
      return listPicker(
        body === COPY_V4_PRESUPUESTO_FUERA_RETRY
          ? "guion.presupuesto_fuera_retry"
          : "guion.presupuesto_fuera",
        body,
        PRESUPUESTO_FUERA_ITEMS,
      );
    case "sede":
      return textTemplate("guion.sede", body);
    case "intencion":
    case "presupuesto":
      return quickReply("guion.intencion", body, [
        INTENCION_SI_BUTTON,
        INTENCION_NO_BUTTON,
      ]);
    case "nombre":
    case "saludo":
      return textTemplate("guion.nombre", body);
    case "fecha":
      return textTemplate("guion.fecha", body);
    case "aforo":
      return textTemplate("guion.aforo", body);
    case "faq_libre":
      return textTemplate("guion.faq_libre", body);
    default:
      return textTemplate("canal.generic", body);
  }
}

export function appendReinicioPruebaLine(texto: string): string {
  if (texto.includes(REINICIO_PRUEBA_CUERPO)) return texto;
  const body = texto.trim();
  return body ? `${body}\n\n${REINICIO_PRUEBA_CUERPO}` : REINICIO_PRUEBA_CUERPO;
}

/** El cuerpo comercial no lleva el texto de la plantilla: ese sale en el segundo mensaje. */
export function textoSinReinicioPrueba(texto: string): string {
  return texto
    .replace(`\n\n${REINICIO_PRUEBA_CUERPO}`, "")
    .replace(REINICIO_PRUEBA_CUERPO, "")
    .trim();
}

/** Quick-reply fijo. Con Content SID, WhatsApp muestra Continuar y Esperar. */
export function composeReinicioPrueba(): WaContent {
  return quickReply("canal.reinicio_prueba", REINICIO_PRUEBA_CUERPO, [
    { id: REINICIAR_FLUJO_PAYLOAD, title: CONTINUAR_FLUJO_TITLE },
    { id: REINICIO_ESPERAR_PAYLOAD, title: REINICIO_ESPERAR_TITLE },
  ]);
}

export function attachWaContent<
  T extends {
    textoRespuesta: string;
    ruta: string;
    silencio?: boolean;
    pasoGuion?: string;
    waContent?: WaContent | null;
    document?: WaDocument;
    documents?: WaDocument[];
    aforo?: number | null;
    fechaTentativa?: FechaTentativa | null;
    accionModo?: AccionModo;
    images?: WaImage[];
    nombre?: string | null;
    reinicioPrueba?: boolean;
  },
>(result: T): Omit<
  T,
  | "document"
  | "documents"
  | "aforo"
  | "fechaTentativa"
  | "accionModo"
  | "images"
  | "nombre"
  | "reinicioPrueba"
> & { waContent?: WaContent | null; waFollowUp?: WaContent | null } {
  const {
    document,
    documents,
    aforo,
    fechaTentativa,
    accionModo,
    images: _fotosNoCompartidas,
    nombre,
    reinicioPrueba,
    ...rest
  } = result;
  void _fotosNoCompartidas;
  if (rest.waContent) return rest;
  if (rest.silencio || !rest.textoRespuesta) return rest;
  const composed = composeWaContent({
    texto: reinicioPrueba
      ? textoSinReinicioPrueba(rest.textoRespuesta)
      : rest.textoRespuesta,
    ruta: rest.ruta,
    pasoGuion: rest.pasoGuion,
    document,
    documents,
    aforo,
    fechaTentativa,
    accionModo,
    nombre,
  });
  if (!composed) return rest;
  if (!reinicioPrueba) return { ...rest, waContent: composed };
  return {
    ...rest,
    textoRespuesta: appendReinicioPruebaLine(rest.textoRespuesta),
    waContent: composed,
    waFollowUp: composeReinicioPrueba(),
  };
}

function composeHandoff(body: string): WaContent {
  const visita = parseHandoff(body, "Perfecto", HANDOFF_VISITA_CUERPO);
  const ejecutivo = parseHandoff(body, "Con gusto", HANDOFF_EJECUTIVO_CUERPO);
  const parsed = visita ?? ejecutivo;
  if (!parsed) return textTemplate("canal.handoff", body);
  const templateId = visita
    ? parsed.nombre
      ? "canal.handoff_visita"
      : "canal.handoff_visita_base"
    : parsed.nombre
      ? "canal.handoff_ejecutivo"
      : "canal.handoff_ejecutivo_base";
  const content = quickReply(templateId, body, [VOLVER_INICIO_BUTTON]);
  if (!parsed.nombre) return content;
  return { ...content, contentVariables: { "1": parsed.nombre } };
}

function parseHandoff(
  body: string,
  saludo: string,
  cuerpo: string,
): { nombre: string | null } | null {
  if (body === `${saludo}. ${cuerpo}`) return { nombre: null };
  const prefix = `${saludo}, `;
  const suffix = `. ${cuerpo}`;
  if (!body.startsWith(prefix) || !body.endsWith(suffix)) return null;
  const nombre = body.slice(prefix.length, body.length - suffix.length).trim();
  if (!nombre) return null;
  return { nombre };
}

function textTemplate(templateId: string, body: string): WaContent {
  return {
    templateId,
    kind: "text",
    body,
    contentSid: contentSidFor(templateId),
  };
}

function listPicker(
  templateId: string,
  body: string,
  items: WaListItem[],
  contentVariables?: Record<string, string>,
): WaContent {
  return {
    templateId,
    kind: "list-picker",
    body,
    list: { button: WA_LIST_OPEN_BUTTON, items },
    contentSid: contentSidFor(templateId),
    ...(contentVariables ? { contentVariables } : {}),
  };
}

function quickReply(
  templateId: string,
  body: string,
  buttons: WaButton[],
): WaContent {
  return {
    templateId,
    kind: "quick-reply",
    body,
    buttons,
    contentSid: contentSidFor(templateId),
  };
}
