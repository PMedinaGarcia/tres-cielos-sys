import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { Prisma, type EtapaPipeline } from "@prisma/client";
import type { BandaPresupuesto, SeguimientoGrupoMes } from "@tres-cielos/shared";
import { BANDA_PRESUPUESTO_META } from "@tres-cielos/shared";
import { PrismaService } from "../../prisma/prisma.service";
import type { PanelUser } from "../../auth/auth.types";
import {
  camposCapturadosDe,
  inteligenciaInputDe,
} from "../inteligencia/inteligencia-input";
import { derivarInteligencia } from "../inteligencia/playbook-evento";
import { derivarProgresoBot } from "./pasos-bot";
import { presupuestoSeguimiento } from "./presupuesto";

const VENTANA_WHATSAPP_MS = 24 * 60 * 60 * 1000;
const MAX_FILAS = 2000;
const ETAPAS_CERRADAS: EtapaPipeline[] = ["ganado", "perdido"];

export type SeguimientoQuery = {
  mesDesde?: string;
  mesHasta?: string;
  presupuesto?: BandaPresupuesto;
  soloListosBot?: boolean;
  soloConRespuesta?: boolean;
  asesorId?: string;
};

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
      };
    };
    conversaciones: { orderBy: { actualizadoEn: "desc" }; take: 1 };
  };
}>;

type UltimaRespuestaRow = {
  conversacion_id: string;
  creado_en: Date;
};

export type SeguimientoResultado = {
  data: { meses: SeguimientoGrupoMes[] };
  meta: {
    total: number;
    totalListosBot: number;
    totalConRespuesta: number;
    generadoEn: string;
    truncado: boolean;
  };
};

/**
 * Lista de follow-up agrupada por mes de evento.
 *
 * El acotado caro (mes, scope de rol, etapas abiertas) ocurre en SQL; la banda
 * de presupuesto, el progreso del bot y la última respuesta se derivan en
 * memoria sobre ese conjunto ya reducido.
 */
@Injectable()
export class SeguimientoService {
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  async listar(
    actor: PanelUser,
    query: SeguimientoQuery = {},
  ): Promise<SeguimientoResultado> {
    this.assertDb();
    const { desde, hasta } = rangoMeses(query.mesDesde, query.mesHasta);

    const rows = (await this.prisma!.oportunidad.findMany({
      where: {
        AND: [
          { etapa: { notIn: ETAPAS_CERRADAS } },
          { fechaTentativa: { not: null, gte: desde, lt: hasta } },
          { cliente: this.scopeWhere(actor, query.asesorId) },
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
          },
        },
        conversaciones: {
          orderBy: { actualizadoEn: "desc" as const },
          take: 1,
        },
      },
      orderBy: { fechaTentativa: "asc" },
      take: MAX_FILAS + 1,
    })) as OportunidadRow[];

    const truncado = rows.length > MAX_FILAS;
    const acotadas = truncado ? rows.slice(0, MAX_FILAS) : rows;

    const ultimas = await this.ultimasRespuestas(
      acotadas
        .map((row) => row.conversaciones[0]?.id)
        .filter((id): id is string => Boolean(id)),
    );

    const ahora = Date.now();
    const soloConRespuesta = query.soloConRespuesta ?? true;

    const clientes = acotadas
      .map((row) => {
        const conv = row.conversaciones[0];
        const campos = camposCapturadosDe(conv?.camposCapturados);
        const progresoBot = derivarProgresoBot({
          pasoGuion: conv?.pasoGuion ?? "saludo",
          camposCapturados: campos,
          guionVersion: conv?.guionVersion ?? null,
        });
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
        const ultima = conv ? (ultimas.get(conv.id) ?? null) : null;
        const ventanaAbierta =
          conv?.canal !== "whatsapp" ||
          (ultima != null && ahora - ultima.getTime() <= VENTANA_WHATSAPP_MS);

        return {
          clienteId: row.clienteId,
          oportunidadId: row.id,
          conversacionId: conv?.id ?? null,
          nombre: row.cliente.nombre,
          telefono: row.cliente.telefono,
          canalOrigen: row.cliente.canalOrigen,
          asesorAsignadoId: row.cliente.asesorAsignadoId,
          fechaEvento: row.fechaTentativa?.toISOString() ?? null,
          presupuesto: presupuestoSeguimiento(campos),
          progresoBot,
          ultimaRespuestaEn: ultima?.toISOString() ?? null,
          ventanaWhatsAppAbierta: ventanaAbierta,
          estadoAtencion: row.cliente.estadoAtencion,
          etapaCotizacion: intel.etapaCotizacion,
          estancado: intel.estancado,
          siguienteAccion: intel.siguienteAccion,
          mes: mesDe(row.fechaTentativa!),
        };
      })
      .filter((c) => (soloConRespuesta ? c.ultimaRespuestaEn != null : true))
      .filter((c) => (query.presupuesto ? c.presupuesto.banda === query.presupuesto : true))
      .filter((c) => (query.soloListosBot ? c.progresoBot.completa : true));

