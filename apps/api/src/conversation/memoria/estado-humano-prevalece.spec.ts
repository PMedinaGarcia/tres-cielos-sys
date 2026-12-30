import type { ConversacionState } from "../types";
import { ClienteMemoriaService } from "./cliente-memoria.service";
import { estadoBotQuePrevalece } from "./cliente-memoria.logic";

const TEL = "+5215512345678";

function state(overrides: Partial<ConversacionState> = {}): ConversacionState {
  return {
    id: overrides.id ?? "conv-1",
    canal: "whatsapp",
    externalThreadId: `wa:${TEL}`,
    estadoBot: "activo",
    pasoGuion: "faq_libre",
    paqueteTentativoId: null,
    ultimaRuta: null,
    motivoHandoff: null,
    escaladoEn: null,
    oportunidadId: "opp-1",
    brief: {},
    calificado: false,
    listoParaCotizar: false,
    mensajes: [],
    creadoEn: new Date().toISOString(),
    actualizadoEn: new Date().toISOString(),
    ...overrides,
    camposCapturados: {
      telefono: TEL,
      ...overrides.camposCapturados,
    },
  };
}

describe("estadoBotQuePrevalece", () => {
  it("un hilo humano no vuelve a activo por un turno del bot", () => {
    expect(estadoBotQuePrevalece("humano", "activo")).toBe("humano");
    expect(estadoBotQuePrevalece("humano", "escalado")).toBe("humano");
  });

  it("el bot sí escala un hilo que sigue activo", () => {
    expect(estadoBotQuePrevalece("activo", "escalado")).toBe("escalado");
    expect(estadoBotQuePrevalece("escalado", "activo")).toBe("activo");
  });

  it("el asesor conserva el control cuando el turno también dice humano", () => {
    expect(estadoBotQuePrevalece("humano", "humano")).toBe("humano");
    expect(estadoBotQuePrevalece(null, "activo")).toBe("activo");
  });
});

describe("la memoria del cliente no suelta el control del asesor", () => {
  it("commitFromState de un turno del bot conserva humano", async () => {
    const memoria = new ClienteMemoriaService();
    const tomaControl = state({ estadoBot: "humano" });
    await memoria.aplicar(tomaControl);
    memoria.commitFromState(tomaControl);

    const turnoDelBot = state({ estadoBot: "activo" });
    await memoria.aplicar(turnoDelBot);
    expect(turnoDelBot.estadoBot).toBe("humano");

    memoria.commitFromState(turnoDelBot);
    const otroTurno = state({ id: "conv-2", estadoBot: "activo" });
    await memoria.aplicar(otroTurno);
    expect(otroTurno.estadoBot).toBe("humano");
  });

  it("overlay no baja a activo un hilo ya hidratado como humano", async () => {
    const memoria = new ClienteMemoriaService();
    const activo = state({ estadoBot: "activo" });
    await memoria.aplicar(activo);
    memoria.commitFromState(activo);

    const desdePostgres = state({ estadoBot: "humano" });
    await memoria.aplicar(desdePostgres);
    expect(desdePostgres.estadoBot).toBe("humano");
  });

  it("el asesor devuelve el hilo a bot y el turno siguiente vuelve a hablar", async () => {
    const memoria = new ClienteMemoriaService();
    const tomaControl = state({ estadoBot: "humano" });
    await memoria.aplicar(tomaControl);
    memoria.commitFromState(tomaControl);

    // devolver-a-bot fija activo en el store: ese estado ya es durable.
    const devuelto = state({ estadoBot: "activo", estadoBotDurable: true });
    await memoria.aplicar(devuelto);
    expect(devuelto.estadoBot).toBe("activo");
    memoria.commitFromState(devuelto);

    const retoma = state({ id: "conv-retoma" });
    await memoria.aplicar(retoma);
    expect(retoma.estadoBot).toBe("activo");
  });
});
