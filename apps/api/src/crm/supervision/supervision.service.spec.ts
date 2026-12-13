import { ForbiddenException } from "@nestjs/common";
import type { PanelUser } from "../../auth/auth.types";
import { SupervisionService } from "./supervision.service";

const ahora = new Date("2026-12-13T18:00:00.000Z");

const coordinador: PanelUser = {
  userId: "coord-1",
  email: "coord@trescielos.local",
  name: "Coordinación",
  role: "coordinador",
  sedeIds: ["sede-1"],
  orgId: "org-1",
  flags: { activo: true, disponible: true },
};

const admin: PanelUser = {
  ...coordinador,
  userId: "admin-1",
  role: "admin",
  email: "admin@trescielos.local",
  name: "Admin",
  sedeIds: [],
};

const asesor: PanelUser = {
  ...coordinador,
  userId: "asesor-1",
  role: "asesor",
  email: "ana@trescielos.local",
  name: "Ana",
};

function convRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "conv-1",
    canal: "whatsapp",
    estadoBot: "escalado",
    pasoGuion: "faq_libre",
    camposCapturados: {
      ctaGuion: "visita",
      intencionNivel: "alta",
      rutaComercial: "handoff",
    },
    rutaComercial: "handoff",
    motivoHandoff: "solicitud_usuario",
    ultimaRuta: null,
    guionVersion: "v4",
    ...overrides,
  };
}

function oportunidadRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "opp-1",
    clienteId: "cli-1",
    tipoEvento: "boda",
    fechaTentativa: new Date("2027-05-15T12:00:00.000Z"),
    aforo: 150,
    calificacion: "calificado",
    listoParaCotizar: true,
    etapa: "calificado",
    intencionVisita: true,
    visitaEstado: "solicitada",
    visitaAgendadaEn: null,
    visitaNotas: null,
    propuestaEnviadaEn: null,
    etapaCotizacion: "listo_para_cotizar",
    paqueteTentativoId: null,
    sede: "Tres Cielos",
    asesorAsignadoId: "asesor-1",
    creadoEn: ahora,
    actualizadoEn: ahora,
    cliente: {
      id: "cli-1",
      nombre: "María López",
      telefono: "+5215512345678",
      canalOrigen: "whatsapp",
      asesorAsignadoId: "asesor-1",
      estadoAtencion: "escalado",
      ultimoContactoEn: ahora,
      asesorAsignado: { id: "asesor-1", nombre: "Ana Pérez" },
    },
    conversaciones: [convRow()],
    asignaciones: [{ presionadoEn: new Date("2026-12-13T16:00:00.000Z") }],
    ...overrides,
  };
}

describe("SupervisionService", () => {
  const prisma = {
    oportunidad: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  let service: SupervisionService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(ahora);
    prisma.$queryRaw.mockResolvedValue([]);
    service = new SupervisionService(prisma as never);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("403 si un asesor pide la lista", async () => {
    await expect(service.listar(asesor)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.oportunidad.findMany).not.toHaveBeenCalled();
  });

  it("acota al coordinador por sede y deja al admin sin filtro de sede", async () => {
    prisma.oportunidad.findMany.mockResolvedValue([]);
    await service.listar(coordinador);
    const whereCoord = prisma.oportunidad.findMany.mock.calls[0]![0].where;
    expect(whereCoord.AND[1].cliente.AND[0]).toEqual({
      OR: [
        { sedeInteresId: { in: ["sede-1"] } },
        { sedeInteresId: null },
      ],
    });

    await service.listar(admin);
    const whereAdmin = prisma.oportunidad.findMany.mock.calls[1]![0].where;
    expect(whereAdmin.AND[1].cliente.AND[0]).toEqual({});
  });

  it("arma KPIs, tira de ejecutivos y grupos con el reloj humano", async () => {
    const sinDueno = oportunidadRow({
      id: "opp-2",
      clienteId: "cli-2",
      asesorAsignadoId: null,
      cliente: {
        ...oportunidadRow().cliente,
        id: "cli-2",
        nombre: "Beto",
        asesorAsignadoId: null,
        asesorAsignado: null,
      },
      conversaciones: [convRow({ id: "conv-2" })],
      asignaciones: [],
    });
    prisma.oportunidad.findMany.mockResolvedValue([
      oportunidadRow(),
      sinDueno,
    ]);
    prisma.$queryRaw.mockResolvedValue([
      {
        conversacion_id: "conv-1",
        espera_desde: new Date("2026-12-12T12:00:00.000Z"),
        last_asesor_en: new Date("2026-12-11T12:00:00.000Z"),
        ultimo_autor: "prospecto",
        ultimo_en: new Date("2026-12-12T12:00:00.000Z"),
        last_prospecto_en: new Date("2026-12-12T12:00:00.000Z"),
      },
      {
        conversacion_id: "conv-2",
        espera_desde: new Date("2026-12-13T16:00:00.000Z"),
        last_asesor_en: null,
        ultimo_autor: "bot",
        ultimo_en: new Date("2026-12-13T16:30:00.000Z"),
        last_prospecto_en: new Date("2026-12-13T16:00:00.000Z"),
      },
    ]);

    const res = await service.listar(coordinador, { segmento: "calientes" });
    expect(res.data.kpis.calientesEsperando).toBe(2);
    expect(res.data.kpis.vencidos24h).toBe(1);
    expect(res.data.kpis.sinDueno).toBe(1);
    expect(res.data.ejecutivos).toHaveLength(1);
    expect(res.data.ejecutivos[0]!.nombre).toBe("Ana Pérez");
    expect(res.data.ejecutivos[0]!.vencidos24h).toBe(1);
    expect(res.data.grupos[0]!.clientes[0]!.atorado).toBe(true);
    expect(res.data.grupos[0]!.clientes[0]!.urgencia).toBe("vencida");
    expect(res.data.grupos[0]!.clientes[0]!.presionadoEn).toBe(
      "2026-12-13T16:00:00.000Z",
    );
    expect(res.data.grupos.some((g) => g.asesorId == null)).toBe(true);
  });

  it("filtra el listado sin cambiar los KPIs de alcance", async () => {
    prisma.oportunidad.findMany.mockResolvedValue([oportunidadRow()]);
    prisma.$queryRaw.mockResolvedValue([
      {
        conversacion_id: "conv-1",
        espera_desde: new Date("2026-12-13T16:00:00.000Z"),
        last_asesor_en: null,
        ultimo_autor: "prospecto",
        ultimo_en: ahora,
        last_prospecto_en: new Date("2026-12-13T16:00:00.000Z"),
      },
    ]);
    const res = await service.listar(coordinador, { asesorId: "otra" });
    expect(res.data.kpis.calientesEsperando).toBe(1);
    expect(res.meta.totalAbiertos).toBe(1);
    expect(res.meta.totalFiltrado).toBe(0);
    expect(res.data.grupos).toEqual([]);
  });
});
