import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { SEDE_ID } from "@tres-cielos/shared";
import type { PanelUser } from "../auth/auth.types";
import {
  AsesorAlertService,
  type ResultadoAvisoAsignacion,
} from "../notifications/asesor-alert.service";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { PanelRealtimeService } from "../panel-realtime/panel-realtime.service";
import { descartar, elegirAsesor, type DecisionAsignacion } from "./elegir-asesor";
import { dentroDeHorario, inicioDelDia } from "./reloj-sede";

const BARRIDO_MS = 30_000;

export type DisparadorAsignar =
  | "calificado"
  | "handoff"
  | "recontacto"
  | "sla"
  | "manual"
  | "drenado"
  | "exploracion";

export interface AsignarInput {
  oportunidadId: string;
  disparador: DisparadorAsignar;
  asesorId?: string;
  actor?: "sistema" | "coordinador" | "admin";
  actorUsuarioId?: string;
  motivo?: string;
  excluirAsesorId?: string;
}

export interface AsignarResult {
  estado: "asignado" | "conservado" | "en_cola" | "omitido";
  asesorId: string | null;
  motivoCola:
    | "sin_disponibles"
    | "todos_en_tope"
    | "en_exploracion"
    | "dueno_inactivo"
    | null;
  sedeId: string | null;
  conversacionId: string | null;
  clienteId: string | null;
  creadaCola: boolean;
}

type Tx = Prisma.TransactionClient;

const ETAPAS_CERRADAS = ["ganado", "perdido"] as const;

/**
 * 脷nico escritor del due帽o comercial.
 * Un advisory lock por sede evita que dos r茅plicas elijan al mismo asesor.
 */
