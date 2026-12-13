import {
  coincideFiltrosSupervision,
  coincideSegmento,
  esCaliente,
  esperaHumana,
  motivosCaliente,
  puedeActuarSupervision,
  puedeVerSupervision,
  rangoEsperaHumana,
  urgenciaEspera,
  type MotivoCaliente,
  type SenalCalienteInput,
} from "@tres-cielos/shared";

const AHORA = new Date("2026-12-13T18:00:00.000Z").getTime();

function t(iso: string) {
  return { creadoEn: iso };
}

describe("clasificación caliente", () => {
  it("marca visita por CTA, estado o intención", () => {
    expect(motivosCaliente({ ctaGuion: "visita" })).toEqual(["visita"]);
    expect(motivosCaliente({ visitaEstado: "solicitada" })).toEqual(["visita"]);
    expect(motivosCaliente({ intencionVisita: true })).toEqual(["visita"]);
  });

  it("marca ejecutivo por CTA o handoff pedido por el usuario", () => {
    expect(motivosCaliente({ ctaGuion: "ejecutivo" })).toEqual(["ejecutivo"]);
    expect(
      motivosCaliente({
        rutaComercial: "handoff",
        motivoHandoff: "solicitud_usuario",
      }),
    ).toEqual(["ejecutivo"]);
    expect(
      motivosCaliente({
        rutaComercial: "handoff",
        motivoHandoff: "queja",
      }),
    ).toEqual([]);
  });

  it("marca escalado, listo para cotizar, intención alta y atención general", () => {
    expect(motivosCaliente({ estadoBot: "escalado" })).toEqual(["escalado"]);
    expect(motivosCaliente({ estadoAtencion: "escalado" })).toEqual(["escalado"]);
    expect(motivosCaliente({ listoParaCotizar: true })).toEqual([
      "listo_para_cotizar",
    ]);
    expect(motivosCaliente({ intencionNivel: "alta" })).toEqual([
      "intencion_alta",
    ]);
    expect(motivosCaliente({ rutaComercial: "atencion_general" })).toEqual([
      "atencion_general",
    ]);
  });

  it("no marca un hilo frío", () => {
    const frio: SenalCalienteInput = {
      ctaGuion: "fuera_presupuesto",
      visitaEstado: "no_solicitada",
      intencionVisita: false,
      rutaComercial: "nutricion",
      estadoBot: "activo",
      estadoAtencion: "bot_activo",
      listoParaCotizar: false,
      intencionNivel: "baja",
    };
    expect(esCaliente(frio)).toBe(false);
    expect(motivosCaliente(frio)).toEqual([]);
  });

  it("conserva el orden de prioridad cuando hay varias señales", () => {
    expect(
      motivosCaliente({
        ctaGuion: "visita",
        estadoBot: "escalado",
        listoParaCotizar: true,
        intencionNivel: "alta",
        rutaComercial: "atencion_general",
      }),
    ).toEqual([
      "visita",
      "escalado",
      "listo_para_cotizar",
      "intencion_alta",
      "atencion_general",
    ]);
  });
});

