import type { PanelUser } from "../../auth/auth.types";
import { SeguimientoService, mesDe, rangoMeses } from "./seguimiento.service";

const coordinador: PanelUser = {
  userId: "coord-1",
  email: "coord@trescielos.local",
  name: "Coordinación",
  role: "coordinador",
  sedeIds: ["sede-1"],
  orgId: "org-1",
  flags: { activo: true, disponible: true },
};

const asesor: PanelUser = {
  ...coordinador,
  userId: "asesor-1",
  role: "asesor",
  email: "ana@trescielos.local",
  name: "Ana",
};

const ahora = new Date("2026-11-30T18:00:00.000Z");

function convRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "conv-1",
    canal: "whatsapp",
    guionVersion: "v4",
    pasoGuion: "faq_libre",
    camposCapturados: {
      fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
      nombre: "Ana",
      ctaGuion: "visita",
      rangoInversion: "r500_mas",
    },
    ultimaRuta: null,
    motivoHandoff: null,
    ...overrides,
  };
}

function oportunidadRow(overrides: Record<string, unknown> = {}) {
  const fecha = new Date("2027-05-15T12:00:00.000Z");
  return {
    id: "opp-1",
    clienteId: "cli-1",
    tipoEvento: "boda",
    fechaTentativa: fecha,
    fechaFlexible: false,
    aforo: 150,
    presupuestoNota: null,
    paqueteTentativoId: null,
    aMedida: false,
    calificacion: "calificado",
    listoParaCotizar: true,
    etapa: "calificado",
    motivoPerdido: null,
    intencionVisita: true,
    visitaEstado: "solicitada",
    visitaAgendadaEn: null,
    visitaNotas: null,
    propuestaEnviadaEn: null,
    etapaCotizacion: "listo_para_cotizar",
    canalOrigen: "whatsapp",
    sede: "Tres Cielos",
    briefJson: null,
    asesorAsignadoId: "asesor-1",
    primerContactoHumanoEn: null,
    creadoEn: ahora,
    actualizadoEn: ahora,
    cliente: {
      id: "cli-1",
      nombre: "Ana",
      telefono: "+5215512345678",
      canalOrigen: "whatsapp",
      asesorAsignadoId: "asesor-1",
      estadoAtencion: "escalado",
      ultimoContactoEn: ahora,
    },
    conversaciones: [convRow()],
    ...overrides,
  };
}