@Injectable()
export class AssignmentEngine implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssignmentEngine.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private corriendo = false;
  private readonly slaAvisados = new Set<string>();

  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly alertas?: AsesorAlertService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly realtime?: PanelRealtimeService,
  ) {}

  onModuleInit(): void {
    if (process.env.JEST_WORKER_ID) return;
    if (!this.puedeEscribir()) return;
    void this.drenarHistoricos().catch((err) => this.fallo("drenado inicial", err));
    this.timer = setInterval(() => {
      void this.barrido().catch((err) => this.fallo("barrido", err));
    }, BARRIDO_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async asignarDesdeTurno(input: {
    oportunidadId: string;
    calificacion: "calificado" | "en_exploracion";
    estadoBot: "activo" | "escalado" | "humano";
    sedeId: string | null;
  }): Promise<AsignarResult | null> {
    if (input.estadoBot === "escalado") {
      return this.asignar({
        oportunidadId: input.oportunidadId,
        disparador: "handoff",
        motivo: "handoff",
      });
    }
    if (input.calificacion === "calificado") {
      return this.asignar({
        oportunidadId: input.oportunidadId,
        disparador: "calificado",
        motivo: "calificado",
      });
    }
    return this.encolarExploracion(input.oportunidadId, input.sedeId);
  }

  async asignar(input: AsignarInput): Promise<AsignarResult | null> {
    if (!this.puedeEscribir()) return null;
    try {
      const result = await this.prisma!.$transaction((tx) => this.asignarEn(tx, input));
      await this.avisar(result);
      return result;
    } catch (err) {
      this.fallo(`asignar ${input.oportunidadId}`, err);
      return null;
    }
  }

  async reasignar(
    actor: PanelUser,
    input: { clienteId?: string; oportunidadId?: string; asesorId: string; motivo?: string },
  ): Promise<{
    resultado: AsignarResult;
    clienteId: string;
    oportunidadId: string;
    asesorNombre: string | null;
  }> {
    if (!input.asesorId || (!input.clienteId && !input.oportunidadId)) {
      throw new BadRequestException("DATOS_INCOMPLETOS");
    }
    if (!this.puedeEscribir()) {
      throw new BadRequestException("ASIGNACION_NO_DISPONIBLE");
    }
    const lead = await this.resolverLead(actor, input);
    const destino = await this.prisma!.usuario.findFirst({
      where: { id: input.asesorId, rol: "asesor", activo: true },
      select: { id: true, nombre: true },
    });
    if (!destino) throw new BadRequestException("ASESOR_NO_ELEGIBLE");
    if (lead.sedeId) {
      const membresia = await this.prisma!.usuarioSede.findUnique({
        where: {
          usuarioId_sedeId: { usuarioId: destino.id, sedeId: lead.sedeId },
        },
        select: { recibeAsignacion: true },
      });
      if (!membresia?.recibeAsignacion) {
        throw new BadRequestException("ASESOR_FUERA_DE_SEDE");
      }
    }
    const res = await this.asignar({
      oportunidadId: lead.oportunidadId,
      disparador: "manual",
      asesorId: destino.id,
      actor: actor.role === "admin" ? "admin" : "coordinador",
      actorUsuarioId: actor.userId,
      motivo: input.motivo?.trim() || "reasignacion_manual",
    });
    if (!res) throw new BadRequestException("NO_SE_PUDO_REASIGNAR");
    this.realtime?.emit({ type: "bandeja", clienteId: lead.clienteId });
    return {
      resultado: res,
      clienteId: lead.clienteId,
      oportunidadId: lead.oportunidadId,
      asesorNombre: destino.nombre,
    };
  }

  /** Quita el due帽o vigente y deja el lead visible como "sin asignar". */
  async soltar(
    actor: PanelUser,
    input: { clienteId?: string; oportunidadId?: string; motivo?: string },
  ): Promise<{
    estado: "liberado" | "sin_dueno";
    clienteId: string;
    oportunidadId: string;
  }> {
    if (!this.puedeEscribir()) {
      throw new BadRequestException("ASIGNACION_NO_DISPONIBLE");
    }
    const lead = await this.resolverLead(actor, input);
    const motivo = input.motivo?.trim() || "liberado_manual";
    const actorCrm: "coordinador" | "admin" =
      actor.role === "admin" ? "admin" : "coordinador";
    const liberado = await this.prisma!.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"asignacion:" + (lead.sedeId ?? SEDE_ID)}))`;
      const vigente = await tx.asignacion.findFirst({
        where: { oportunidadId: lead.oportunidadId, vigente: true },
        select: { id: true, usuarioDestinoId: true },
      });
      const ultimaConv = await tx.conversacion.findFirst({
        where: { oportunidadId: lead.oportunidadId },
        orderBy: { actualizadoEn: "desc" },
        select: { id: true, slaVenceEn: true },
      });
      const teniaDueno =
        Boolean(vigente) || Boolean(lead.asesorAsignadoId);
      if (!teniaDueno) return false;
      await this.soltarDueno(tx, lead.oportunidadId, lead.clienteId);
      await tx.colaAsignacion.updateMany({
        where: { oportunidadId: lead.oportunidadId, estado: "esperando" },
        data: { estado: "cancelada" },
      });
      if (ultimaConv?.slaVenceEn) {
        await tx.conversacion.update({
          where: { id: ultimaConv.id },
          data: { slaVenceEn: null },
        });
      }
      await tx.eventoOperativo.create({
        data: {
          tipo: "asignacion_liberada",
          actor: actorCrm,
          clienteId: lead.clienteId,
          oportunidadId: lead.oportunidadId,
          conversacionId: ultimaConv?.id ?? null,
          sede: lead.sedeId,
          payload: {
            usuarioId: actor.userId,
            origenId: vigente?.usuarioDestinoId ?? lead.asesorAsignadoId,
            motivo,
          },
        },
      });
      await tx.interaccion.create({
        data: {
          clienteId: lead.clienteId,
          oportunidadId: lead.oportunidadId,
          conversacionId: ultimaConv?.id ?? null,
          tipo: "asignacion",
          actor: actorCrm,
          resumen: "Lead liberado sin asesor",
          payload: {
            usuarioId: actor.userId,
            origenId: vigente?.usuarioDestinoId ?? lead.asesorAsignadoId,
            motivo,
          },
        },
      });
      return true;
    });
    this.realtime?.emit({ type: "bandeja", clienteId: lead.clienteId });
    return {
      estado: liberado ? "liberado" : "sin_dueno",
      clienteId: lead.clienteId,
      oportunidadId: lead.oportunidadId,
    };
  }

  /**
   * Picker de asignaci贸n manual: misma foto de carga que usa el motor,
   * para que la recomendaci贸n de la UI sea la que aplicar铆a el sistema.
   */
  async candidatos(
    actor: PanelUser,
    input: { clienteId?: string; oportunidadId?: string },
  ): Promise<{
    clienteId: string;
    oportunidadId: string | null;
    sedeId: string | null;
    actual: { asesorId: string; nombre: string } | null;
    recomendadoId: string | null;
    motivoRecomendacion: string | null;
    candidatos: Array<{
      asesorId: string;
      nombre: string;
      activo: boolean;
      disponible: boolean;
      recibeAsignacion: boolean;
      dentroDeHorario: boolean;
      abiertas: number;
      sinContactar: number;
      listosSinPropuesta: number;
      fueraDeSla: number;
      peso: number;
      especialidades: string[];
      elegible: boolean;
      descarte: string | null;
      esActual: boolean;
      esRecomendado: boolean;
    }>;
  }> {
    if (!this.puedeEscribir()) {
      throw new BadRequestException("ASIGNACION_NO_DISPONIBLE");
    }
    const lead = await this.resolverLead(actor, input, { permitirCerrado: true });
    if (!lead.sedeId) {
      return {
        clienteId: lead.clienteId,
        oportunidadId: lead.oportunidadId,
        sedeId: null,
        actual: null,
        recomendadoId: null,
        motivoRecomendacion: null,
        candidatos: [],
      };
    }
    const ahora = new Date();
    const sede = await this.prisma!.sede.findUnique({
      where: { id: lead.sedeId },
      select: { id: true, zonaHoraria: true },
    });
    const zona = sede?.zonaHoraria ?? "America/Mexico_City";
    const politica = await this.politicaDe(this.prisma! as Tx, lead.sedeId);
    const miembros = await this.prisma!.usuarioSede.findMany({
      where: { sedeId: lead.sedeId },
      include: {
        usuario: {
          select: {
            id: true,
            nombre: true,
            rol: true,
            activo: true,
            disponible: true,
            especialidades: true,
            horarios: { where: { sedeId: lead.sedeId } },
          },
        },
      },
      orderBy: { usuario: { nombre: "asc" } },
    });
    const asesores = miembros.filter((m) => m.usuario.rol === "asesor");
    const ids = asesores.map((m) => m.usuarioId);
    const desde = inicioDelDia(zona, ahora);
    const [abiertas, sinContactar, listos, enSla] = await Promise.all([
      this.contarPorAsesor(ids, {
        etapa: { notIn: [...ETAPAS_CERRADAS] },
      }),
      this.contarPorAsesor(ids, {
        etapa: { notIn: [...ETAPAS_CERRADAS] },
        primerContactoHumanoEn: null,
      }),
      this.contarPorAsesor(ids, {
        etapa: { notIn: [...ETAPAS_CERRADAS] },
        listoParaCotizar: true,
        etapaCotizacion: {
          notIn: ["propuesta_enviada", "negociacion", "ganado", "perdido"],
        },
      }),
      this.contarFueraDeSla(ids, ahora),
    ]);
    const nuevosDe = await this.contarNuevosHoy(ids, desde);

    // El reparto autom谩tico exige `disponible`; la recomendaci贸n manual lo
    // respeta, pero el coordinador puede asignar a alguien no disponible.
    const disponibles = new Set(
      asesores.filter((m) => m.usuario.disponible).map((m) => m.usuarioId),
    );
    const recomendacion = elegirAsesor({
      tipoEvento: lead.tipoEvento,
      preferirEspecialidad: politica.preferirEspecialidad,
      excluirId: null,
      candidatos: asesores
        .filter((m) => disponibles.has(m.usuarioId))
        .map((m) => ({
          id: m.usuarioId,
          peso: Number(m.peso) || 1,
          sinContactar: sinContactar.get(m.usuarioId) ?? 0,
          abiertas: abiertas.get(m.usuarioId) ?? 0,
          nuevosHoy: nuevosDe.get(m.usuarioId) ?? 0,
          ultimoAsignadoEn: m.ultimoAsignadoEn,
          topeSinContactar: m.topeSinContactarOverride ?? politica.topeSinContactar,
          topeAbiertas: m.topeAbiertasOverride ?? politica.topeAbiertas,
          topeNuevosDia: politica.topeNuevosDia,
          especialidades: m.usuario.especialidades.map((e) => e.tipoEvento),
          dentroDeHorario: dentroDeHorario(m.usuario.horarios, ahora, zona),
        })),
    });
    const descartes = new Map(
      recomendacion.explicacion.candidatos.map((c) => [c.id, c] as const),
    );
    const cargaDe = (m: (typeof asesores)[number]) => ({
      id: m.usuarioId,
      peso: Number(m.peso) || 1,
      sinContactar: sinContactar.get(m.usuarioId) ?? 0,
      abiertas: abiertas.get(m.usuarioId) ?? 0,
      nuevosHoy: nuevosDe.get(m.usuarioId) ?? 0,
      ultimoAsignadoEn: m.ultimoAsignadoEn,
      topeSinContactar: m.topeSinContactarOverride ?? politica.topeSinContactar,
      topeAbiertas: m.topeAbiertasOverride ?? politica.topeAbiertas,
      topeNuevosDia: politica.topeNuevosDia,
      especialidades: m.usuario.especialidades.map((e) => e.tipoEvento),
      dentroDeHorario: dentroDeHorario(m.usuario.horarios, ahora, zona),
    });
    const filas = asesores.map((m) => {
      const expl = descartes.get(m.usuarioId);
      // Quien qued贸 fuera de la recomendaci贸n (no disponible) se eval煤a aqu铆
      // para que el coordinador vea por qu茅 y aun as铆 pueda elegirlo.
      // Disponibilidad no bloquea la asignaci贸n manual: solo explica por qu茅
      // el motor no lo recomendar铆a. Los topes y el horario s铆 bloquean.
      const motivoDescarte = expl
        ? (expl.descarte ?? null)
        : descartar(cargaDe(m), null);
      return {
        asesorId: m.usuarioId,
        nombre: m.usuario.nombre,
        activo: m.usuario.activo,
        disponible: m.usuario.disponible,
        recibeAsignacion: m.recibeAsignacion,
        dentroDeHorario: dentroDeHorario(m.usuario.horarios, ahora, zona),
        abiertas: abiertas.get(m.usuarioId) ?? 0,
        sinContactar: sinContactar.get(m.usuarioId) ?? 0,
        listosSinPropuesta: listos.get(m.usuarioId) ?? 0,
        fueraDeSla: enSla.get(m.usuarioId) ?? 0,
        peso: Number(m.peso) || 1,
        especialidades: m.usuario.especialidades.map((e) => e.tipoEvento),
        elegible: motivoDescarte == null,
        descarte: motivoDescarte,
        esActual: lead.asesorAsignadoId === m.usuarioId,
        esRecomendado: recomendacion.elegidoId === m.usuarioId,
      };
    });
    filas.sort((a, b) => {
      if (a.esRecomendado !== b.esRecomendado) return a.esRecomendado ? -1 : 1;
      if (a.elegible !== b.elegible) return a.elegible ? -1 : 1;
      if (a.esActual !== b.esActual) return a.esActual ? -1 : 1;
      if (a.abiertas !== b.abiertas) return a.abiertas - b.abiertas;
      return a.nombre.localeCompare(b.nombre);
    });
    const recomendado = filas.find((f) => f.esRecomendado) ?? null;
    const actual = filas.find((f) => f.esActual) ?? null;
    return {
      clienteId: lead.clienteId,
      oportunidadId: lead.oportunidadId,
      sedeId: lead.sedeId,
      actual: actual ? { asesorId: actual.asesorId, nombre: actual.nombre } : null,
      recomendadoId: recomendado?.asesorId ?? null,
      motivoRecomendacion: recomendado
        ? motivoRecomendacion(recomendado)
        : motivoSinRecomendacion(filas),
      candidatos: filas,
    };
  }

  private async contarPorAsesor(
    ids: string[],
    where: Prisma.OportunidadWhereInput,
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma!.oportunidad.groupBy({
      by: ["asesorAsignadoId"],
      where: { ...where, asesorAsignadoId: { in: ids } },
      _count: { _all: true },
    });
    const out = new Map<string, number>();
    for (const fila of filas) {
      if (fila.asesorAsignadoId) out.set(fila.asesorAsignadoId, fila._count._all);
    }
    return out;
  }

  private async contarFueraDeSla(
    ids: string[],
    ahora: Date,
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma!.oportunidad.findMany({
      where: {
        asesorAsignadoId: { in: ids },
        etapa: { notIn: [...ETAPAS_CERRADAS] },
        primerContactoHumanoEn: null,
        conversaciones: {
          some: { estadoBot: "escalado", slaVenceEn: { lt: ahora } },
        },
      },
      select: { asesorAsignadoId: true },
    });
    const out = new Map<string, number>();
    for (const fila of filas) {
      if (!fila.asesorAsignadoId) continue;
      out.set(fila.asesorAsignadoId, (out.get(fila.asesorAsignadoId) ?? 0) + 1);
    }
    return out;
  }

  private async contarNuevosHoy(
    ids: string[],
    desde: Date,
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma!.asignacion.groupBy({
      by: ["usuarioDestinoId"],
      where: { usuarioDestinoId: { in: ids }, creadoEn: { gte: desde } },
      _count: { _all: true },
    });
    const out = new Map<string, number>();
    for (const fila of filas) {
      if (fila.usuarioDestinoId) {
        out.set(fila.usuarioDestinoId, fila._count._all);
      }
    }
    return out;
  }

  /**
   * Resuelve el lead a partir del cliente o de la oportunidad, aplicando el
   * scope de sede del actor. Sin oportunidad abierta no hay nada que asignar.
   */
  private async resolverLead(
    actor: PanelUser,
    input: { clienteId?: string; oportunidadId?: string },
    opts: { permitirCerrado?: boolean } = {},
  ): Promise<{
    clienteId: string;
    oportunidadId: string;
    sedeId: string | null;
    asesorAsignadoId: string | null;
    tipoEvento: string | null;
  }> {
    const clienteId = input.clienteId?.trim();
    const oportunidadId = input.oportunidadId?.trim();
    if (!clienteId && !oportunidadId) {
      throw new BadRequestException("DATOS_INCOMPLETOS");
    }
    const opp = await this.prisma!.oportunidad.findFirst({
      where: {
        ...(oportunidadId ? { id: oportunidadId } : {}),
        ...(clienteId ? { clienteId } : {}),
        ...(opts.permitirCerrado
          ? {}
          : { etapa: { notIn: [...ETAPAS_CERRADAS] } }),
      },
      orderBy: { actualizadoEn: "desc" },
      select: {
        id: true,
        clienteId: true,
        tipoEvento: true,
        asesorAsignadoId: true,
        cliente: {
          select: { id: true, sedeInteresId: true, asesorAsignadoId: true },
        },
      },
    });
    if (!opp) throw new NotFoundException("OPORTUNIDAD_NOT_FOUND");
    const sede = opp.cliente.sedeInteresId ?? null;
    if (actor.sedeIds.length && sede && !actor.sedeIds.includes(sede)) {
      throw new NotFoundException("OPORTUNIDAD_NOT_FOUND");
    }
    return {
      clienteId: opp.clienteId,
      oportunidadId: opp.id,
      sedeId: sede ?? (actor.sedeIds.length === 1 ? actor.sedeIds[0]! : SEDE_ID),
      asesorAsignadoId: opp.asesorAsignadoId ?? opp.cliente.asesorAsignadoId,
      tipoEvento: opp.tipoEvento,
    };
  }

  /** Vuelve a avisar al due駉 actual y deja el resultado en la asignaci髇 vigente. */
  async reenviarAviso(
    actor: PanelUser,
    oportunidadId: string,
  ): Promise<{
    oportunidadId: string;
    asesorId: string;
    estado: "pendiente" | "enviada" | "fallida" | "sin_correo" | "sin_config";
    detalle: string | null;
  }> {
    if (!oportunidadId) throw new BadRequestException("DATOS_INCOMPLETOS");
    if (actor.role !== "coordinador" && actor.role !== "admin") {
      throw new ForbiddenException();
    }
    if (!this.puedeEscribir() || !this.alertas) {
      throw new BadRequestException("AVISO_NO_DISPONIBLE");
    }
    const opp = await this.prisma!.oportunidad.findUnique({
      where: { id: oportunidadId },
      select: {
        id: true,
        clienteId: true,
        asesorAsignadoId: true,
        cliente: {
          select: { id: true, sedeInteresId: true, asesorAsignadoId: true },
        },
        conversaciones: {
          orderBy: { actualizadoEn: "desc" },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!opp) throw new NotFoundException("OPORTUNIDAD_NOT_FOUND");
    if (actor.sedeIds.length) {
      const sede = opp.cliente.sedeInteresId;
      if (sede && !actor.sedeIds.includes(sede)) {
        throw new NotFoundException("OPORTUNIDAD_NOT_FOUND");
      }
    }
    const asesorId = opp.asesorAsignadoId ?? opp.cliente.asesorAsignadoId;
    if (!asesorId) throw new BadRequestException("SIN_ASESOR");
    await this.asegurarFilaAviso(
      opp.id,
      opp.clienteId,
      asesorId,
      actor.userId,
      actor.role === "admin" ? "admin" : "coordinador",
    );
    const aviso = await this.alertas.avisarAsignacion({
      conversacionId: opp.conversaciones[0]?.id ?? `oportunidad:${opp.id}`,
      asesorId,
      clienteId: opp.clienteId,
      forzar: true,
    });
    const guardado = await this.marcarNotificacion(
      { clienteId: opp.clienteId, asesorId },
      aviso,
      { presionadoEn: new Date() },
    );
    await this.prisma!.interaccion.create({
      data: {
        clienteId: opp.clienteId,
        oportunidadId: opp.id,
        conversacionId: opp.conversaciones[0]?.id ?? null,
        tipo: "asignacion",
        actor: actor.role === "admin" ? "admin" : "coordinador",
        resumen: "Aviso reenviado al asesor",
        payload: {
          asesorId,
          estado: guardado.estado,
          detalle: guardado.detalle,
          usuarioId: actor.userId,
          presion: true,
        },
      },
    });
    this.realtime?.emit({ type: "bandeja", clienteId: opp.clienteId });
    return {
      oportunidadId: opp.id,
      asesorId,
      estado: guardado.estado,
      detalle: guardado.detalle,
    };
  }

  async carga(actor: PanelUser) {
    if (!this.puedeEscribir()) return [];
    const ahora = Date.now();
    const asesores = await this.prisma!.usuario.findMany({
      where: {
        rol: "asesor",
        ...(actor.sedeIds.length
          ? { sedes: { some: { sedeId: { in: actor.sedeIds } } } }
          : {}),
      },
      select: {
        id: true,
        nombre: true,
        disponible: true,
        activo: true,
        oportunidadesAsignadas: {
          where: { etapa: { notIn: [...ETAPAS_CERRADAS] } },
          select: {
            primerContactoHumanoEn: true,
            listoParaCotizar: true,
            etapa: true,
            conversaciones: { select: { estadoBot: true, slaVenceEn: true } },
          },
        },
      },
      orderBy: { nombre: "asc" },
    });
    return asesores.map((asesor) => {
      const abiertas = asesor.oportunidadesAsignadas;
      return {
        asesorId: asesor.id,
        nombre: asesor.nombre,
        disponible: asesor.disponible,
        activo: asesor.activo,
        abiertas: abiertas.length,
        sinContactar: abiertas.filter((o) => !o.primerContactoHumanoEn).length,
        listosSinPropuesta: abiertas.filter(
          (o) =>
            o.listoParaCotizar &&
            o.etapa !== "propuesta" &&
            o.etapa !== "negociacion",
        ).length,
        fueraDeSla: abiertas.filter(
          (o) =>
            !o.primerContactoHumanoEn &&
            o.conversaciones.some(
              (c) =>
                c.estadoBot === "escalado" &&
                c.slaVenceEn != null &&
                c.slaVenceEn.getTime() < ahora,
            ),
        ).length,
      };
    });
  }

  async listarCola(actor: PanelUser) {
    if (!this.puedeEscribir()) return [];
    return this.prisma!.colaAsignacion.findMany({
      where: {
        estado: "esperando",
        ...(actor.sedeIds.length ? { sedeId: { in: actor.sedeIds } } : {}),
      },
      orderBy: { creadoEn: "asc" },
      include: {
        oportunidad: {
          select: {
            id: true,
            clienteId: true,
            calificacion: true,
            tipoEvento: true,
            cliente: { select: { nombre: true } },
          },
        },
      },
    });
  }

  async drenarSede(sedeId: string): Promise<number> {
    if (!this.puedeEscribir()) return 0;
    const filas = await this.prisma!.colaAsignacion.findMany({
      where: {
        sedeId,
        estado: "esperando",
        motivo: { in: ["sin_disponibles", "todos_en_tope", "dueno_inactivo"] },
      },
      orderBy: { creadoEn: "asc" },
      take: 50,
      select: { oportunidadId: true },
    });
    let asignadas = 0;
    for (const fila of filas) {
      const res = await this.asignar({
        oportunidadId: fila.oportunidadId,
        disparador: "drenado",
        motivo: "drenado_cola",
      });
      if (res?.estado === "asignado" || res?.estado === "conservado") asignadas += 1;
    }
    return asignadas;
  }

  async drenarHistoricos(): Promise<number> {
    if (!this.puedeEscribir()) return 0;
    const opps = await this.prisma!.oportunidad.findMany({
      where: {
        asesorAsignadoId: null,
        etapa: { notIn: [...ETAPAS_CERRADAS] },
        OR: [
          { calificacion: "calificado" },
          { conversaciones: { some: { estadoBot: "escalado" } } },
        ],
      },
      select: {
        id: true,
        conversaciones: {
          where: { estadoBot: "escalado" },
          take: 1,
          select: { id: true },
        },
      },
      take: 100,
    });
    let n = 0;
    for (const opp of opps) {
      const escalado = opp.conversaciones.length > 0;
      const res = await this.asignar({
        oportunidadId: opp.id,
        disparador: escalado ? "handoff" : "calificado",
        motivo: "drenado_historico",
      });
      if (res?.estado === "asignado") n += 1;
    }
    return n;
  }

  async marcarPrimerContacto(conversacionId: string): Promise<{
    asesorId: string | null;
    primerContacto: boolean;
  } | null> {
    if (!this.puedeEscribir()) return null;
    const conv = await this.prisma!.conversacion.findUnique({
      where: { id: conversacionId },
      select: {
        id: true,
        escaladoEn: true,
        slaVenceEn: true,
        clienteId: true,
        oportunidadId: true,
        cliente: { select: { asesorAsignadoId: true } },
        oportunidad: {
          select: { primerContactoHumanoEn: true, asesorAsignadoId: true },
        },
      },
    });
    if (!conv) return null;
    const asesorId =
      conv.oportunidad.asesorAsignadoId ?? conv.cliente.asesorAsignadoId;
    if (conv.oportunidad.primerContactoHumanoEn) {
      return { asesorId, primerContacto: false };
    }
    const ahora = new Date();
    await this.prisma!.oportunidad.update({
      where: { id: conv.oportunidadId },
      data: { primerContactoHumanoEn: ahora },
    });
    const latenciaMs = conv.escaladoEn
      ? ahora.getTime() - conv.escaladoEn.getTime()
      : null;
    const fueraDeVentana = conv.slaVenceEn
      ? ahora.getTime() > conv.slaVenceEn.getTime()
      : null;
    await this.prisma!.eventoOperativo.create({
      data: {
        tipo: "primer_mensaje_humano",
        actor: "asesor",
        clienteId: conv.clienteId,
        oportunidadId: conv.oportunidadId,
        conversacionId: conv.id,
        payload: { latenciaMs, fueraDeVentana, asesorId },
      },
    });
    return { asesorId, primerContacto: true };
  }

  async barrido(): Promise<void> {
    if (!this.puedeEscribir() || this.corriendo) return;
    this.corriendo = true;
    try {
      const sedes = await this.prisma!.colaAsignacion.findMany({
        where: {
          estado: "esperando",
          motivo: { in: ["sin_disponibles", "todos_en_tope", "dueno_inactivo"] },
        },
        select: { sedeId: true },
        distinct: ["sedeId"],
      });
      for (const sede of sedes) await this.drenarSede(sede.sedeId);
      await this.vigilarSla();
    } finally {
      this.corriendo = false;
    }
  }

  private async vigilarSla(): Promise<void> {
    const politicas = await this.prisma!.politicaAsignacion.findMany({
      select: { sedeId: true, slaReasignar: true },
    });
    const reasignar = new Set(
      politicas.filter((p) => p.slaReasignar).map((p) => p.sedeId),
    );
    const vencidas = await this.prisma!.oportunidad.findMany({
      where: {
        primerContactoHumanoEn: null,
        asesorAsignadoId: { not: null },
        etapa: { notIn: [...ETAPAS_CERRADAS] },
        conversaciones: {
          some: { slaVenceEn: { lt: new Date() }, estadoBot: "escalado" },
        },
      },
      select: {
        id: true,
        asesorAsignadoId: true,
        cliente: { select: { id: true, sedeInteresId: true } },
        conversaciones: {
          orderBy: { actualizadoEn: "desc" },
          take: 1,
          select: { id: true },
        },
      },
      take: 30,
    });
    for (const opp of vencidas) {
      const sedeId = opp.cliente.sedeInteresId ?? SEDE_ID;
      if (reasignar.has(sedeId)) {
        await this.asignar({
          oportunidadId: opp.id,
          disparador: "sla",
          excluirAsesorId: opp.asesorAsignadoId ?? undefined,
          motivo: "sla_vencido",
        });
        continue;
      }
      if (this.slaAvisados.has(opp.id)) continue;
      this.slaAvisados.add(opp.id);
      const conversacionId = opp.conversaciones[0]?.id ?? null;
      if (!conversacionId) continue;
      await this.alertas?.avisarCola({
        conversacionId,
        sedeId,
        motivo: "sla_vencido",
        clienteId: opp.cliente.id,
      });
    }
  }

  private async encolarExploracion(
    oportunidadId: string,
    sedeHint: string | null,
  ): Promise<AsignarResult | null> {
    if (!this.puedeEscribir()) return null;
    try {
      const result = await this.prisma!.$transaction(async (tx) => {
        const opp = await tx.oportunidad.findUnique({
          where: { id: oportunidadId },
          select: {
            id: true,
            asesorAsignadoId: true,
            cliente: { select: { id: true, sedeInteresId: true } },
            conversaciones: {
              orderBy: { actualizadoEn: "desc" },
              take: 1,
              select: { id: true },
            },
          },
        });
        if (!opp) return omitido();
        if (opp.asesorAsignadoId) {
          return conservado(opp.asesorAsignadoId, opp.cliente.id, opp.conversaciones[0]?.id ?? null, opp.cliente.sedeInteresId);
        }
        const sede = await this.resolverSede(tx, opp.cliente.sedeInteresId ?? sedeHint);
        if (!sede) return omitido(opp.cliente.id);
        const creadaCola = await this.encolar(tx, {
          oportunidadId: opp.id,
          sedeId: sede.id,
          disparador: "exploracion",
          motivo: "en_exploracion",
          detalle: null,
        });
        return {
          estado: "en_cola" as const,
          asesorId: null,
          motivoCola: "en_exploracion" as const,
          sedeId: sede.id,
          conversacionId: opp.conversaciones[0]?.id ?? null,
          clienteId: opp.cliente.id,
          creadaCola,
        };
      });
      return result;
    } catch (err) {
      this.fallo(`exploracion ${oportunidadId}`, err);
      return null;
    }
  }

  private async asignarEn(tx: Tx, input: AsignarInput): Promise<AsignarResult> {
    const opp = await tx.oportunidad.findUnique({
      where: { id: input.oportunidadId },
      include: {
        cliente: {
          select: { id: true, sedeInteresId: true, asesorAsignadoId: true },
        },
        conversaciones: {
          orderBy: { actualizadoEn: "desc" },
          take: 1,
          select: { id: true, cola: true, slaVenceEn: true },
        },
      },
    });
    if (!opp) return omitido();

    const sede = await this.resolverSede(tx, opp.cliente.sedeInteresId);
    if (!sede) return omitido(opp.cliente.id);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"asignacion:" + sede.id}))`;

    const vigente = await tx.asignacion.findFirst({
      where: { oportunidadId: opp.id, vigente: true },
      select: { usuarioDestinoId: true },
    });
    const duenoId = vigente?.usuarioDestinoId ?? opp.asesorAsignadoId;
    const dueno = duenoId
      ? await tx.usuario.findUnique({
          where: { id: duenoId },
          select: { id: true, activo: true },
        })
      : null;
    const convId = opp.conversaciones[0]?.id ?? null;

    if (input.disparador === "manual") {
      if (!input.asesorId) return omitido(opp.cliente.id, sede.id, convId);
      if (dueno?.activo && dueno.id === input.asesorId) {
        return conservado(dueno.id, opp.cliente.id, convId, sede.id);
      }
      const destino = await tx.usuario.findFirst({
        where: { id: input.asesorId, rol: "asesor", activo: true },
        select: { id: true },
      });
      if (!destino) return omitido(opp.cliente.id, sede.id, convId);
      await this.escribir(tx, {
        opp,
        sedeId: sede.id,
        asesorId: destino.id,
        origenId: duenoId,
        regla: "manual",
        actor: input.actor ?? "coordinador",
        actorUsuarioId: input.actorUsuarioId ?? null,
        motivo: input.motivo ?? "reasignacion_manual",
        explicacion: { manual: true },
        // Asignar a mano tambi茅n arranca la ventana de contacto humano.
        slaMinutos: await this.minutosSla(
          tx,
          sede.id,
          opp.conversaciones[0]?.cola ?? null,
        ),
      });
      return asignado(destino.id, opp.cliente.id, convId, sede.id);
    }

    if (input.disparador === "sla") {
      const politica = await this.politicaDe(tx, sede.id);
      const sla = opp.conversaciones[0]?.slaVenceEn ?? null;
      if (
        !politica.slaReasignar ||
        opp.primerContactoHumanoEn ||
        !sla ||
        sla.getTime() > Date.now()
      ) {
        return omitido(opp.cliente.id, sede.id, convId);
      }
    } else if (dueno?.activo) {
      return conservado(dueno.id, opp.cliente.id, convId, sede.id);
    }

    const excluir =
      input.disparador === "sla"
        ? (input.excluirAsesorId ?? duenoId)
        : (input.excluirAsesorId ?? null);

    if (input.disparador !== "sla") {
      const sticky = await this.duenoPrevio(tx, opp.cliente.asesorAsignadoId, sede.id, excluir);
      if (sticky) {
        await this.escribir(tx, {
          opp,
          sedeId: sede.id,
          asesorId: sticky,
          origenId: duenoId,
          regla: "menor_carga_sede",
          actor: "sistema",
          actorUsuarioId: null,
          motivo: "recontacto",
          explicacion: { sticky: true },
          slaMinutos: await this.minutosSla(tx, sede.id, opp.conversaciones[0]?.cola ?? null),
        });
        return asignado(sticky, opp.cliente.id, convId, sede.id);
      }
    }

    const decision = await this.decidir(tx, {
      sede,
      tipoEvento: opp.tipoEvento,
      excluirId: excluir,
    });
    if (!decision.elegidoId) {
      const motivoCola =
        duenoId && !dueno?.activo
          ? "dueno_inactivo"
          : (decision.motivoCola ?? "sin_disponibles");
      if (duenoId) await this.soltarDueno(tx, opp.id, opp.cliente.id);
      const creadaCola = await this.encolar(tx, {
        oportunidadId: opp.id,
        sedeId: sede.id,
        disparador: input.disparador === "exploracion" ? "exploracion" : input.disparador,
        motivo: motivoCola,
        detalle: comoJson(decision.explicacion),
      });
      return {
        estado: "en_cola",
        asesorId: null,
        motivoCola,
        sedeId: sede.id,
        conversacionId: convId,
        clienteId: opp.cliente.id,
        creadaCola,
      };
    }

    const previoInelegible =
      opp.cliente.asesorAsignadoId != null &&
      opp.cliente.asesorAsignadoId !== decision.elegidoId &&
      !dueno?.activo;
    await this.escribir(tx, {
      opp,
      sedeId: sede.id,
      asesorId: decision.elegidoId,
      origenId: duenoId,
      regla: "menor_carga_sede",
      actor: "sistema",
      actorUsuarioId: null,
      motivo: previoInelegible
        ? "dueno_inactivo"
        : (input.motivo ?? input.disparador),
      explicacion: comoJson(decision.explicacion),
      slaMinutos: await this.minutosSla(tx, sede.id, opp.conversaciones[0]?.cola ?? null),
    });
    return asignado(decision.elegidoId, opp.cliente.id, convId, sede.id);
  }

  private async decidir(
    tx: Tx,
    input: {
      sede: { id: string; zonaHoraria: string };
      tipoEvento: string | null;
      excluirId: string | null;
    },
  ): Promise<DecisionAsignacion> {
    const politica = await this.politicaDe(tx, input.sede.id);
    const miembros = await tx.usuarioSede.findMany({
      where: {
        sedeId: input.sede.id,
        recibeAsignacion: true,
        usuario: { rol: "asesor", activo: true, disponible: true },
      },
      include: {
        usuario: {
          include: {
            especialidades: true,
            horarios: { where: { sedeId: input.sede.id } },
          },
        },
      },
    });
    const ids = miembros.map((m) => m.usuarioId);
    const ahora = new Date();
    const desde = inicioDelDia(input.sede.zonaHoraria, ahora);
    const [abiertas, sinContactar, nuevos] = await Promise.all([
      ids.length
        ? tx.oportunidad.groupBy({
            by: ["asesorAsignadoId"],
            where: {
              asesorAsignadoId: { in: ids },
              etapa: { notIn: [...ETAPAS_CERRADAS] },
            },
            _count: { _all: true },
          })
        : [],
      ids.length
        ? tx.oportunidad.groupBy({
            by: ["asesorAsignadoId"],
            where: {
              asesorAsignadoId: { in: ids },
              etapa: { notIn: [...ETAPAS_CERRADAS] },
              primerContactoHumanoEn: null,
            },
            _count: { _all: true },
          })
        : [],
      ids.length
        ? tx.asignacion.groupBy({
            by: ["usuarioDestinoId"],
            where: { usuarioDestinoId: { in: ids }, creadoEn: { gte: desde } },
            _count: { _all: true },
          })
        : [],
    ]);
    const mapa = (filas: Array<{ asesorAsignadoId: string | null; _count: { _all: number } }>) => {
      const out = new Map<string, number>();
      for (const fila of filas) {
        if (fila.asesorAsignadoId) out.set(fila.asesorAsignadoId, fila._count._all);
      }
      return out;
    };
    const abiertasDe = mapa(abiertas);
    const sinDe = mapa(sinContactar);
    const nuevosDe = new Map<string, number>();
    for (const fila of nuevos) {
      if (fila.usuarioDestinoId) {
        nuevosDe.set(fila.usuarioDestinoId, fila._count._all);
      }
    }

    return elegirAsesor({
      tipoEvento: input.tipoEvento,
      preferirEspecialidad: politica.preferirEspecialidad,
      excluirId: input.excluirId,
      candidatos: miembros.map((m) => ({
        id: m.usuarioId,
        peso: Number(m.peso) || 1,
        sinContactar: sinDe.get(m.usuarioId) ?? 0,
        abiertas: abiertasDe.get(m.usuarioId) ?? 0,
        nuevosHoy: nuevosDe.get(m.usuarioId) ?? 0,
        ultimoAsignadoEn: m.ultimoAsignadoEn,
        topeSinContactar: m.topeSinContactarOverride ?? politica.topeSinContactar,
        topeAbiertas: m.topeAbiertasOverride ?? politica.topeAbiertas,
        topeNuevosDia: politica.topeNuevosDia,
        especialidades: m.usuario.especialidades.map((e) => e.tipoEvento),
        dentroDeHorario: dentroDeHorario(
          m.usuario.horarios,
          ahora,
          input.sede.zonaHoraria,
        ),
      })),
    });
  }

  private async duenoPrevio(
    tx: Tx,
    usuarioId: string | null,
    sedeId: string,
    excluir: string | null,
  ): Promise<string | null> {
    if (!usuarioId || usuarioId === excluir) return null;
    const membresia = await tx.usuarioSede.findUnique({
      where: { usuarioId_sedeId: { usuarioId, sedeId } },
      include: { usuario: { select: { activo: true, rol: true } } },
    });
    if (
      !membresia?.recibeAsignacion ||
      !membresia.usuario.activo ||
      membresia.usuario.rol !== "asesor"
    ) {
      return null;
    }
    return usuarioId;
  }

  private async escribir(
    tx: Tx,
    input: {
      opp: {
        id: string;
        clienteId: string;
        conversaciones: Array<{ id: string; cola: string | null; slaVenceEn: Date | null }>;
      };
      sedeId: string;
      asesorId: string;
      origenId: string | null;
      regla: "manual" | "menor_carga_sede";
      actor: "sistema" | "coordinador" | "admin";
      actorUsuarioId: string | null;
      motivo: string;
      explicacion: Prisma.InputJsonValue;
      slaMinutos: number | null;
    },
  ): Promise<void> {
    const ahora = new Date();
    await tx.asignacion.updateMany({
      where: { oportunidadId: input.opp.id, vigente: true },
      data: { vigente: false },
    });
    await tx.asignacion.create({
      data: {
        clienteId: input.opp.clienteId,
        oportunidadId: input.opp.id,
        usuarioDestinoId: input.asesorId,
        usuarioOrigenId: input.origenId,
        regla: input.regla,
        actor: input.actor,
        actorUsuarioId: input.actorUsuarioId,
        motivo: input.motivo,
        explicacion: input.explicacion,
        vigente: true,
        notificacionEstado: "pendiente",
      },
    });
    await tx.cliente.update({
      where: { id: input.opp.clienteId },
      data: { asesorAsignadoId: input.asesorId },
    });
    await tx.oportunidad.update({
      where: { id: input.opp.id },
      data: { asesorAsignadoId: input.asesorId },
    });
    await tx.conversacion.updateMany({
      where: { oportunidadId: input.opp.id },
      data: { asesorLockId: input.asesorId },
    });
    const conv = input.opp.conversaciones[0];
    if (conv && !conv.slaVenceEn && input.slaMinutos != null) {
      await tx.conversacion.update({
        where: { id: conv.id },
        data: { slaVenceEn: new Date(ahora.getTime() + input.slaMinutos * 60_000) },
      });
    }
    await tx.usuarioSede.updateMany({
      where: { usuarioId: input.asesorId, sedeId: input.sedeId },
      data: { ultimoAsignadoEn: ahora },
    });
    await tx.colaAsignacion.updateMany({
      where: { oportunidadId: input.opp.id, estado: "esperando" },
      data: { estado: "asignada", asignadaEn: ahora },
    });
    await tx.eventoOperativo.create({
      data: {
        tipo: "asignacion",
        actor: input.actor,
        clienteId: input.opp.clienteId,
        oportunidadId: input.opp.id,
        conversacionId: conv?.id ?? null,
        sede: input.sedeId,
        payload: {
          asesorId: input.asesorId,
          origenId: input.origenId,
          regla: input.regla,
          motivo: input.motivo,
        },
      },
    });
    await tx.interaccion.create({
      data: {
        clienteId: input.opp.clienteId,
        oportunidadId: input.opp.id,
        conversacionId: conv?.id ?? null,
        tipo: "asignacion",
        actor: input.actor,
        resumen: "Asesor asignado",
        payload: {
          asesorId: input.asesorId,
          origenId: input.origenId,
          regla: input.regla,
          motivo: input.motivo,
        },
      },
    });
  }

  private async soltarDueno(tx: Tx, oportunidadId: string, clienteId: string): Promise<void> {
    await tx.asignacion.updateMany({
      where: { oportunidadId, vigente: true },
      data: { vigente: false },
    });
    await tx.cliente.update({
      where: { id: clienteId },
      data: { asesorAsignadoId: null },
    });
    await tx.oportunidad.update({
      where: { id: oportunidadId },
      data: { asesorAsignadoId: null },
    });
    await tx.conversacion.updateMany({
      where: { oportunidadId },
      data: { asesorLockId: null },
    });
  }

  private async encolar(
    tx: Tx,
    input: {
      oportunidadId: string;
      sedeId: string;
      disparador: DisparadorAsignar;
      motivo: "sin_disponibles" | "todos_en_tope" | "en_exploracion" | "dueno_inactivo";
      detalle: Prisma.InputJsonValue | null;
    },
  ): Promise<boolean> {
    const existente = await tx.colaAsignacion.findFirst({
      where: { oportunidadId: input.oportunidadId, estado: "esperando" },
      select: { id: true, motivo: true },
    });
    if (existente) {
      if (existente.motivo === input.motivo) return false;
      await tx.colaAsignacion.update({
        where: { id: existente.id },
        data: {
          motivo: input.motivo,
          disparador: input.disparador,
          detalle: input.detalle ?? undefined,
          intentos: { increment: 1 },
        },
      });
      return false;
    }
    try {
      await tx.colaAsignacion.create({
        data: {
          oportunidadId: input.oportunidadId,
          sedeId: input.sedeId,
          disparador: input.disparador,
          motivo: input.motivo,
          detalle: input.detalle ?? undefined,
          estado: "esperando",
        },
      });
      return true;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "P2002") return false;
      throw err;
    }
  }

  private async resolverSede(
    tx: Tx,
    sedeId: string | null,
  ): Promise<{ id: string; zonaHoraria: string } | null> {
    const preferida = sedeId || SEDE_ID;
    const sede = await tx.sede.findUnique({
      where: { id: preferida },
      select: { id: true, zonaHoraria: true },
    });
    if (sede) return sede;
    if (preferida === SEDE_ID) return null;
    return tx.sede.findUnique({
      where: { id: SEDE_ID },
      select: { id: true, zonaHoraria: true },
    });
  }

  private async politicaDe(tx: Tx, sedeId: string) {
    const existente = await tx.politicaAsignacion.findUnique({ where: { sedeId } });
    if (existente) return existente;
    try {
      return await tx.politicaAsignacion.create({ data: { sedeId } });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "P2002") throw err;
      const otra = await tx.politicaAsignacion.findUnique({ where: { sedeId } });
      if (!otra) throw err;
      return otra;
    }
  }

  private async minutosSla(tx: Tx, sedeId: string, cola: string | null): Promise<number> {
    if (cola === "comercial") return 15;
    const politica = await this.politicaDe(tx, sedeId);
    return politica.slaMinutos;
  }

  private async avisar(result: AsignarResult): Promise<void> {
    if (result.estado === "asignado" && result.asesorId) {
      this.notifications?.notifyAsignacion({
        conversacionId: result.conversacionId ?? "",
        asesorId: result.asesorId,
        motivo: "asignacion",
      });
      let aviso: ResultadoAvisoAsignacion;
      try {
        if (!result.conversacionId) {
          aviso = {
            estado: "fallida",
            detalle: "El expediente no tiene conversaci髇 para avisar",
          };
        } else if (!this.alertas) {
          aviso = {
            estado: "fallida",
            detalle: "Servicio de avisos no disponible",
          };
        } else {
          aviso = await this.alertas.avisarAsignacion({
            conversacionId: result.conversacionId,
            asesorId: result.asesorId,
            clienteId: result.clienteId,
          });
        }
      } catch (err) {
        this.fallo(`avisar ${result.clienteId ?? ""}`, err);
        aviso = { estado: "fallida", detalle: "No se pudo enviar el aviso" };
      }
      await this.marcarNotificacion(
        { clienteId: result.clienteId, asesorId: result.asesorId },
        aviso,
      );
      return;
    }
    if (
      result.estado === "en_cola" &&
      result.creadaCola &&
      result.motivoCola &&
      result.motivoCola !== "en_exploracion" &&
      result.conversacionId &&
      result.sedeId
    ) {
      await this.alertas?.avisarCola({
        conversacionId: result.conversacionId,
        sedeId: result.sedeId,
        motivo: result.motivoCola,
        clienteId: result.clienteId,
      });
    }
  }

  private async asegurarFilaAviso(
    oportunidadId: string,
    clienteId: string,
    asesorId: string,
    actorUsuarioId: string,
    actor: "admin" | "coordinador" = "admin",
  ): Promise<void> {
    await this.prisma!.$transaction(async (tx) => {
      const vigente = await tx.asignacion.findFirst({
        where: { oportunidadId, vigente: true },
        select: { id: true, usuarioDestinoId: true },
      });
      if (vigente?.usuarioDestinoId === asesorId) {
        await tx.asignacion.update({
          where: { id: vigente.id },
          data: { notificacionEstado: "pendiente", notificacionDetalle: null },
        });
        return;
      }
      if (vigente) {
        await tx.asignacion.update({
          where: { id: vigente.id },
          data: { vigente: false },
        });
      }
      await tx.asignacion.create({
        data: {
          clienteId,
          oportunidadId,
          usuarioDestinoId: asesorId,
          actor,
          actorUsuarioId,
          regla: "manual",
          motivo: "reenvio_aviso",
          explicacion: { reenvio: true },
          vigente: true,
          notificacionEstado: "pendiente",
        },
      });
    });
  }

  private async marcarNotificacion(
    destino: { clienteId: string | null; asesorId: string },
    aviso: ResultadoAvisoAsignacion,
    extras?: { presionadoEn?: Date },
  ): Promise<{
    estado: "pendiente" | "enviada" | "fallida" | "sin_correo" | "sin_config";
    detalle: string | null;
  }> {
    const guardado = estadoPersistido(aviso);
    if (!this.prisma || !destino.clienteId) return guardado;
    try {
      await this.prisma.asignacion.updateMany({
        where: {
          clienteId: destino.clienteId,
          usuarioDestinoId: destino.asesorId,
          vigente: true,
        },
        data: {
          notificacionEstado: guardado.estado,
          notificacionDetalle: guardado.detalle,
          notificacionEn: new Date(),
          ...(extras?.presionadoEn ? { presionadoEn: extras.presionadoEn } : {}),
        },
      });
    } catch (err) {
      this.fallo(`registrar aviso ${destino.clienteId}`, err);
    }
    return guardado;
  }

  private puedeEscribir(): boolean {
    return Boolean(this.prisma && process.env.DATABASE_URL);
  }

  private fallo(contexto: string, err: unknown): void {
    this.logger.warn(
      `${contexto}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function estadoPersistido(aviso: ResultadoAvisoAsignacion): {
  estado: "pendiente" | "enviada" | "fallida" | "sin_correo" | "sin_config";
  detalle: string | null;
} {
  if (aviso.estado === "omitida") {
    return {
      estado: "enviada",
      detalle: aviso.detalle ?? "El aviso ya se hab韆 enviado",
    };
  }
  return { estado: aviso.estado, detalle: aviso.detalle };
}

function comoJson(valor: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(valor)) as Prisma.InputJsonValue;
}

/** Lenguaje claro del motor para el banner del popover. */
function motivoRecomendacion(fila: {
  abiertas: number;
  sinContactar: number;
  peso: number;
}): string {
  const carga =
    fila.peso === 1
      ? `${fila.sinContactar} sin contactar 路 ${fila.abiertas} abiertas`
      : `${fila.sinContactar} sin contactar 路 ${fila.abiertas} abiertas 路 peso ${fila.peso}`;
  return `Menor carga: ${carga}`;
}

function motivoSinRecomendacion(
  filas: Array<{
    elegible: boolean;
    descarte: string | null;
    recibeAsignacion: boolean;
    disponible: boolean;
  }>,
): string | null {
  if (filas.length === 0) return "No hay asesores en la sede de este lead.";
  const disponibles = filas.filter((f) => f.disponible);
  if (disponibles.length === 0) {
    return "Ning煤n asesor disponible: puedes asignar a mano.";
  }
  if (disponibles.every((f) => !f.elegible)) {
    return "Todos los asesores disponibles est谩n en su tope o fuera de horario.";
  }
  return "Sin recomendaci贸n del motor: elige un asesor.";
}

function omitido(
  clienteId: string | null = null,
  sedeId: string | null = null,
  conversacionId: string | null = null,
): AsignarResult {
  return {
    estado: "omitido",
    asesorId: null,
    motivoCola: null,
    sedeId,
    conversacionId,
    clienteId,
    creadaCola: false,
  };
}

function conservado(
  asesorId: string,
  clienteId: string,
  conversacionId: string | null,
  sedeId: string | null,
): AsignarResult {
  return {
    estado: "conservado",
    asesorId,
    motivoCola: null,
    sedeId,
    conversacionId,
    clienteId,
    creadaCola: false,
  };
}

function asignado(
  asesorId: string,
  clienteId: string,
  conversacionId: string | null,
  sedeId: string,
): AsignarResult {
  return {
    estado: "asignado",
    asesorId,
    motivoCola: null,
    sedeId,
    conversacionId,
    clienteId,
    creadaCola: false,
  };
}