    const meses = agruparPorMes(clientes);
    const totalConRespuesta = clientes.filter(
      (c) => c.ultimaRespuestaEn != null,
    ).length;

    return {
      data: { meses },
      meta: {
        total: clientes.length,
        totalListosBot: clientes.filter((c) => c.progresoBot.completa).length,
        totalConRespuesta,
        generadoEn: new Date().toISOString(),
        truncado,
      },
    };
  }

  /**
   * `DISTINCT ON` deja una fila por hilo: la respuesta entrante más reciente.
   * Solo se consultan los hilos del conjunto ya acotado.
   */
  private async ultimasRespuestas(
    conversacionIds: string[],
  ): Promise<Map<string, Date>> {
    if (conversacionIds.length === 0) return new Map();
    const rows = await this.prisma!.$queryRaw<UltimaRespuestaRow[]>(Prisma.sql`
      SELECT DISTINCT ON (m.conversacion_id)
        m.conversacion_id,
        m.creado_en
      FROM mensajes m
      WHERE m.direccion = 'entrante'
        AND m.conversacion_id IN (${Prisma.join(conversacionIds)})
      ORDER BY m.conversacion_id, m.creado_en DESC
    `);
    return new Map(rows.map((r) => [r.conversacion_id, new Date(r.creado_en)]));
  }

  private scopeWhere(
    actor: PanelUser,
    asesorId?: string,
  ): Prisma.ClienteWhereInput {
    if (actor.role === "asesor") {
      return { asesorAsignadoId: actor.userId };
    }
    const and: Prisma.ClienteWhereInput[] = [];
    if (asesorId) and.push({ asesorAsignadoId: asesorId });
    if (actor.sedeIds.length) {
      and.push({
        OR: [
          { sedeInteresId: { in: actor.sedeIds } },
          { sedeInteresId: null },
        ],
      });
    }
    return and.length ? { AND: and } : {};
  }

  private assertDb(): void {
    if (!this.prisma) throw new NotFoundException("SEGUIMIENTO_NO_DISPONIBLE");
  }
}

/**
 * `YYYY-MM` → primer día del mes en UTC. Sin parámetros se devuelve una
 * ventana amplia (mes anterior en adelante) para no listar eventos pasados.
 */
export function rangoMeses(
  mesDesde?: string,
  mesHasta?: string,
  now = new Date(),
): { desde: Date; hasta: Date } {
  const desde = parseMes(mesDesde) ?? inicioDeMes(now);
  // `mesHasta` es inclusivo: el límite es el primer día del mes siguiente.
  const hasta =
    (mesHasta ? mesSiguiente(mesHasta) : null) ??
    new Date(Date.UTC(now.getUTCFullYear() + 2, 0, 1));
  if (hasta <= desde) {
    return { desde, hasta: mesSiguiente(mesDe(desde)) };
  }
  return { desde, hasta };
}

/** Primer día del mes siguiente a `mes`, para usarlo como límite exclusivo. */
export function mesSiguiente(mes: string): Date {
  const parsed = parseMes(mes);
  if (!parsed) return inicioDeMes(new Date());
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 1));
}

export function parseMes(value?: string | null): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return null;
  return new Date(Date.UTC(anio, mes - 1, 1));
}

function inicioDeMes(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export function mesDe(fecha: Date): string {
  const anio = fecha.getUTCFullYear();
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${anio}-${mes}`;
}

function etiquetaMes(mes: string): string {
  const parsed = parseMes(mes);
  if (!parsed) return mes;
  const texto = parsed.toLocaleDateString("es-MX", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

type ClienteConMes = SeguimientoGrupoMes["clientes"][number] & { mes: string };

function agruparPorMes(
  clientes: ClienteConMes[],
): SeguimientoGrupoMes[] {
  const porMes = new Map<string, ClienteConMes[]>();
  for (const c of clientes) {
    const lista = porMes.get(c.mes) ?? [];
    lista.push(c);
    porMes.set(c.mes, lista);
  }

  return [...porMes.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mes, lista]) => {
      // Presupuesto más alto primero; a igual banda, el evento más próximo.
      lista.sort((a, b) => {
        if (b.presupuesto.orden !== a.presupuesto.orden) {
          return b.presupuesto.orden - a.presupuesto.orden;
        }
        return (a.fechaEvento ?? "").localeCompare(b.fechaEvento ?? "");
      });
      const conteo = new Map<BandaPresupuesto, number>();
      for (const c of lista) {
        conteo.set(c.presupuesto.banda, (conteo.get(c.presupuesto.banda) ?? 0) + 1);
      }
      const porBanda = [...conteo.entries()]
        .map(([banda, total]) => ({ banda, total }))
        .sort(
          (a, b) =>
            BANDA_PRESUPUESTO_META[b.banda].orden -
            BANDA_PRESUPUESTO_META[a.banda].orden,
        );
      return {
        mes,
        etiqueta: etiquetaMes(mes),
        total: lista.length,
        listosBot: lista.filter((c) => c.progresoBot.completa).length,
        porBanda,
        clientes: lista.map(({ mes: _mes, ...resto }) => resto),
      };
    });
}
