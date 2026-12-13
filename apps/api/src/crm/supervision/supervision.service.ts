import { ForbiddenException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { Prisma, type EtapaPipeline } from "@prisma/client";
import {
  ESPERA_12H_MS,
  ESPERA_24H_MS,
  ETAPA_COTIZACION_LABEL,
  coincideFiltrosSupervision,
  esCaliente,
  motivosCaliente,
  puedeVerSupervision,
  urgenciaEspera,
  type MotivoCaliente,
  type SupervisionCliente,
  type SupervisionEjecutivo,
  type SupervisionGrupo,
  type SupervisionKpis,
  type SupervisionResponse,
  type UltimoAutorSupervision,
} from "@tres-cielos/shared";
import { PrismaService } from "../../prisma/prisma.service";
import type { PanelUser } from "../../auth/auth.types";
import {
  camposCapturadosDe,
  inteligenciaInputDe,
} from "../inteligencia/inteligencia-input";
import { derivarInteligencia } from "../inteligencia/playbook-evento";
import type { ListSupervisionQueryDto } from "./dto/supervision.dto";

const VENTANA_WHATSAPP_MS = 24 * 60 * 60 * 1000;
const MAX_FILAS = 2000;
const ETAPAS_CERRADAS: EtapaPipeline[] = ["ganado", "perdido"];
const SIN_ASIGNAR = "Sin asignar";

type OportunidadRow = Prisma.OportunidadGetPayload<{
  include: {
    cliente: {
      select: {
        id: true;
        nombre: true;
        telefono: true;
        canalOrigen: true;
        asesorAsignadoId: true;
        estadoAtencion: true;
        ultimoContactoEn: true;
        asesorAsignado: { select: { id: true; nombre: true } };
      };
    };
    conversaciones: { orderBy: { actualizadoEn: "desc" }; take: 1 };
    asignaciones: {
      where: { vigente: true };
      orderBy: { creadoEn: "desc" };
      take: 1;
      select: { presionadoEn: true };
    };
  };
}>;

type RelojRow = {
  conversacion_id: string;
  espera_desde: Date | null;
  last_asesor_en: Date | null;
  ultimo_autor: string | null;
  ultimo_en: Date | null;
  last_prospecto_en: Date | null;
};

type RelojHilo = {
  esperaDesde: string | null;
  esperaMs: number | null;
  atorado: boolean;
  huboRespuestaAsesor: boolean;
  ultimoAutor: UltimoAutorSupervision | null;
  ultimoMensajeEn: string | null;
  lastProspectoEn: Date | null;
};

@Injectable()
export class SupervisionService {
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  async listar(
    actor: PanelUser,
    query: ListSupervisionQueryDto = {},
  ): Promise<SupervisionResponse> {
    this.assertPuedeVer(actor);
    this.assertDb();

    const rows = (await this.prisma!.oportunidad.findMany({
      where: {
        AND: [
          { etapa: { notIn: ETAPAS_CERRADAS } },
          { cliente: { estadoAtencion: { not: "cerrado" }, AND: [this.scopeWhere(actor)] } },
        ],
      },
      include: {
        cliente: {
          select: {
            id: true,
            nombre: true,
            telefono: true,
            canalOrigen: true,
            asesorAsignadoId: true,
            estadoAtencion: true,
            ultimoContactoEn: true,
            asesorAsignado: { select: { id: true, nombre: true } },
          },
        },
        conversaciones: {
          orderBy: { actualizadoEn: "desc" as const },
          take: 1,
        },
        asignaciones: {
          where: { vigente: true },
          orderBy: { creadoEn: "desc" as const },
          take: 1,
          select: { presionadoEn: true },
        },
      },
      orderBy: { actualizadoEn: "desc" },
      take: MAX_FILAS + 1,
    })) as OportunidadRow[];

    const truncado = rows.length > MAX_FILAS;
    const acotadas = truncado ? rows.slice(0, MAX_FILAS) : rows;
    const relojes = await this.relojesHumanos(
      acotadas
        .map((row) => row.conversaciones[0]?.id)
        .filter((id): id is string => Boolean(id)),
    );

    const ahora = Date.now();
    const porCliente = new Map<string, SupervisionCliente>();
    for (const row of acotadas) {
      const cliente = this.mapearCliente(row, relojes, ahora);
      const previa = porCliente.get(cliente.clienteId);
      if (!previa || compareFilas(cliente, previa) < 0) {
        porCliente.set(cliente.clienteId, cliente);
      }
    }

    const abiertos = [...porCliente.values()];
    const kpis = kpisDe(abiertos);
    const ejecutivos = ejecutivosDe(abiertos);
    const filtrados = abiertos.filter((fila) =>
      coincideFiltrosSupervision(fila, {
        segmento: query.segmento,
        asesorId: query.asesorId,
        motivo: query.motivo,
        etapa: query.etapa,
        espera: query.espera,
        ventana: query.ventana,
        q: query.q,
      }),
    );
    filtrados.sort(compareFilas);

    return {
      data: {
        kpis,
        ejecutivos,
        grupos: agruparPorEjecutivo(filtrados),
      },
      meta: {
        totalAbiertos: abiertos.length,
        totalFiltrado: filtrados.length,
        generadoEn: new Date(ahora).toISOString(),
        truncado,
      },
    };
  }

  private mapearCliente(
    row: OportunidadRow,
    relojes: Map<string, RelojHilo>,
    ahora: number,
  ): SupervisionCliente {
    const conv = row.conversaciones[0];
    const campos = camposCapturadosDe(conv?.camposCapturados);
    const intel = derivarInteligencia(
      inteligenciaInputDe({
        tipoEvento: row.tipoEvento,
        calificacion: row.calificacion,
        listoParaCotizar: row.listoParaCotizar,
        paqueteTentativoId: row.paqueteTentativoId,
        etapa: row.etapa,
        propuestaEnviadaEn: row.propuestaEnviadaEn,
        visitaEstado: row.visitaEstado,
        intencionVisita: row.intencionVisita,
        fechaTentativa: row.fechaTentativa,
        aforo: row.aforo,
        sede: row.sede,
        campos,
        motivoHandoff: conv?.motivoHandoff ?? null,
        ultimaRuta: conv?.ultimaRuta ?? null,
        pasoGuion: conv?.pasoGuion ?? null,
        ultimoContactoEn: row.cliente.ultimoContactoEn,
        estadoAtencion: row.cliente.estadoAtencion,
      }),
    );
    const senal = {
      ctaGuion: campos.ctaGuion ?? null,
      visitaEstado: row.visitaEstado,
      intencionVisita: row.intencionVisita,
      rutaComercial: campos.rutaComercial ?? conv?.rutaComercial ?? null,
      motivoHandoff: conv?.motivoHandoff ?? null,
      estadoBot: conv?.estadoBot ?? null,
      estadoAtencion: row.cliente.estadoAtencion,
      listoParaCotizar: row.listoParaCotizar,
      intencionNivel: campos.intencionNivel ?? null,
    };
    const motivos = motivosCaliente(senal);
    const reloj = conv ? relojes.get(conv.id) : undefined;
    const esperaMs = reloj?.esperaMs ?? null;
    const lastProspecto = reloj?.lastProspectoEn ?? null;
    const ventanaAbierta =
      conv?.canal !== "whatsapp" ||
      (lastProspecto != null && ahora - lastProspecto.getTime() <= VENTANA_WHATSAPP_MS);
    const asesorId = row.cliente.asesorAsignadoId ?? row.asesorAsignadoId;
    const asesorNombre =
      row.cliente.asesorAsignado?.nombre ??
      (asesorId ? null : SIN_ASIGNAR);

    return {
      clienteId: row.clienteId,
      oportunidadId: row.id,
      conversacionId: conv?.id ?? null,
      nombre: row.cliente.nombre,
      telefono: row.cliente.telefono,
      asesorAsignadoId: asesorId,
      asesorNombre: asesorId ? asesorNombre : null,
      sinDueno: !asesorId,
      motivos,
      motivoPrincipal: (motivos[0] ?? null) as MotivoCaliente | null,
      caliente: esCaliente(senal),
      etapa: row.etapa,
      etapaCotizacion: intel.etapaCotizacion,
      etapaLabel:
        ETAPA_COTIZACION_LABEL[intel.etapaCotizacion] ?? intel.etapaCotizacion,
      esperaDesde: reloj?.esperaDesde ?? null,
      esperaMs,
      urgencia: urgenciaEspera(esperaMs),
      atorado: reloj?.atorado ?? false,
      ultimoAutor: reloj?.ultimoAutor ?? null,
      ultimoMensajeEn: reloj?.ultimoMensajeEn ?? null,
      presionadoEn: row.asignaciones[0]?.presionadoEn?.toISOString() ?? null,
      ventanaWhatsAppAbierta: ventanaAbierta,
      estadoAtencion: row.cliente.estadoAtencion,
      estadoBot: conv?.estadoBot ?? null,
    };
  }

  private async relojesHumanos(
    conversacionIds: string[],
  ): Promise<Map<string, RelojHilo>> {
    if (conversacionIds.length === 0) return new Map();
    const rows = await this.prisma!.$queryRaw<RelojRow[]>(Prisma.sql`
      WITH last_asesor AS (
        SELECT conversacion_id, MAX(creado_en) AS last_asesor_en
        FROM mensajes
        WHERE autor = 'asesor'
          AND conversacion_id IN (${Prisma.join(conversacionIds)})
        GROUP BY conversacion_id
      )
      SELECT
        m.conversacion_id,
        MIN(m.creado_en) FILTER (
          WHERE m.autor = 'prospecto'
            AND (
              la.last_asesor_en IS NULL
              OR m.creado_en > la.last_asesor_en
            )
        ) AS espera_desde,
        MAX(la.last_asesor_en) AS last_asesor_en,
        (ARRAY_AGG(m.autor ORDER BY m.creado_en DESC))[1] AS ultimo_autor,
        MAX(m.creado_en) AS ultimo_en,
        MAX(m.creado_en) FILTER (WHERE m.autor = 'prospecto') AS last_prospecto_en
      FROM mensajes m
      LEFT JOIN last_asesor la ON la.conversacion_id = m.conversacion_id
      WHERE m.conversacion_id IN (${Prisma.join(conversacionIds)})
      GROUP BY m.conversacion_id
    `);

    const ahora = Date.now();
    const mapa = new Map<string, RelojHilo>();
    for (const row of rows) {
      const esperaDesde = row.espera_desde
        ? new Date(row.espera_desde).toISOString()
        : null;
      const esperaMs =
        esperaDesde != null
          ? Math.max(0, ahora - new Date(esperaDesde).getTime())
          : null;
      mapa.set(row.conversacion_id, {
        esperaDesde,
        esperaMs,
        atorado: row.last_asesor_en != null && esperaDesde != null,
        huboRespuestaAsesor: row.last_asesor_en != null,
        ultimoAutor: asUltimoAutor(row.ultimo_autor),
        ultimoMensajeEn: row.ultimo_en
          ? new Date(row.ultimo_en).toISOString()
          : null,
        lastProspectoEn: row.last_prospecto_en
          ? new Date(row.last_prospecto_en)
          : null,
      });
    }
    return mapa;
  }

  private scopeWhere(actor: PanelUser): Prisma.ClienteWhereInput {
    if (actor.role === "asesor") {
      return { asesorAsignadoId: actor.userId };
    }
    if (!actor.sedeIds.length) return {};
    return {
      OR: [
        { sedeInteresId: { in: actor.sedeIds } },
        { sedeInteresId: null },
      ],
    };
  }

  private assertPuedeVer(actor: PanelUser): void {
    if (!puedeVerSupervision(actor.role)) {
      throw new ForbiddenException();
    }
  }

  private assertDb(): void {
    if (!this.prisma) throw new NotFoundException("SUPERVISION_NO_DISPONIBLE");
  }
}

function asUltimoAutor(value: string | null): UltimoAutorSupervision | null {
  if (value === "prospecto" || value === "bot" || value === "asesor") return value;
  return null;
}

function kpisDe(filas: SupervisionCliente[]): SupervisionKpis {
  let calientesEsperando = 0;
  let vencidos24h = 0;
  let porVencer = 0;
  let sinDueno = 0;
  for (const fila of filas) {
    if (fila.caliente && fila.esperaMs != null) calientesEsperando += 1;
    if (fila.esperaMs != null && fila.esperaMs >= ESPERA_24H_MS) vencidos24h += 1;
    if (
      fila.esperaMs != null &&
      fila.esperaMs >= ESPERA_12H_MS &&
      fila.esperaMs < ESPERA_24H_MS
    ) {
      porVencer += 1;
    }
    if (fila.sinDueno) sinDueno += 1;
  }
  return { calientesEsperando, vencidos24h, porVencer, sinDueno };
}

function ejecutivosDe(filas: SupervisionCliente[]): SupervisionEjecutivo[] {
  const grupos = agruparPorEjecutivo(filas);
  return grupos
    .filter((g) => g.asesorId != null)
    .map((g) => ({
      asesorId: g.asesorId,
      nombre: g.nombre,
      calientesEsperando: g.calientesEsperando,
      vencidos24h: g.vencidos24h,
      esperaMasAntiguaMs: g.esperaMasAntiguaMs,
    }));
}

function agruparPorEjecutivo(filas: SupervisionCliente[]): SupervisionGrupo[] {
  const mapa = new Map<string, SupervisionCliente[]>();
  for (const fila of filas) {
    const key = fila.asesorAsignadoId ?? "";
    const lista = mapa.get(key) ?? [];
    lista.push(fila);
    mapa.set(key, lista);
  }
  const grupos: SupervisionGrupo[] = [...mapa.entries()].map(([key, clientes]) => {
    clientes.sort(compareFilas);
    const calientesEsperando = clientes.filter(
      (c) => c.caliente && c.esperaMs != null,
    ).length;
    const vencidos24h = clientes.filter(
      (c) => c.esperaMs != null && c.esperaMs >= ESPERA_24H_MS,
    ).length;
    const esperaMasAntiguaMs = clientes.reduce<number | null>((max, c) => {
      if (c.esperaMs == null) return max;
      if (max == null) return c.esperaMs;
      return Math.max(max, c.esperaMs);
    }, null);
    return {
      asesorId: key || null,
      nombre: clientes[0]?.asesorNombre ?? (key ? "Ejecutivo" : SIN_ASIGNAR),
      total: clientes.length,
      calientesEsperando,
      vencidos24h,
      esperaMasAntiguaMs,
      clientes,
    };
  });
  grupos.sort((a, b) => {
    const aMs = a.esperaMasAntiguaMs ?? -1;
    const bMs = b.esperaMasAntiguaMs ?? -1;
    if (bMs !== aMs) return bMs - aMs;
    return a.nombre.localeCompare(b.nombre, "es");
  });
  return grupos;
}

function compareFilas(a: SupervisionCliente, b: SupervisionCliente): number {
  const aMs = a.esperaMs ?? -1;
  const bMs = b.esperaMs ?? -1;
  if (bMs !== aMs) return bMs - aMs;
  return (a.nombre ?? "").localeCompare(b.nombre ?? "", "es");
}
