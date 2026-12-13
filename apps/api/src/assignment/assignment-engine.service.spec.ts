import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { AssignmentEngine } from "./assignment-engine.service";

const SEDE = "sede-tequesquitengo";

function oportunidad(over: Record<string, unknown> = {}) {
  return {
    id: "opp-1",
    clienteId: "cli-1",
    asesorAsignadoId: null as string | null,
    tipoEvento: "boda",
    primerContactoHumanoEn: null,
    cliente: {
      id: "cli-1",
      sedeInteresId: SEDE,
      asesorAsignadoId: null as string | null,
    },
    conversaciones: [{ id: "conv-1", cola: "comercial", slaVenceEn: null }],
    ...over,
  };
}

describe("AssignmentEngine", () => {
  const prevDb = process.env.DATABASE_URL;

  afterEach(() => {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  it("sin base no asigna", async () => {
    delete process.env.DATABASE_URL;
    const engine = new AssignmentEngine();
    expect(await engine.asignar({ oportunidadId: "opp-1", disparador: "calificado" })).toBeNull();
  });

  it("conserva al dueño activo en un handoff", async () => {
    process.env.DATABASE_URL = "postgresql://test";
    const opp = oportunidad({
      asesorAsignadoId: "ana",
      cliente: { id: "cli-1", sedeInteresId: SEDE, asesorAsignadoId: "ana" },
    });
    const tx = {
      oportunidad: { findUnique: jest.fn(async () => opp) },
      sede: {
        findUnique: jest.fn(async () => ({
          id: SEDE,
          zonaHoraria: "America/Mexico_City",
        })),
      },
      $executeRaw: jest.fn(async () => 1),
      asignacion: {
        findFirst: jest.fn(async () => ({ usuarioDestinoId: "ana" })),
        create: jest.fn(),
      },
      usuario: {
        findUnique: jest.fn(async () => ({ id: "ana", activo: true })),
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.asignar({ oportunidadId: "opp-1", disparador: "handoff" });
    expect(res?.estado).toBe("conservado");
    expect(res?.asesorId).toBe("ana");
    expect(tx.asignacion.create).not.toHaveBeenCalled();
  });

  it("sin asesores elegibles deja el lead en la cola", async () => {
    process.env.DATABASE_URL = "postgresql://test";
    const tx = {
      oportunidad: { findUnique: jest.fn(async () => oportunidad()) },
      sede: {
        findUnique: jest.fn(async () => ({
          id: SEDE,
          zonaHoraria: "America/Mexico_City",
        })),
      },
      $executeRaw: jest.fn(async () => 1),
      asignacion: { findFirst: jest.fn(async () => null) },
      politicaAsignacion: {
        findUnique: jest.fn(async () => ({
          sedeId: SEDE,
          topeSinContactar: 8,
          topeAbiertas: 40,
          topeNuevosDia: null,
          slaMinutos: 30,
          slaReasignar: false,
          preferirEspecialidad: false,
        })),
      },
      usuarioSede: { findMany: jest.fn(async () => []) },
      colaAsignacion: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: "cola-1" })),
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.asignar({
      oportunidadId: "opp-1",
      disparador: "calificado",
      motivo: "calificado",
    });
    expect(res?.estado).toBe("en_cola");
    expect(res?.motivoCola).toBe("sin_disponibles");
    expect(tx.colaAsignacion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          motivo: "sin_disponibles",
          estado: "esperando",
        }),
      }),
    );
  });

  it("reparte al de menor carga y deja el candado del hilo", async () => {
    process.env.DATABASE_URL = "postgresql://test";
    const tx = {
      oportunidad: {
        findUnique: jest.fn(async () => oportunidad()),
        update: jest.fn(),
        groupBy: jest.fn(async () => [
          { asesorAsignadoId: "ana", _count: { _all: 2 } },
          { asesorAsignadoId: "luis", _count: { _all: 0 } },
        ]),
      },
      sede: {
        findUnique: jest.fn(async () => ({
          id: SEDE,
          zonaHoraria: "America/Mexico_City",
        })),
      },
      $executeRaw: jest.fn(async () => 1),
      asignacion: {
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(),
        create: jest.fn(),
        groupBy: jest.fn(async () => [
          { usuarioDestinoId: "ana", _count: { _all: 2 } },
          { usuarioDestinoId: "luis", _count: { _all: 0 } },
        ]),
      },
      politicaAsignacion: {
        findUnique: jest.fn(async () => ({
          sedeId: SEDE,
          topeSinContactar: 8,
          topeAbiertas: 40,
          topeNuevosDia: null,
          slaMinutos: 30,
          slaReasignar: false,
          preferirEspecialidad: false,
        })),
      },
      usuarioSede: {
        findMany: jest.fn(async () => [
          miembro("ana", 2),
          miembro("luis", 0),
        ]),
        updateMany: jest.fn(),
      },
      cliente: { update: jest.fn() },
      conversacion: { updateMany: jest.fn(), update: jest.fn() },
      colaAsignacion: { updateMany: jest.fn() },
      eventoOperativo: { create: jest.fn() },
      interaccion: { create: jest.fn() },
    };
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const avisarAsignacion = jest.fn(async () => ({
      estado: "enviada",
      detalle: null,
    }));
    const prisma = {
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
      asignacion: { updateMany },
    };
    const engine = new AssignmentEngine(
      prisma as never,
      { avisarAsignacion } as never,
    );
    const res = await engine.asignar({
      oportunidadId: "opp-1",
      disparador: "calificado",
      motivo: "calificado",
    });
    expect(res?.estado).toBe("asignado");
    expect(res?.asesorId).toBe("luis");
    expect(avisarAsignacion).toHaveBeenCalledWith(
      expect.objectContaining({
        conversacionId: "conv-1",
        asesorId: "luis",
        clienteId: "cli-1",
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          clienteId: "cli-1",
          usuarioDestinoId: "luis",
          vigente: true,
        }),
        data: expect.objectContaining({ notificacionEstado: "enviada" }),
      }),
    );
    expect(tx.conversacion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { asesorLockId: "luis" } }),
    );
    expect(tx.asignacion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          usuarioDestinoId: "luis",
          regla: "menor_carga_sede",
          vigente: true,
          notificacionEstado: "pendiente",
        }),
      }),
    );
  });
});

