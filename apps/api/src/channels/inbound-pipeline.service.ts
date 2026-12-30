import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { TURN_HANDLER, type TurnHandler } from "./turn-handler";
import { IdempotencyService } from "./idempotency.service";
import { OutboundService } from "./outbound.service";
import { ConversationStateStore } from "./conversation-state.store";
import { ChannelAttachmentService } from "./attachments/channel-attachment.service";
import { AuditService } from "../audit/audit.service";
import { QuotaService } from "../quota/quota.service";
import { CrmCalificacionService } from "../crm/calificacion.service";
import { mapCanalCrm } from "../crm/cliente-identity";
import { ClienteMemoriaService } from "../conversation/memoria/cliente-memoria.service";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import type { InboundMessage, TurnResult } from "./types/inbound-message";
import { attachWaContent } from "./wa-content.composer";
import { resolveInteractiveInbound } from "./wa-templates.catalog";
import { SAFE_COPY_BOT_SILENCIADO } from "../conversation/handoff/safe-copy";

/**
 * Pipeline post-ACK: idempotencia → cupo → estado_bot → adjuntos async → turn → outbound.
 * Bot silencio si estado_bot ∈ {humano, escalado} según política (D-BOT-6: humano).
 */
@Injectable()
export class InboundPipelineService {
  private readonly logger = new Logger(InboundPipelineService.name);
  private readonly threadTails = new Map<string, Promise<unknown>>();

  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly outbound: OutboundService,
    private readonly conversations: ConversationStateStore,
    private readonly attachments: ChannelAttachmentService,
    private readonly audit: AuditService,
    private readonly quota: QuotaService,
    private readonly crm: CrmCalificacionService,
    private readonly notifications: NotificationsService,
    @Inject(TURN_HANDLER) private readonly turnHandler: TurnHandler,
    @Optional() private readonly memoria?: ClienteMemoriaService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async process(
    message: InboundMessage,
  ): Promise<TurnResult | { duplicate: true }> {
    const key = `${message.canal}::${message.externalThreadId}`;
    const previous = this.threadTails.get(key) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(() => this.processBody(message));
    this.threadTails.set(key, run);
    try {
      return await run;
    } finally {
      if (this.threadTails.get(key) === run) this.threadTails.delete(key);
    }
  }