describe("SeguimientoService", () => {
  const prisma = {
    oportunidad: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  let service: SeguimientoService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(ahora);
    prisma.$queryRaw.mockResolvedValue([]);
    service = new SeguimientoService(prisma as never);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("agrupa por mes de evento y cuenta cuántos tienen el bot completo", async () => {
    const otra = oportunidadRow({
      id: "opp-2",
      clienteId: "cli-2",
      fechaTentativa: new Date("2027-05-02T12:00:00.000Z"),
      cliente: {
        ...oportunidadRow().cliente,
        id: "cli-2",
        nombre: "Beto",
      },
      conversaciones: [
        convRow({
          id: "conv-2",
          pasoGuion: "nombre",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-02", flexible: false },
            rangoInversion: "r250_349",
          },
        }),
      ],
    });
    const junio = oportunidadRow({
      id: "opp-3",
      clienteId: "cli-3",
      fechaTentativa: new Date("2027-06-20T12:00:00.000Z"),
      cliente: { ...oportunidadRow().cliente, id: "cli-3", nombre: "Caro" },
      conversaciones: [convRow({ id: "conv-3" })],
    });
    prisma.oportunidad.findMany.mockResolvedValue([otra, junio, oportunidadRow()]);
    prisma.$queryRaw.mockResolvedValue(
      [otra, junio, oportunidadRow()].map((r) => ({
        conversacion_id: r.conversaciones[0]!.id,
        creado_en: new Date("2026-11-29T12:00:00.000Z"),
      })),
    );

    const res = await service.listar(coordinador);

    expect(res.data.meses.map((m) => m.mes)).toEqual(["2027-05", "2027-06"]);
    const mayo = res.data.meses[0]!;
    expect(mayo.total).toBe(2);
    expect(mayo.listosBot).toBe(1);
    expect(res.meta.total).toBe(3);
    expect(res.meta.totalListosBot).toBe(2);
  });

  it("ordena primero por presupuesto y luego por proximidad del evento", async () => {
    const alto = oportunidadRow({
      id: "opp-alto",
      clienteId: "cli-alto",
      fechaTentativa: new Date("2027-05-28T12:00:00.000Z"),
      conversaciones: [convRow({ id: "conv-alto" })],
    });
    const bajo = oportunidadRow({
      id: "opp-bajo",
      clienteId: "cli-bajo",
      fechaTentativa: new Date("2027-05-02T12:00:00.000Z"),
      conversaciones: [
        convRow({
          id: "conv-bajo",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-02", flexible: false },
            nombre: "Bajo",
            ctaGuion: "visita",
            rangoInversion: "r250_349",
          },
        }),
      ],
    });
    const medioA = oportunidadRow({
      id: "opp-medio-a",
      clienteId: "cli-medio-a",
      fechaTentativa: new Date("2027-05-20T12:00:00.000Z"),
      conversaciones: [
        convRow({
          id: "conv-medio-a",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-20", flexible: false },
            nombre: "Medio A",
            ctaGuion: "visita",
            rangoInversion: "r350_499",
          },
        }),
      ],
    });
    const medioB = oportunidadRow({
      id: "opp-medio-b",
      clienteId: "cli-medio-b",
      fechaTentativa: new Date("2027-05-10T12:00:00.000Z"),
      conversaciones: [
        convRow({
          id: "conv-medio-b",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-10", flexible: false },
            nombre: "Medio B",
            ctaGuion: "visita",
            rangoInversion: "r350_499",
          },
        }),
      ],
    });
    prisma.oportunidad.findMany.mockResolvedValue([
      bajo,
      medioA,
      alto,
      medioB,
    ]);
    prisma.$queryRaw.mockResolvedValue([
      { conversacion_id: "conv-bajo", creado_en: ahora },
      { conversacion_id: "conv-medio-a", creado_en: ahora },
      { conversacion_id: "conv-alto", creado_en: ahora },
      { conversacion_id: "conv-medio-b", creado_en: ahora },
    ]);

    const res = await service.listar(coordinador);
    expect(res.data.meses[0]!.clientes.map((c) => c.clienteId)).toEqual([
      "cli-alto",
      "cli-medio-b",
      "cli-medio-a",
      "cli-bajo",
    ]);
  });

  it("un asesor solo ve sus clientes aunque pida otro asesorId", async () => {
    prisma.oportunidad.findMany.mockResolvedValue([]);
    await service.listar(asesor, { asesorId: "otro-asesor" });

    const where = prisma.oportunidad.findMany.mock.calls[0]![0].where;
    expect(where.AND[2].cliente).toEqual({ asesorAsignadoId: "asesor-1" });
  });

  it("coordinador puede filtrar por asesor", async () => {
    prisma.oportunidad.findMany.mockResolvedValue([]);
    await service.listar(coordinador, { asesorId: "asesor-9" });

    const where = prisma.oportunidad.findMany.mock.calls[0]![0].where;
    const cliente = where.AND[2].cliente;
    // El filtro por asesor convive con el scope de sede del coordinador.
    expect(cliente.AND).toEqual(
      expect.arrayContaining([{ asesorAsignadoId: "asesor-9" }]),
    );
  });

  it("por defecto solo devuelve a quien ya respondió", async () => {
    const conRespuesta = oportunidadRow();
    const sinRespuesta = oportunidadRow({
      id: "opp-mudo",
      clienteId: "cli-mudo",
      conversaciones: [convRow({ id: "conv-mudo" })],
    });
    prisma.oportunidad.findMany.mockResolvedValue([conRespuesta, sinRespuesta]);
    prisma.$queryRaw.mockResolvedValue([
      { conversacion_id: "conv-1", creado_en: ahora },
    ]);

    const res = await service.listar(coordinador);
    expect(res.meta.total).toBe(1);
    expect(res.data.meses[0]!.clientes[0]!.clienteId).toBe("cli-1");
    expect(res.meta.totalConRespuesta).toBe(1);
  });

  it("soloConRespuesta=false incluye hilos sin mensaje entrante", async () => {
    const sinRespuesta = oportunidadRow({
      id: "opp-mudo",
      clienteId: "cli-mudo",
      conversaciones: [convRow({ id: "conv-mudo" })],
    });
    prisma.oportunidad.findMany.mockResolvedValue([sinRespuesta]);
    prisma.$queryRaw.mockResolvedValue([]);

    const res = await service.listar(coordinador, { soloConRespuesta: false });
    expect(res.meta.total).toBe(1);
    expect(res.data.meses[0]!.clientes[0]!.ultimaRespuestaEn).toBeNull();
    expect(res.meta.totalConRespuesta).toBe(0);
  });

  it("filtra por banda de presupuesto y por bot completo", async () => {
    const alto = oportunidadRow({
      id: "opp-alto",
      clienteId: "cli-alto",
      conversaciones: [convRow({ id: "conv-alto" })],
    });
    const bajo = oportunidadRow({
      id: "opp-bajo",
      clienteId: "cli-bajo",
      conversaciones: [
        convRow({
          id: "conv-bajo",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
            nombre: "Bajo",
            ctaGuion: "visita",
            rangoInversion: "r250_349",
          },
        }),
      ],
    });
    const incompleto = oportunidadRow({
      id: "opp-inc",
      clienteId: "cli-inc",
      fechaTentativa: new Date("2027-05-20T12:00:00.000Z"),
      conversaciones: [
        convRow({
          id: "conv-inc",
          pasoGuion: "nombre",
          camposCapturados: {
            fechaTentativa: { tipo: "dia", fecha: "2027-05-20", flexible: false },
            rangoInversion: "r250_349",
          },
        }),
      ],
    });
    prisma.oportunidad.findMany.mockResolvedValue([alto, bajo, incompleto]);
    prisma.$queryRaw.mockResolvedValue([
      { conversacion_id: "conv-alto", creado_en: ahora },
      { conversacion_id: "conv-bajo", creado_en: ahora },
      { conversacion_id: "conv-inc", creado_en: ahora },
    ]);

    const porBanda = await service.listar(coordinador, {
      presupuesto: "r250_349",
    });
    // Misma banda: manda el evento más próximo (15 antes que 20 de mayo).
    expect(porBanda.data.meses[0]!.clientes.map((c) => c.clienteId)).toEqual([
      "cli-bajo",
      "cli-inc",
    ]);

    const soloListos = await service.listar(coordinador, { soloListosBot: true });
    expect(soloListos.data.meses[0]!.clientes.map((c) => c.clienteId)).toEqual([
      "cli-alto",
      "cli-bajo",
    ]);
  });

  it("marca la ventana de WhatsApp cerrada cuando la última respuesta es vieja", async () => {
    prisma.oportunidad.findMany.mockResolvedValue([oportunidadRow()]);
    prisma.$queryRaw.mockResolvedValue([
      {
        conversacion_id: "conv-1",
        creado_en: new Date("2026-11-20T12:00:00.000Z"),
      },
    ]);

    const res = await service.listar(coordinador);
    expect(res.data.meses[0]!.clientes[0]!.ventanaWhatsAppAbierta).toBe(false);
  });

  it("respeta el tope de filas y lo reporta", async () => {
    const rows = Array.from({ length: 2001 }, (_, i) =>
      oportunidadRow({
        id: `opp-${i}`,
        clienteId: `cli-${i}`,
        conversaciones: [convRow({ id: `conv-${i}` })],
      }),
    );
    prisma.oportunidad.findMany.mockResolvedValue(rows);
    prisma.$queryRaw.mockResolvedValue([]);

    const res = await service.listar(coordinador, { soloConRespuesta: false });
    expect(res.meta.truncado).toBe(true);
    expect(res.meta.total).toBe(2000);
  });
});

describe("rangoMeses", () => {
  it("mesHasta es inclusivo", () => {
    const { desde, hasta } = rangoMeses("2027-05", "2027-06", ahora);
    expect(desde.toISOString()).toBe("2027-05-01T00:00:00.000Z");
    expect(hasta.toISOString()).toBe("2027-07-01T00:00:00.000Z");
  });

  it("sin parámetros arranca en el mes actual", () => {
    const { desde } = rangoMeses(undefined, undefined, ahora);
    expect(mesDe(desde)).toBe("2026-11");
  });

  it("un rango invertido se corrige a un solo mes", () => {
    const { desde, hasta } = rangoMeses("2027-06", "2027-05", ahora);
    expect(desde.toISOString()).toBe("2027-06-01T00:00:00.000Z");
    expect(hasta.toISOString()).toBe("2027-07-01T00:00:00.000Z");
  });
});