function miembro(id: string, sinContactar: number) {
  return {
    usuarioId: id,
    peso: 1,
    ultimoAsignadoEn: null,
    topeSinContactarOverride: null,
    topeAbiertasOverride: null,
    usuario: { especialidades: [], horarios: [] },
    sinContactar,
  };
}

describe("AssignmentEngine — asignación manual desde bandeja", () => {
  const prevDb = process.env.DATABASE_URL;
  const SEDE_A = "sede-tequesquitengo";

  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://test";
  });

  afterEach(() => {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  function leadRow(over: Record<string, unknown> = {}) {
    return {
      id: "opp-1",
      clienteId: "cli-1",
      tipoEvento: "boda",
      asesorAsignadoId: null,
      cliente: { id: "cli-1", sedeInteresId: SEDE_A, asesorAsignadoId: null },
      ...over,
    };
  }

  it("resuelve el lead por cliente y rechaza asesor de otra sede", async () => {
    const engine = new AssignmentEngine({
      oportunidad: { findFirst: jest.fn(async () => leadRow()) },
      usuario: {
        findFirst: jest.fn(async () => ({ id: "luis", nombre: "Luis" })),
      },
      usuarioSede: { findUnique: jest.fn(async () => null) },
    } as never);

    await expect(
      engine.reasignar(
        {
          userId: "coord",
          email: "c@x.mx",
          name: "Coord",
          role: "coordinador",
          sedeIds: [SEDE_A],
          orgId: "org",
          flags: { activo: true, disponible: true },
        },
        { clienteId: "cli-1", asesorId: "luis" },
      ),
    ).rejects.toMatchObject({ response: { message: "ASESOR_FUERA_DE_SEDE" } });
  });

  it("asigna por cliente sin oportunidadId y avisa en realtime", async () => {
    const emit = jest.fn();
    const tx = {
      oportunidad: {
        findUnique: jest.fn(async () => oportunidad()),
        update: jest.fn(),
      },
      sede: { findUnique: jest.fn(async () => ({ id: SEDE_A, zonaHoraria: "America/Mexico_City" })) },
      $executeRaw: jest.fn(async () => 1),
      asignacion: {
        findFirst: jest.fn(async () => null),
        updateMany: jest.fn(),
        create: jest.fn(),
      },
      usuario: {
        findUnique: jest.fn(async () => ({ id: "ana", activo: true })),
        findFirst: jest.fn(async () => ({ id: "ana" })),
      },
      politicaAsignacion: {
        findUnique: jest.fn(async () => ({ slaMinutos: 30, slaReasignar: false })),
      },
      cliente: { update: jest.fn() },
      conversacion: { updateMany: jest.fn(), update: jest.fn() },
      usuarioSede: { updateMany: jest.fn() },
      colaAsignacion: { updateMany: jest.fn() },
      eventoOperativo: { create: jest.fn() },
      interaccion: { create: jest.fn() },
    };
    const prisma = {
      oportunidad: { findFirst: jest.fn(async () => leadRow()) },
      usuario: {
        findFirst: jest.fn(async () => ({ id: "ana", nombre: "Ana" })),
      },
      usuarioSede: {
        findUnique: jest.fn(async () => ({ recibeAsignacion: true })),
      },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const engine = new AssignmentEngine(prisma as never, undefined, undefined, {
      emit,
    } as never);

    const res = await engine.reasignar(
      {
        userId: "coord",
        email: "c@x.mx",
        name: "Coord",
        role: "coordinador",
        sedeIds: [SEDE_A],
        orgId: "org",
        flags: { activo: true, disponible: true },
      },
      { clienteId: "cli-1", asesorId: "ana" },
    );

    expect(res.resultado.estado).toBe("asignado");
    expect(res.asesorNombre).toBe("Ana");
    expect(emit).toHaveBeenCalledWith({ type: "bandeja", clienteId: "cli-1" });
    // La asignación manual arranca la ventana de SLA del hilo.
    expect(tx.conversacion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ slaVenceEn: expect.any(Date) }),
      }),
    );
  });

  it("reasignar al mismo dueño no es error", async () => {
    const tx = {
      oportunidad: {
        findUnique: jest.fn(async () =>
          oportunidad({
            asesorAsignadoId: "ana",
            cliente: { id: "cli-1", sedeInteresId: SEDE_A, asesorAsignadoId: "ana" },
          }),
        ),
      },
      sede: { findUnique: jest.fn(async () => ({ id: SEDE_A, zonaHoraria: "America/Mexico_City" })) },
      $executeRaw: jest.fn(async () => 1),
      asignacion: { findFirst: jest.fn(async () => ({ usuarioDestinoId: "ana" })) },
      usuario: { findUnique: jest.fn(async () => ({ id: "ana", activo: true })) },
    };
    const prisma = {
      oportunidad: {
        findFirst: jest.fn(async () =>
          leadRow({ asesorAsignadoId: "ana" }),
        ),
      },
      usuario: { findFirst: jest.fn(async () => ({ id: "ana", nombre: "Ana" })) },
      usuarioSede: { findUnique: jest.fn(async () => ({ recibeAsignacion: true })) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.reasignar(
      {
        userId: "coord",
        email: "c@x.mx",
        name: "Coord",
        role: "coordinador",
        sedeIds: [SEDE_A],
        orgId: "org",
        flags: { activo: true, disponible: true },
      },
      { clienteId: "cli-1", asesorId: "ana" },
    );
    expect(res.resultado.estado).toBe("conservado");
  });

  it("quitar dueño libera, cancela cola y registra evento", async () => {
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      asignacion: {
        findFirst: jest.fn(async () => ({ id: "as-1", usuarioDestinoId: "ana" })),
        updateMany: jest.fn(),
      },
      conversacion: {
        findFirst: jest.fn(async () => ({ id: "conv-1", slaVenceEn: new Date() })),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      cliente: { update: jest.fn() },
      oportunidad: { update: jest.fn() },
      colaAsignacion: { updateMany: jest.fn() },
      eventoOperativo: { create: jest.fn() },
      interaccion: { create: jest.fn() },
    };
    const emit = jest.fn();
    const prisma = {
      oportunidad: {
        findFirst: jest.fn(async () => leadRow({ asesorAsignadoId: "ana" })),
      },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const engine = new AssignmentEngine(prisma as never, undefined, undefined, {
      emit,
    } as never);
    const res = await engine.soltar(
      {
        userId: "coord",
        email: "c@x.mx",
        name: "Coord",
        role: "admin",
        sedeIds: [],
        orgId: "org",
        flags: { activo: true, disponible: true },
      },
      { clienteId: "cli-1" },
    );
    expect(res.estado).toBe("liberado");
    expect(tx.cliente.update).toHaveBeenCalledWith({
      where: { id: "cli-1" },
      data: { asesorAsignadoId: null },
    });
    expect(tx.colaAsignacion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { estado: "cancelada" } }),
    );
    expect(emit).toHaveBeenCalledWith({ type: "bandeja", clienteId: "cli-1" });
  });

  it("candidatos marca recomendado, actual y descartes", async () => {
    const prisma = {
      oportunidad: {
        findFirst: jest.fn(async () => leadRow({ asesorAsignadoId: "ana" })),
        groupBy: jest.fn(async () => [
          { asesorAsignadoId: "ana", _count: { _all: 6 } },
          { asesorAsignadoId: "luis", _count: { _all: 1 } },
        ]),
        findMany: jest.fn(async () => []),
      },
      sede: {
        findUnique: jest.fn(async () => ({
          id: SEDE_A,
          zonaHoraria: "America/Mexico_City",
        })),
      },
      politicaAsignacion: {
        findUnique: jest.fn(async () => ({
          sedeId: SEDE_A,
          topeSinContactar: 8,
          topeAbiertas: 40,
          topeNuevosDia: null,
          slaMinutos: 30,
          slaReasignar: false,
          preferirEspecialidad: false,
        })),
      },
      usuarioSede: {
        findMany: jest.fn(async () => [
          miembroConNombre("ana", "Ana", 6),
          miembroConNombre("luis", "Luis", 1),
        ]),
      },
      asignacion: { groupBy: jest.fn(async () => []) },
    };
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.candidatos(
      {
        userId: "coord",
        email: "c@x.mx",
        name: "Coord",
        role: "coordinador",
        sedeIds: [SEDE_A],
        orgId: "org",
        flags: { activo: true, disponible: true },
      },
      { clienteId: "cli-1" },
    );
    expect(res.recomendadoId).toBe("luis");
    expect(res.motivoRecomendacion).toContain("Menor carga");
    expect(res.actual?.asesorId).toBe("ana");
    expect(res.candidatos[0]!.esRecomendado).toBe(true);
    expect(res.candidatos.find((c) => c.asesorId === "ana")!.esActual).toBe(true);
  });
});