  private async processBody(
    message: InboundMessage,
  ): Promise<TurnResult | { duplicate: true }> {
    const interactive = resolveInteractiveInbound({
      texto: message.texto,
      buttonPayload: message.buttonPayload,
    });
    message = {
      ...message,
      texto: interactive.texto,
      buttonPayload: interactive.buttonPayload,
    };

    if (!this.idempotency.tryClaim(message.canal, message.externalMessageId)) {
      const durable = await this.idempotency.isDurable(
        message.canal,
        message.externalMessageId,
      );
      if (durable !== false) {
        this.logger.debug(`duplicate ${message.externalMessageId}`);
        return { duplicate: true };
      }
      this.idempotency.release(message.canal, message.externalMessageId);
      this.idempotency.tryClaim(message.canal, message.externalMessageId);
    }

    const conv = await this.conversations.overlayFromPrisma(
      message.canal,
      message.externalThreadId,
    );

    // F3 soft/hard cupo
    const cupo = this.quota.consumeMessaging(conv.sedeId ?? "default");
    if (cupo.hardBlocked) {
      const safe = attachWaContent({
        conversacionId: conv.id,
        textoRespuesta:
          "En este momento no podemos continuar por límite de uso. Un asesor te contactará.",
        ruta: "handoff" as const,
        estadoBot: "escalado" as const,
        motivoHandoff: "cupo_ia",
      });
      conv.estadoBot = "escalado";
      await this.notifications.notifyEscalacion({
        conversacionId: conv.id,
        motivo: "cupo_ia",
        ventanaMinutos: 15,
        ...this.avisoDe(message),
      });
      await this.audit.record({
        tipo: "bot_handoff",
        actor: "bot",
        conversacionId: conv.id,
        payload: { motivoHandoff: "cupo_ia", cupo },
      });
      await this.sendOutbound(message, safe);
      return safe;
    }

    // D-BOT-6: humano → silencio (sin LLM / sin reply bot)
    if (conv.estadoBot === "humano") {
      await this.memoria?.recordHumanInbound({
        canal: message.canal,
        externalThreadId: message.externalThreadId,
        texto: message.texto ?? "",
        telefono: message.perfilCanal?.waId ?? null,
      });
      this.notifications.avisarMensajeEntrante({
        conversacionId: conv.id,
        ...this.avisoDe(message),
      });
      const avisar = await this.debeAvisarSilencio(conv.id);
      const safe = {
        conversacionId: conv.id,
        textoRespuesta: avisar ? SAFE_COPY_BOT_SILENCIADO : "",
        ruta: "silencio" as const,
        estadoBot: "humano" as const,
        silencio: true,
      };
      if (avisar && message.meta?.sandbox !== true) {
        const sent = await this.outbound.send({
          canal: message.canal,
          externalThreadId: message.externalThreadId,
          texto: safe.textoRespuesta,
          inReplyToExternalMessageId: message.externalMessageId,
        });
        if (sent.ok) await this.guardarAvisoSilencio(conv.id, message.canal);
      }
      await this.audit.record({
        tipo: "bot_decision",
        actor: "bot",
        conversacionId: conv.id,
        payload: { ruta: "silencio", estadoBot: "humano", aviso: avisar },
      });
      return safe;
    }

    // Adjuntos: storage + job; no bloquea ACK (ya hecho); no publica K
    if (message.adjuntos?.length) {
      void this.attachments
        .ingestInboundAttachments({
          mensajeId: message.externalMessageId,
          conversacionId: conv.id,
          adjuntos: message.adjuntos,
        })
        .catch((e) => this.logger.error(String(e)));
    }

    // Soft cupo IA pre-turn
    const ia = this.quota.checkAi(conv.sedeId ?? "default");
    if (ia.hardBlocked) {
      const safe = attachWaContent({
        conversacionId: conv.id,
        textoRespuesta:
          "Estamos con alta demanda de asistencia automática. Un asesor te atenderá pronto.",
        ruta: "handoff" as const,
        estadoBot: "escalado" as const,
        motivoHandoff: "cupo_ia",
      });
      conv.estadoBot = "escalado";
      await this.finishHandoff(message, conv.id, safe, "cupo_ia");
      return safe;
    }

    let result: TurnResult;
    try {
      result = attachWaContent(await this.turnHandler.handleTurn(message));
    } catch (err) {
      this.logger.error(`turn failed: ${String(err)}`);
      this.idempotency.release(message.canal, message.externalMessageId);
      result = attachWaContent({
        conversacionId: conv.id,
        textoRespuesta:
          "Tuvimos un problema técnico. Un asesor te contactará.",
        ruta: "handoff" as const,
        estadoBot: "escalado" as const,
        motivoHandoff: "proveedor_ia",
      });
    }

    result.conversacionId = result.conversacionId ?? conv.id;
    this.quota.consumeAiTokens(conv.sedeId ?? "default", 500);

    // El asesor puede tomar el hilo mientras el bot aún arma el RAG.
    // No se pisa su mensaje: se descarta la salida del bot.
    const dueno = this.conversations.getById(conv.id) ?? conv;
    if (dueno.estadoBot === "humano") {
      await this.audit.record({
        tipo: "bot_decision",
        actor: "bot",
        conversacionId: conv.id,
        payload: {
          ruta: "silencio",
          estadoBot: "humano",
          motivo: "toma_control_en_vuelo",
        },
      });
      return {
        conversacionId: conv.id,
        textoRespuesta: "",
        ruta: "silencio",
        estadoBot: "humano",
        silencio: true,
      };
    }

    if (
      result.ruta === "handoff" ||
      (result.estadoBot === "escalado" && !result.silencio)
    ) {
      conv.estadoBot = "escalado";
      await this.finishHandoff(
        message,
        conv.id,
        result,
        result.motivoHandoff ?? "otro",
      );
      return result;
    }

    // F4 calificación post-turno (brief stub desde meta)
    const cal = this.crm.evaluarTrasTurno({
      conversacionId: conv.id,
      oportunidadId: conv.oportunidadId,
      sedeId: conv.sedeId,
    });
    if (cal.listoParaCotizar || cal.calificacion === "calificado") {
      await this.notifications.notifyCalificado({
        conversacionId: conv.id,
        oportunidadId: cal.oportunidadId,
        listoParaCotizar: cal.listoParaCotizar,
        ...this.avisoDe(message),
      });
    }

    if (!result.silencio && result.textoRespuesta) {
      await this.sendOutbound(message, result);
      await this.audit.record({
        tipo: "bot_mensaje_saliente",
        actor: "bot",
        conversacionId: conv.id,
        payload: {
          ruta: result.ruta,
          cupo: this.quota.snapshot(conv.sedeId ?? "default"),
        },
      });
    }

    return result;
  }

