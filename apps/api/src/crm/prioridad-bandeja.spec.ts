import { contarBandeja, ordenarPorPrioridad, priorizarHilo } from "./prioridad-bandeja";
import type { HiloPriorizable } from "./prioridad-bandeja";

const AHORA = new Date("2026-11-30T20:00:00.000Z").getTime();

function hilo(over: Partial<HiloPriorizable> = {}): HiloPriorizable {
  return {
    estadoBot: "activo",
    estadoAtencion: "bot_activo",
    asesorAsignadoId: "ana",
    slaVenceEn: null,
    listoParaCotizar: false,
    propuestaEnviada: false,
    primerContactoHumano: false,
    calificado: false,
    etapa: "nuevo_bot",
    esperandoRespuesta: false,
    ultimoContactoEn: "2026-11-30T19:55:00.000Z",
    ...over,
  };
}

const enMin = (min: number) => new Date(AHORA + min * 60_000).toISOString();

describe("priorizarHilo", () => {
  it("una escalación vencida es crítica", () => {
    const p = priorizarHilo(
      hilo({
        estadoBot: "escalado",
        estadoAtencion: "escalado",
        slaVenceEn: enMin(-12),
      }),
      AHORA,
    );
    expect(p.nivel).toBe("critica");
    expect(p.slaEstado).toBe("fuera");
    expect(p.etiqueta).toBe("Fuera de ventana");
    expect(p.motivo).toContain("12 min");
  });

  it("una escalación dentro de ventana es alta y muestra minutos", () => {
    const p = priorizarHilo(
      hilo({
        estadoBot: "escalado",
        estadoAtencion: "escalado",
        slaVenceEn: enMin(14),
      }),
      AHORA,
    );
    expect(p.nivel).toBe("alta");
    expect(p.slaEstado).toBe("dentro");
    expect(p.etiqueta).toBe("SLA 14 min");
  });

  it("marca por vencer a menos de cinco minutos", () => {
    const p = priorizarHilo(
      hilo({
        estadoBot: "escalado",
        estadoAtencion: "escalado",
        slaVenceEn: enMin(2),
      }),
      AHORA,
    );
    expect(p.slaEstado).toBe("por_vencer");
    expect(p.nivel).toBe("alta");
  });

  it("listo para cotizar sin propuesta es alta", () => {
    const p = priorizarHilo(hilo({ listoParaCotizar: true }), AHORA);
    expect(p.nivel).toBe("alta");
    expect(p.etiqueta).toBe("Listo para cotizar");
  });

  it("listo para cotizar con propuesta enviada baja de nivel", () => {
    const p = priorizarHilo(
      hilo({ listoParaCotizar: true, propuestaEnviada: true }),
      AHORA,
    );
    expect(p.nivel).toBe("baja");
  });

  it("calificado sin dueño es alta y se reporta sin dueño", () => {
    const p = priorizarHilo(
      hilo({ asesorAsignadoId: null, calificado: true }),
      AHORA,
    );
    expect(p.nivel).toBe("alta");
    expect(p.sinDueno).toBe(true);
    expect(p.etiqueta).toBe("Sin dueño");
  });

  it("calificado sin contactar es media", () => {
    const p = priorizarHilo(hilo({ calificado: true }), AHORA);
    expect(p.nivel).toBe("media");
    expect(p.etiqueta).toBe("Sin contactar");
  });

  it("un SLA viejo sin escalado no manda en el orden", () => {
    const p = priorizarHilo(hilo({ slaVenceEn: enMin(-90) }), AHORA);
    expect(p.nivel).toBe("baja");
    expect(p.slaEstado).toBe("sin_sla");
    expect(p.slaVenceEn).toBeNull();
  });

  it("lo cerrado va al final", () => {
    const p = priorizarHilo(hilo({ etapa: "ganado" }), AHORA);
    expect(p.nivel).toBe("cerrada");
  });
});

describe("ordenarPorPrioridad", () => {
  it("ordena por nivel y desempata por espera del cliente", () => {
    const filas = ordenarPorPrioridad(
      [
        hilo({ asesorAsignadoId: "ana", estadoAtencion: "cerrado", etapa: "ganado" }),
        hilo({ listoParaCotizar: true, asesorAsignadoId: "ana" }),
        hilo({
          estadoBot: "escalado",
          estadoAtencion: "escalado",
          slaVenceEn: enMin(-5),
        }),
        hilo({ calificado: true, asesorAsignadoId: "ana", esperandoRespuesta: true }),
        hilo({ calificado: true, asesorAsignadoId: "ana" }),
      ],
      AHORA,
    );
    expect(filas.map((f) => f.prioridad.nivel)).toEqual([
      "critica",
      "alta",
      "media",
      "media",
      "cerrada",
    ]);
    // Entre los dos "media", el que espera respuesta va primero.
    expect(filas[2]!.prioridad.esperandoRespuesta).toBe(true);
    expect(filas[3]!.prioridad.esperandoRespuesta).toBe(false);
  });

  it("no muta el arreglo original", () => {
    const original = [hilo({ etapa: "ganado" }), hilo({ listoParaCotizar: true })];
    const copia = [...original];
    ordenarPorPrioridad(original, AHORA);
    expect(original).toEqual(copia);
  });
});

describe("contarBandeja", () => {
  it("cuenta urgentes, listos, sin dueño y abiertos sin cerrados", () => {
    const conteos = contarBandeja(
      [
        hilo({
          estadoBot: "escalado",
          estadoAtencion: "escalado",
          slaVenceEn: enMin(-3),
        }),
        hilo({ listoParaCotizar: true }),
        hilo({ asesorAsignadoId: null, calificado: true }),
        hilo({ etapa: "perdido" }),
      ],
      AHORA,
    );
    expect(conteos).toEqual({
      urgentes: 1,
      listos: 1,
      sinDueno: 1,
      abiertos: 3,
    });
  });
});