describe("reloj de espera humana", () => {
  it("ignora mensajes del bot y no apaga el reloj", () => {
    const espera = esperaHumana(
      [
        { autor: "prospecto", ...t("2026-12-13T10:00:00.000Z") },
        { autor: "bot", ...t("2026-12-13T10:05:00.000Z") },
        { autor: "bot", ...t("2026-12-13T16:00:00.000Z") },
      ],
      AHORA,
    );
    expect(espera.esperaDesde).toBe("2026-12-13T10:00:00.000Z");
    expect(espera.esperaMs).toBe(8 * 60 * 60 * 1000);
    expect(espera.atorado).toBe(false);
    expect(espera.huboRespuestaAsesor).toBe(false);
  });

  it("se limpia cuando un asesor responde", () => {
    const espera = esperaHumana(
      [
        { autor: "prospecto", ...t("2026-12-13T10:00:00.000Z") },
        { autor: "bot", ...t("2026-12-13T10:01:00.000Z") },
        { autor: "asesor", ...t("2026-12-13T11:00:00.000Z") },
      ],
      AHORA,
    );
    expect(espera.esperaDesde).toBeNull();
    expect(espera.esperaMs).toBeNull();
    expect(espera.atorado).toBe(false);
    expect(espera.huboRespuestaAsesor).toBe(true);
  });

  it("marca Atorados si el cliente volvió a escribir después de un asesor", () => {
    const espera = esperaHumana(
      [
        { autor: "prospecto", ...t("2026-12-12T09:00:00.000Z") },
        { autor: "asesor", ...t("2026-12-12T10:00:00.000Z") },
        { autor: "bot", ...t("2026-12-12T22:00:00.000Z") },
        { autor: "prospecto", ...t("2026-12-13T08:00:00.000Z") },
        { autor: "prospecto", ...t("2026-12-13T09:30:00.000Z") },
        { autor: "bot", ...t("2026-12-13T09:31:00.000Z") },
      ],
      AHORA,
    );
    expect(espera.esperaDesde).toBe("2026-12-13T08:00:00.000Z");
    expect(espera.esperaMs).toBe(10 * 60 * 60 * 1000);
    expect(espera.atorado).toBe(true);
  });

  it("tomar el hilo (sin mensaje de asesor) no reinicia el reloj", () => {
    const espera = esperaHumana(
      [{ autor: "prospecto", ...t("2026-12-13T12:00:00.000Z") }],
      AHORA,
    );
    expect(espera.esperaDesde).toBe("2026-12-13T12:00:00.000Z");
    expect(espera.huboRespuestaAsesor).toBe(false);
  });

  it("parte los tramos de urgencia en 2 h, 12 h y 24 h corridas", () => {
    expect(rangoEsperaHumana(60 * 60 * 1000)).toBe("lt2");
    expect(urgenciaEspera(60 * 60 * 1000)).toBe("ok");
    expect(rangoEsperaHumana(3 * 60 * 60 * 1000)).toBe("2_12");
    expect(urgenciaEspera(3 * 60 * 60 * 1000)).toBe("media");
    expect(rangoEsperaHumana(13 * 60 * 60 * 1000)).toBe("12_24");
    expect(urgenciaEspera(13 * 60 * 60 * 1000)).toBe("por_vencer");
    expect(rangoEsperaHumana(25 * 60 * 60 * 1000)).toBe("gt24");
    expect(urgenciaEspera(25 * 60 * 60 * 1000)).toBe("vencida");
    expect(rangoEsperaHumana(null)).toBeNull();
    expect(urgenciaEspera(null)).toBe("sin_espera");
  });
});

describe("segmentos y filtros de supervisión", () => {
  const base = {
    caliente: true,
    esperaMs: 13 * 60 * 60 * 1000,
    atorado: true,
    sinDueno: false,
    motivos: ["visita"] as MotivoCaliente[],
    asesorAsignadoId: "ana",
    etapaCotizacion: "listo_para_cotizar",
    ventanaWhatsAppAbierta: true,
    nombre: "María López",
    telefono: "+5215512345678",
  };

  it("separa calientes, vencidos, atorados y sin dueño", () => {
    expect(coincideSegmento(base, "calientes")).toBe(true);
    expect(coincideSegmento(base, "atorados")).toBe(true);
    expect(coincideSegmento({ ...base, esperaMs: 25 * 60 * 60 * 1000 }, "vencidos")).toBe(
      true,
    );
    expect(coincideSegmento({ ...base, sinDueno: true }, "sin_dueno")).toBe(true);
    expect(coincideSegmento({ ...base, caliente: false }, "calientes")).toBe(false);
    expect(coincideSegmento(base, "abiertos")).toBe(true);
  });

  it("combina ejecutivo, motivo, etapa, espera y búsqueda", () => {
    expect(
      coincideFiltrosSupervision(
        { ...base, motivos: ["visita"] },
        { segmento: "calientes", motivo: "visita", espera: "12_24", q: "maria" },
      ),
    ).toBe(true);
    expect(
      coincideFiltrosSupervision(base, { asesorId: "otra" }),
    ).toBe(false);
    expect(
      coincideFiltrosSupervision(
        { ...base, asesorAsignadoId: null, sinDueno: true },
        { asesorId: "sin_dueno" },
      ),
    ).toBe(true);
    expect(
      coincideFiltrosSupervision(base, { ventana: "cerrada" }),
    ).toBe(false);
  });
});

describe("permisos de supervisión", () => {
  it("abre la vista a coordinador y admin, y la cierra al asesor", () => {
    expect(puedeVerSupervision("coordinador")).toBe(true);
    expect(puedeVerSupervision("admin")).toBe(true);
    expect(puedeVerSupervision("asesor")).toBe(false);
    expect(puedeActuarSupervision("coordinador")).toBe(true);
    expect(puedeActuarSupervision("admin")).toBe(true);
    expect(puedeActuarSupervision("asesor")).toBe(false);
  });
});