  private async finishHandoff(
    message: InboundMessage,
    conversacionId: string,
    result: TurnResult,
    motivo: string,
  ): Promise<void> {
    const conv = this.conversations.getById(conversacionId);
    await this.notifications.notifyEscalacion({
      conversacionId,
      motivo,
      ventanaMinutos: conv?.cola === "comercial" ? 15 : 30,
      ...this.avisoDe(message),
    });
    await this.audit.record({
      tipo: "bot_handoff",
      actor: "bot",
      conversacionId,
      payload: { motivoHandoff: motivo },
    });
    if (result.textoRespuesta) {
      await this.sendOutbound(message, result);
    }
  }

  /** El aviso sale una sola vez, y nunca después de que el asesor ya escribió. */
  private async debeAvisarSilencio(conversacionId: string): Promise<boolean> {
    if (!this.prisma || !process.env.DATABASE_URL) return true;
    try {
      const last = await this.prisma.mensaje.findFirst({
        where: { conversacionId, direccion: "saliente" },
        orderBy: { creadoEn: "desc" },
        select: { autor: true, contenido: true },
      });
      if (!last) return true;
      if (last.autor === "asesor") return false;
      if (last.contenido.trim() === SAFE_COPY_BOT_SILENCIADO) return false;
      return true;
    } catch (err) {
      this.logger.warn(
        `No se pudo revisar el aviso de silencio: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return true;
    }
  }

  private async guardarAvisoSilencio(
    conversacionId: string,
    canal: InboundMessage["canal"],
  ): Promise<void> {
    if (!this.prisma || !process.env.DATABASE_URL) return;
    try {
      await this.prisma.mensaje.create({
        data: {
          conversacionId,
          direccion: "saliente",
          autor: "bot",
          canal: mapCanalCrm(canal),
          contenido: SAFE_COPY_BOT_SILENCIADO,
          ruta: "safe",
        },
      });
    } catch (err) {
      this.logger.warn(
        `No se guardó el aviso de silencio: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private avisoDe(message: InboundMessage): {
    canal: InboundMessage["canal"];
    externalMessageId: string;
    texto: string;
    sandbox: boolean;
  } {
    return {
      canal: message.canal,
      externalMessageId: message.externalMessageId,
      texto: message.texto ?? "",
      sandbox: message.meta?.sandbox === true,
    };
  }

  private async sendOutbound(
    message: InboundMessage,
    result: TurnResult,
  ): Promise<void> {
    if (message.meta?.sandbox === true) return;
    // Otra réplica pudo haber dado el hilo a un asesor después del preflight.
    // Antes de hablar se confirma contra la base que el bot sigue a cargo.
    if (await this.tomoControlUnAsesor(message)) {
      await this.audit.record({
        tipo: "bot_decision",
        actor: "bot",
        conversacionId: result.conversacionId,
        payload: {
          ruta: "silencio",
          estadoBot: "humano",
          motivo: "toma_control_en_vuelo",
        },
      });
      return;
    }
    await this.outbound.send({
      canal: message.canal,
      externalThreadId: message.externalThreadId,
      texto: result.textoRespuesta,
      waContent: result.waContent ?? undefined,
      waFollowUp: result.waFollowUp ?? undefined,
      plantillaUtilityId: result.waContent?.templateId,
      inReplyToExternalMessageId: message.externalMessageId,
    });
  }

  private async tomoControlUnAsesor(message: InboundMessage): Promise<boolean> {
    if (!this.prisma || !process.env.DATABASE_URL) return false;
    try {
      const row = await this.prisma.conversacion.findUnique({
        where: {
          canal_externalThreadId: {
            canal: mapCanalCrm(message.canal),
            externalThreadId: message.externalThreadId,
          },
        },
        select: { estadoBot: true },
      });
      return row?.estadoBot === "humano";
    } catch (err) {
      this.logger.warn(
        `No se pudo confirmar el control del hilo: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }
}
