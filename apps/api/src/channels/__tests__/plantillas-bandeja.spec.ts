import {
  PLANTILLA_BANDEJA_IDS,
  PLANTILLA_BANDEJA_META,
  construirPlantillaBandeja,
  enlacePaqueteBodas,
  enlaceTarifas,
} from "@tres-cielos/shared";

const BASE = "https://panel.trescielos.test/backend";

const contextoBase = {
  nombreCliente: "Vanessa",
  nombreAsesor: "Jorge Coronel",
  ocasion: "boda",
  fechaTexto: "octubre de 2027",
  anioTarifa: 2027,
  enlacePaquete: `${BASE}/public/guion/paquete-bodas-2027.pdf`,
  enlaceTarifas: `${BASE}/public/guion/tarifas-2027-tres-cielos.pdf`,
};

describe("plantillas de bandeja", () => {
  it("cada plantilla devuelve texto con el nombre y el asesor", () => {
    for (const id of PLANTILLA_BANDEJA_IDS) {
      const texto = construirPlantillaBandeja(id, contextoBase);
      expect(texto.trim().length).toBeGreaterThan(0);
      expect(texto).toContain("Vanessa");
      expect(texto).toContain("Jorge Coronel");
    }
  });

  it("el saludo menciona ocasión y fecha", () => {
    const texto = construirPlantillaBandeja("saludo", contextoBase);
    expect(texto).toContain("su boda");
    expect(texto).toContain("octubre de 2027");
    expect(texto).not.toMatch(/[ \t]{2,}/);
    expect(texto).not.toMatch(/[ \t]+[.,!?]/);
  });

  it("sin nombre cae a un saludo genérico sin comas huérfanas", () => {
    const texto = construirPlantillaBandeja("saludo", {
      ...contextoBase,
      nombreCliente: null,
    });
    expect(texto.startsWith("¡Hola!")).toBe(true);
    expect(texto).not.toContain("null");
    expect(texto).not.toMatch(/[ \t]+[.,!?]/);
  });

  it("sin ocasión ni fecha sigue siendo una frase válida", () => {
    const texto = construirPlantillaBandeja("saludo", {
      nombreCliente: "Vanessa",
      nombreAsesor: "Jorge Coronel",
      ocasion: null,
      fechaTexto: null,
    });
    expect(texto).toContain("su evento");
    expect(texto).not.toMatch(/[ \t]{2,}/);
  });

  it("brochure y tarifas incluyen la URL del PDF", () => {
    const paquete = construirPlantillaBandeja("paquete", contextoBase);
    expect(paquete).toContain(contextoBase.enlacePaquete);

    const tarifas = construirPlantillaBandeja("tarifas", contextoBase);
    expect(tarifas).toContain(contextoBase.enlaceTarifas);
    expect(tarifas).toContain("2027");
  });

  it("sin enlaces explícitos arma las rutas públicas del guion", () => {
    const paquete = construirPlantillaBandeja("paquete", {
      nombreAsesor: "Jorge Coronel",
    });
    expect(paquete).toContain(enlacePaqueteBodas());
    const tarifas = construirPlantillaBandeja("tarifas", {
      nombreAsesor: "Jorge Coronel",
    });
    expect(tarifas).toContain(enlaceTarifas());
  });

  it("las etiquetas de las burbujas son cortas", () => {
    for (const id of PLANTILLA_BANDEJA_IDS) {
      expect(PLANTILLA_BANDEJA_META[id].etiqueta.length).toBeLessThanOrEqual(14);
    }
  });
});
