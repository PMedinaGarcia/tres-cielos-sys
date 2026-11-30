import { Injectable, Logger } from "@nestjs/common";
import { type WaContent } from "@tres-cielos/shared";
import { cuerpoEnlaceAdjunto } from "./bandeja-media.util";
import type { OutboundMediaFile, OutboundMessage } from "./types/inbound-message";
import {
  acceptImageMediaUrl,
  countOutboundImages,
  isImageFileName,
  prepareOutboundImages,
} from "./wa-image-alt";

export interface OutboundSendResult {
  ok: boolean;
  providerMessageId?: string;
  skipped?: boolean;
  reason?: string;
}

export type TwilioForm = Record<string, string>;

/**
 * Reply por canal de origen. Sin keys → no-op log (CI/smoke).
 */
@Injectable()
export class OutboundService {
  private readonly logger = new Logger(OutboundService.name);
  private readonly sent: OutboundMessage[] = [];

  async send(message: OutboundMessage): Promise<OutboundSendResult> {
    this.sent.push(message);
    if (message.canal === "whatsapp") {
      return this.sendTwilio(message);
    }
    return this.sendMeta(message);
  }

  private async sendTwilio(message: OutboundMessage): Promise<OutboundSendResult> {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const fromRaw = process.env.TWILIO_WHATSAPP_FROM;
    if (!sid || !token || !fromRaw) {
      this.logger.warn("Twilio outbound skipped (missing env)");
      return { ok: true, skipped: true, reason: "TWILIO_ENV_MISSING" };
    }
    const from = ensureWhatsappFrom(fromRaw);
    const to = toWhatsappAddress(message.externalThreadId);
    const requestedImages = countOutboundImages(message.waContent);
    const wa = message.waContent
      ? await prepareOutboundImages(message.waContent)
      : undefined;
    const deliveredImages = wa?.images?.length ?? 0;
    if (requestedImages > deliveredImages) {
      this.logger.warn(
        `Se omitieron ${requestedImages - deliveredImages} imágenes para no mostrar el nombre del archivo`,
      );
    }
    for (const piece of [wa, message.waFollowUp]) {
      if (
        piece &&
        (piece.kind === "list-picker" || piece.kind === "quick-reply") &&
        !piece.contentSid
      ) {
        this.logger.warn(
          `Twilio content SID missing for ${piece.templateId}; sending session text`,
        );
      }
    }
    const forms = buildTwilioForms({
      from,
      to,
      texto: message.texto,
      wa,
      followUp: message.waFollowUp,
      mediaFiles: message.mediaFiles,
    });
    if (forms.length === 0) {
      return { ok: true, skipped: true, reason: "EMPTY_OUTBOUND" };
    }
    let lastSid: string | undefined;
    for (const form of forms) {
      try {
        lastSid = await postTwilioMessage(sid, token, form);
      } catch (err) {
        const reason = err instanceof Error ? err.message : "TWILIO_SEND_FAILED";
        this.logger.error(`Twilio WA send failed to ${to}: ${reason}`);
        return { ok: false, providerMessageId: lastSid, reason };
      }
    }
    this.logger.log(
      `Twilio WA → ${to} messages=${forms.length}` +
        (wa ? ` template=${wa.templateId} kind=${wa.kind}` : "") +
        (lastSid ? ` last=${lastSid}` : ""),
    );
    return { ok: true, providerMessageId: lastSid };
  }

  private async sendMeta(message: OutboundMessage): Promise<OutboundSendResult> {
    const token = process.env.META_PAGE_ACCESS_TOKEN;
    if (!token) {
      this.logger.warn("Meta outbound skipped (missing META_PAGE_ACCESS_TOKEN)");
      return { ok: true, skipped: true, reason: "META_ENV_MISSING" };
    }
    this.logger.log(`Meta → ${message.externalThreadId}`);
    return { ok: true, providerMessageId: `stub-meta-${Date.now()}` };
  }

  /** Tests */
  drain(): OutboundMessage[] {
    return this.sent.splice(0, this.sent.length);
  }
}

export function toWhatsappAddress(externalThreadId: string): string {
  let raw = externalThreadId.trim().replace(/^wa:/i, "");
  if (/^whatsapp:/i.test(raw)) {
    raw = raw.replace(/^whatsapp:/i, "");
  }
  if (!raw.startsWith("+")) raw = `+${raw}`;
  return `whatsapp:${raw}`;
}