function miembroConNombre(id: string, nombre: string, sinContactar: number) {
  return {
    usuarioId: id,
    peso: 1,
    ultimoAsignadoEn: null,
    topeSinContactarOverride: null,
    topeAbiertasOverride: null,
    recibeAsignacion: true,
    usuario: {
      id,
      nombre,
      rol: "asesor",
      activo: true,
      disponible: true,
      especialidades: [] as Array<{ tipoEvento: string }>,
      horarios: [] as Array<{ diaSemana: number; inicioMinutos: number; finMinutos: number }>,
    },
    sinContactar,
  };
}

describe("AssignmentEngine — recomendación y disponibilidad", () => {
  const prevDb = process.env.DATABASE_URL;
  const SEDE_A = "sede-tequesquitengo";

  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://test";
  });

  afterEach(() => {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  function prismaBase(miembros: unknown[]) {
    return {
      oportunidad: {
        findFirst: jest.fn(async () => ({
          id: "opp-1",
          clienteId: "cli-1",
          tipoEvento: "boda",
          asesorAsignadoId: null,
          cliente: { id: "cli-1", sedeInteresId: SEDE_A, asesorAsignadoId: null },
        })),
        groupBy: jest.fn(async () => []),
        findMany: jest.fn(async () => []),
      },
      sede: {
        findUnique: jest.fn(async () => ({
          id: SEDE_A,
          zonaHoraria: "America/Mexico_City",
        })),
      },
      politicaAsignacion: {
        findUnique: jest.fn(async () => ({
          sedeId: SEDE_A,
          topeSinContactar: 8,
          topeAbiertas: 40,
          topeNuevosDia: null,
          slaMinutos: 30,
          slaReasignar: false,
          preferirEspecialidad: false,
        })),
      },
      usuarioSede: { findMany: jest.fn(async () => miembros) },
      asignacion: { groupBy: jest.fn(async () => []) },
    };
  }

  const actor = {
    userId: "coord",
    email: "c@x.mx",
    name: "Coord",
    role: "coordinador" as const,
    sedeIds: [SEDE_A],
    orgId: "org",
    flags: { activo: true, disponible: true },
  };

  it("no recomienda a un asesor no disponible, pero lo deja elegible", async () => {
    const prisma = prismaBase([
      { ...miembroConNombre("pao", "Paola", 0), usuario: { ...miembroConNombre("pao", "Paola", 0).usuario, disponible: false } },
      miembroConNombre("ana", "Ana", 3),
    ]);
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.candidatos(actor, { clienteId: "cli-1" });
    expect(res.recomendadoId).toBe("ana");
    const pao = res.candidatos.find((c) => c.asesorId === "pao")!;
    expect(pao.esRecomendado).toBe(false);
    expect(pao.disponible).toBe(false);
    // Sigue siendo elegible: el coordinador puede asignarle a mano.
    expect(pao.elegible).toBe(true);
  });

  it("sin nadie disponible explica por qué no hay recomendación", async () => {
    const prisma = prismaBase([
      { ...miembroConNombre("pao", "Paola", 0), usuario: { ...miembroConNombre("pao", "Paola", 0).usuario, disponible: false } },
    ]);
    const engine = new AssignmentEngine(prisma as never);
    const res = await engine.candidatos(actor, { clienteId: "cli-1" });
    expect(res.recomendadoId).toBeNull();
    expect(res.motivoRecomendacion).toContain("Ningún asesor disponible");
  });
});

