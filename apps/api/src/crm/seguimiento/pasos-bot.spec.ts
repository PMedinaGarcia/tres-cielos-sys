import {
  capturaPendiente,
  checklistDe,
  derivarProgresoBot,
  lineaProgresoTexto,
} from "./pasos-bot";
import type { CamposCapturados } from "../../conversation/types";

function progreso(
  guionVersion: string,
  campos: CamposCapturados,
  pasoGuion = "fecha_ventana",
) {
  return derivarProgresoBot({
    guionVersion,
    pasoGuion: pasoGuion as never,
    camposCapturados: campos,
  });
}

describe("checklistDe", () => {
  it("v4 pregunta fecha, nombre, acción y rango de presupuesto", () => {
    expect(checklistDe("v4").map((p) => p.id)).toEqual([
      "fecha",
      "nombre",
      "accion",
      "presupuesto",
    ]);
  });

  it("v2 y v3 comparten checklist", () => {
    expect(checklistDe("v3").map((p) => p.id)).toEqual(
      checklistDe("v2").map((p) => p.id),
    );
  });

  it("sin versión cae al checklist v1", () => {
    expect(checklistDe(null).map((p) => p.id)).toContain("intencion");
  });
});

describe("derivarProgresoBot v4", () => {
  it("sin nada capturado deja fecha como único paso pendiente visible", () => {
    const r = progreso("v4", {});
    expect(r.completos).toBe(0);
    // El rango de presupuesto no aplica hasta que el lead elige ese CTA.
    expect(r.total).toBe(3);
    expect(r.completa).toBe(false);
    expect(r.falta).toEqual(["Fecha", "Nombre", "Cómo seguir"]);
  });

  it("con CTA de visita no exige rango de presupuesto", () => {
    const r = progreso("v4", {
      fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
      nombre: "Ana",
      ctaGuion: "visita",
    });
    expect(r.completos).toBe(3);
    expect(r.total).toBe(3);
    expect(r.completa).toBe(true);
    expect(lineaProgresoTexto(r)).toBe("3/3 · bot completo");
  });

  it("con CTA fuera de presupuesto el rango entra como cuarto paso", () => {
    const sinRango = progreso("v4", {
      fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
      nombre: "Ana",
      ctaGuion: "fuera_presupuesto",
    });
    expect(sinRango.total).toBe(4);
    expect(sinRango.completos).toBe(3);
    expect(sinRango.falta).toEqual(["Rango de presupuesto"]);
    expect(sinRango.completa).toBe(false);
    expect(lineaProgresoTexto(sinRango)).toBe(
      "3/4 · falta rango de presupuesto",
    );

    const conRango = progreso("v4", {
      fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
      nombre: "Ana",
      ctaGuion: "fuera_presupuesto",
      rangoPresupuestoFuera: "r200_250",
    });
    expect(conRango.completa).toBe(true);
    expect(conRango.completos).toBe(4);
  });

  it("un hilo ya en nutrición está completo aunque falte un campo", () => {
    const r = progreso("v4", {
      fechaTentativa: { tipo: "mes", anio: 2027, mes: 5, flexible: true },
      rutaComercial: "nutricion",
      rangoPresupuestoFuera: "fuera_rango",
      ctaGuion: "fuera_presupuesto",
    });
    expect(capturaPendiente({ guionVersion: "v4", pasoGuion: "faq_libre", camposCapturados: {} })).toBe(false);
    expect(r.completa).toBe(false);
    expect(r.falta).toEqual(["Nombre"]);
  });
});

describe("derivarProgresoBot v2", () => {
  const completo: CamposCapturados = {
    nombre: "Ana",
    fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
    aforo: 150,
    rangoInversion: "r350_499",
    pdfEnviado: true,
    ctaGuion: "visita",
    intencionNivel: "alta",
  };

  it("hilo con perfil y CTA queda completo", () => {
    const r = progreso("v2", completo, "faq_libre");
    expect(r.completa).toBe(true);
    expect(r.total).toBe(3);
    expect(r.completos).toBe(3);
  });

  it("por_definir avanza el paso de aforo e inversión", () => {
    const r = progreso(
      "v2",
      { ...completo, rangoInversion: "por_definir" },
      "faq_libre",
    );
    const paso = r.pasos.find((p) => p.id === "aforo_inversion");
    expect(paso?.estado).toBe("ok");
  });

  it("sin PDF enviado falta la acción", () => {
    const r = progreso("v2", { ...completo, pdfEnviado: false }, "accion");
    expect(r.falta).toContain("Cómo seguir");
    expect(r.completa).toBe(false);
  });
});

describe("capturaPendiente", () => {
  it("v4 con todo capturado ya no está pendiente", () => {
    expect(
      capturaPendiente({
        guionVersion: "v4",
        pasoGuion: "faq_libre",
        camposCapturados: {
          fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
          nombre: "Ana",
          ctaGuion: "visita",
        },
      }),
    ).toBe(false);
  });

  it("v4 sin CTA sigue pendiente", () => {
    expect(
      capturaPendiente({
        guionVersion: "v4",
        pasoGuion: "accion",
        camposCapturados: {
          fechaTentativa: { tipo: "dia", fecha: "2027-05-15", flexible: false },
          nombre: "Ana",
        },
      }),
    ).toBe(true);
  });
});