export function ensureWhatsappFrom(from: string): string {
  return toWhatsappAddress(from);
}

/**
 * Parte un turno en mensajes de WhatsApp.
 * Con documentos: texto (plantilla o body), luego el PDF y al final el enlace.
 * Las fotos van sin pie: el nombre del archivo no se manda en Body ni en la URL.
 * Una lista con ContentSid no repite el body.
 */
export function buildTwilioForms(input: {
  from: string;
  to: string;
  texto: string;
  wa?: WaContent;
  /** Plantilla que sale después del cierre y de los adjuntos. */
  followUp?: WaContent;
  mediaFiles?: OutboundMediaFile[];
}): TwilioForm[] {
  const { from, to, wa } = input;
  const forms: TwilioForm[] = [];
  const documents = wa?.documents?.length
    ? wa.documents
    : wa?.document
      ? [wa.document]
      : [];
  const media = documents.filter(
    (document) => document.url && document.delivery !== "link",
  );
  const links = documents.filter(
    (document) => document.url && document.delivery === "link",
  );
  const interactive =
    wa && (wa.kind === "list-picker" || wa.kind === "quick-reply");
  if (interactive && wa.contentSid) {
    const form: TwilioForm = {
      From: from,
      To: to,
      ContentSid: wa.contentSid,
    };
    if (wa.contentVariables && Object.keys(wa.contentVariables).length > 0) {
      form.ContentVariables = JSON.stringify(wa.contentVariables);
    }
    forms.push(form);
  } else {
    const body = (wa?.body || input.texto || "").trim();
    if (body) forms.push({ From: from, To: to, Body: body });
  }
  for (const document of media) {
    if (isImageFileName(document.filename) || isImageFileName(document.url)) {
      pushImageForm(forms, from, to, document.url);
      continue;
    }
    const form: TwilioForm = { From: from, To: to, MediaUrl: document.url };
    if (document.filename.trim()) form.Body = document.filename.trim();
    forms.push(form);
  }
  for (const image of wa?.images ?? []) {
    pushImageForm(forms, from, to, image.url);
  }
  for (const document of links) {
    forms.push({
      From: from,
      To: to,
      Body: cuerpoEnlaceAdjunto(document.filename, document.url),
    });
  }
  const extra = input.mediaFiles ?? [];
  for (const file of extra) {
    if (file.delivery === "link") {
      forms.push({
        From: from,
        To: to,
        Body: cuerpoEnlaceAdjunto(file.filename, file.url),
      });
    } else {
      const form: TwilioForm = { From: from, To: to, MediaUrl: file.url };
      if (file.filename.trim()) form.Body = file.filename.trim();
      forms.push(form);
    }
  }
  if (input.followUp) {
    forms.push(...contentForms(from, to, input.followUp));
  }
  return forms;
}

/** Quick-reply o lista con SID; si no hay SID, el cuerpo como texto de sesión. */
function contentForms(from: string, to: string, wa: WaContent): TwilioForm[] {
  const interactive = wa.kind === "list-picker" || wa.kind === "quick-reply";
  if (interactive && wa.contentSid) {
    const form: TwilioForm = {
      From: from,
      To: to,
      ContentSid: wa.contentSid,
    };
    if (wa.contentVariables && Object.keys(wa.contentVariables).length > 0) {
      form.ContentVariables = JSON.stringify(wa.contentVariables);
    }
    return [form];
  }
  const body = wa.body.trim();
  return body ? [{ From: from, To: to, Body: body }] : [];
}

/** La foto sale sin Body: ese campo es el pie, y WhatsApp lo rellena con el nombre. */
function pushImageForm(
  forms: TwilioForm[],
  from: string,
  to: string,
  rawUrl: string,
): void {
  const mediaUrl = acceptImageMediaUrl(rawUrl);
  if (!mediaUrl) return;
  forms.push({ From: from, To: to, MediaUrl: mediaUrl });
}

async function postTwilioMessage(
  accountSid: string,
  token: string,
  form: TwilioForm,
): Promise<string> {
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization:
          "Basic " + Buffer.from(`${accountSid}:${token}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(form),
    },
  );
  const json = (await res.json()) as {
    sid?: string;
    code?: number;
    message?: string;
  };
  if (!res.ok || !json.sid) {
    const code = json.code ?? res.status;
    const detail = json.message ?? "send failed";
    throw new Error(`TWILIO_${code}: ${detail}`);
  }
  return json.sid;
}