describe("AssignmentEngine — presionar asesor", () => {
  const prevDb = process.env.DATABASE_URL;
  const SEDE_A = "sede-tequesquitengo";

  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://test";
  });

  afterEach(() => {
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  const coordinador = {
    userId: "coord",
    email: "c@x.mx",
    name: "Coord",
    role: "coordinador" as const,
    sedeIds: [SEDE_A],
    orgId: "org",
    flags: { activo: true, disponible: true },
  };

  function prismaAviso() {
    const tx = {
      asignacion: {
        findFirst: jest.fn(async () => ({
          id: "as-1",
          usuarioDestinoId: "ana",
        })),
        update: jest.fn(),
        create: jest.fn(),
      },
    };
    return {
      tx,
      prisma: {
        oportunidad: {
          findUnique: jest.fn(async () => ({
            id: "opp-1",
            clienteId: "cli-1",
            asesorAsignadoId: "ana",
            cliente: { id: "cli-1", sedeInteresId: SEDE_A, asesorAsignadoId: "ana" },
            conversaciones: [{ id: "conv-1" }],
          })),
        },
        asignacion: { updateMany: jest.fn(async () => ({ count: 1 })) },
        interaccion: { create: jest.fn(async () => ({ id: "int-1" })) },
        $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
      },
    };
  }

  it("un asesor no puede presionar", async () => {
    const { prisma } = prismaAviso();
    const engine = new AssignmentEngine(prisma as never, {
      avisarAsignacion: jest.fn(),
    } as never);
    await expect(
      engine.reenviarAviso(
        { ...coordinador, role: "asesor", userId: "ana" },
        "opp-1",
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("el coordinador reenvía el aviso, registra la presión y emite realtime", async () => {
    const { prisma } = prismaAviso();
    const avisarAsignacion = jest.fn(async () => ({
      estado: "enviada" as const,
      detalle: null,
    }));
    const emit = jest.fn();
    const engine = new AssignmentEngine(
      prisma as never,
      { avisarAsignacion } as never,
      undefined,
      { emit } as never,
    );
    const res = await engine.reenviarAviso(coordinador, "opp-1");
    expect(res.estado).toBe("enviada");
    expect(avisarAsignacion).toHaveBeenCalledWith(
      expect.objectContaining({ forzar: true, asesorId: "ana" }),
    );
    expect(prisma.asignacion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ presionadoEn: expect.any(Date) }),
      }),
    );
    expect(prisma.interaccion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actor: "coordinador",
          payload: expect.objectContaining({ presion: true }),
        }),
      }),
    );
    expect(emit).toHaveBeenCalledWith({ type: "bandeja", clienteId: "cli-1" });
  });

  it("fuera de sede del coordinador no revela el expediente", async () => {
    const { prisma } = prismaAviso();
    prisma.oportunidad.findUnique = jest.fn(async () => ({
      id: "opp-1",
      clienteId: "cli-1",
      asesorAsignadoId: "ana",
      cliente: { id: "cli-1", sedeInteresId: "otra-sede", asesorAsignadoId: "ana" },
      conversaciones: [{ id: "conv-1" }],
    }));
    const engine = new AssignmentEngine(prisma as never, {
      avisarAsignacion: jest.fn(),
    } as never);
    await expect(engine.reenviarAviso(coordinador, "opp-1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
