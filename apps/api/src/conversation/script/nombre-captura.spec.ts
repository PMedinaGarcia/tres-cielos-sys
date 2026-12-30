import { detectarNombre, esPasoDeNombre, nombrePorPista } from "./nombre-captura";
import { capitalizarParaModelo, spansDesdeEtiquetas } from "./nombre-ner.local";
import type { DetectorNombresLocal } from "./nombre-ner.local";

/** Detector falso: devuelve entidades fijas por texto, sin cargar ONNX. */
function detectorFake(
  porTexto: Record<string, Array<{ texto: string; score: number }>>,
): DetectorNombresLocal {
  return {
    detectar: async (texto: string) => ({
      entidades: porTexto[texto] ?? [],
      modeloDisponible: true,
    }),
  } as unknown as DetectorNombresLocal;
}

describe("esPasoDeNombre", () => {
  it("solo el saludo y la captura de nombre cuentan como paso de nombre", () => {
    expect(esPasoDeNombre("nombre")).toBe(true);
    expect(esPasoDeNombre("saludo")).toBe(true);
    expect(esPasoDeNombre("nombre_fecha")).toBe(true);
    expect(esPasoDeNombre(null)).toBe(true);
    expect(esPasoDeNombre("fecha")).toBe(false);
    expect(esPasoDeNombre("fecha_ventana")).toBe(false);
    expect(esPasoDeNombre("aforo")).toBe(false);
    expect(esPasoDeNombre("faq_libre")).toBe(false);
  });
});

describe("nombrePorPista", () => {
  it("extrae el nombre que sigue a la pista", () => {
    expect(nombrePorPista("me llamo Ana")).toBe("Ana");
    expect(nombrePorPista("mi nombre es Ana Ruiz")).toBe("Ana Ruiz");
    expect(nombrePorPista("Hola, soy Patricio")).toBe("Patricio");
    expect(nombrePorPista("Le habla Ana")).toBe("Ana");
    expect(nombrePorPista("nombre: karla")).toBe("Karla");
  });

  it("corta el nombre en la coma y descarta el resto", () => {
    expect(nombrePorPista("Me llamo Ana, ¿cuánto cuesta el paquete?")).toBe("Ana");
    expect(nombrePorPista("soy Ana y quiero cotizar")).toBe("Ana");
  });

  it("no inventa nombre cuando la pista trae una frase", () => {
    expect(nombrePorPista("soy la novia")).toBeNull();
    expect(nombrePorPista("soy de Monterrey")).toBeNull();
    expect(nombrePorPista("quiero reservar")).toBeNull();
  });
});

describe("detectarNombre", () => {
  it("la pista explícita gana sobre el modelo", async () => {
    const detector = detectorFake({
      "me llamo Ana y mi prometido es Luis": [{ texto: "Luis", score: 0.99 }],
    });
    const r = await detectarNombre({
      texto: "me llamo Ana y mi prometido es Luis",
      pasoGuion: "nombre",
      detector,
    });
    expect(r).toEqual({ nombre: "Ana", fuente: "pista", score: 1 });
  });

  it("usa el modelo cuando el mensaje es texto libre con nombre", async () => {
    const detector = detectorFake({
      "buenas tardes, soy Ana la novia": [{ texto: "Ana", score: 0.97 }],
    });
    const r = await detectarNombre({
      texto: "buenas tardes, soy Ana la novia",
      pasoGuion: "nombre",
      detector,
    });
    expect(r?.nombre).toBe("Ana");
    expect(r?.fuente).toBe("pista");
  });

  it("el modelo llena el nombre suelto aunque no haya pista", async () => {
    const detector = detectorFake({ Ximena: [{ texto: "Ximena", score: 0.98 }] });
    const r = await detectarNombre({
      texto: "Ximena",
      pasoGuion: "nombre",
      detector,
    });
    expect(r?.nombre).toBe("Ximena");
    expect(r?.fuente).toBe("modelo");
  });

  it("ignora el nombre de un tercero", async () => {
    const detector = detectorFake({
      "Es para mi hija Ximena": [{ texto: "Ximena", score: 0.99 }],
    });
    const r = await detectarNombre({
      texto: "Es para mi hija Ximena",
      pasoGuion: "nombre",
      detector,
    });
    expect(r).toBeNull();
  });

  it("toma el nombre propio tras la cláusula yo", async () => {
    const detector = detectorFake({
      "Mi esposo Luis y yo Ana": [{ texto: "Luis", score: 0.99 }],
    });
    const r = await detectarNombre({
      texto: "Mi esposo Luis y yo Ana",
      pasoGuion: "nombre",
      detector,
    });
    expect(r?.nombre).toBe("Ana");
  });

  it("no reemplaza un nombre ya capturado con texto que no es nombre", async () => {
    const detector = detectorFake({
      "quiero cotizar una boda": [{ texto: "Boda", score: 0.95 }],
    });
    const r = await detectarNombre({
      texto: "quiero cotizar una boda",
      pasoGuion: "faq_libre",
      nombreExistente: "Ana",
      detector,
    });
    expect(r).toBeNull();
  });

  it("sin detector sigue aceptando el nombre suelto por reglas", async () => {
    const r = await detectarNombre({
      texto: "Patricio Medina",
      pasoGuion: "nombre",
      detector: null,
    });
    expect(r?.nombre).toBe("Patricio Medina");
    expect(r?.fuente).toBe("mensaje");
  });

  it("rechaza frases sin nombre aunque el paso lo pida", async () => {
    for (const texto of ["Hola", "buenas tardes", "Quiero reservar", "150"]) {
      const r = await detectarNombre({ texto, pasoGuion: "nombre", detector: null });
      expect(r).toBeNull();
    }
  });

  it("exige que el nombre domine el turno cuando el paso es otro", async () => {
    const detector = detectorFake({
      "Hola, quiero cotizar una boda para Ana y Luis": [
        { texto: "Ana", score: 0.99 },
        { texto: "Luis", score: 0.98 },
      ],
    });
    const diluido = await detectarNombre({
      texto: "Hola, quiero cotizar una boda para Ana y Luis",
      pasoGuion: "fecha_ventana",
      detector,
    });
    expect(diluido).toBeNull();

    const suelto = await detectarNombre({
      texto: "Patricio",
      pasoGuion: "fecha_ventana",
      detector,
    });
    expect(suelto?.nombre).toBe("Patricio");
  });

  it("en el paso de nombre acepta el nombre aunque venga con saludo", async () => {
    const detector = detectorFake({
      "Hola Patricio": [{ texto: "Patricio", score: 0.99 }],
    });
    const r = await detectarNombre({
      texto: "Hola Patricio",
      pasoGuion: "nombre",
      detector,
    });
    expect(r?.nombre).toBe("Patricio");
  });
});

describe("spansDesdeEtiquetas", () => {
  const id2label = {
    "0": "O",
    "1": "B-PER",
    "2": "I-PER",
    "3": "B-LOC",
    "4": "I-LOC",
  };

  it("une subtokens y etiquetas I- en un solo nombre", () => {
    const spans = spansDesdeEtiquetas({
      tokens: ["[CLS]", "Pat", "##ricio", "Medina", "[SEP]"],
      etiquetas: ["0", "1", "2", "2", "0"],
      scores: [0.9, 0.99, 0.95, 0.98, 0.9],
      id2label,
    });
    expect(spans).toEqual([{ texto: "Patricio Medina", score: 0.95 }]);
  });

  it("descarta entidades que no son persona", () => {
    const spans = spansDesdeEtiquetas({
      tokens: ["[CLS]", "Morelos", "[SEP]"],
      etiquetas: ["0", "3", "0"],
      scores: [0.9, 0.99, 0.9],
      id2label,
    });
    expect(spans).toEqual([]);
  });

  it("ignora spans por debajo del umbral", () => {
    const spans = spansDesdeEtiquetas({
      tokens: ["[CLS]", "Ana", "[SEP]"],
      etiquetas: ["0", "1", "0"],
      scores: [0.9, 0.1, 0.9],
      id2label,
    });
    expect(spans).toEqual([]);
  });

  it("separa dos personas distintas en el mismo texto", () => {
    const spans = spansDesdeEtiquetas({
      tokens: ["[CLS]", "Ana", "y", "Luis", "[SEP]"],
      etiquetas: ["0", "1", "0", "1", "0"],
      scores: [0.9, 0.99, 0.9, 0.98, 0.9],
      id2label,
    });
    expect(spans.map((s) => s.texto)).toEqual(["Ana", "Luis"]);
  });
});

describe("capitalizarParaModelo", () => {
  it("capitaliza palabras en minúsculas para el modelo", () => {
    expect(capitalizarParaModelo("hola soy juan carlos")).toBe("Hola Soy Juan Carlos");
    expect(capitalizarParaModelo("Ana")).toBe("Ana");
    expect(capitalizarParaModelo("maria-jose")).toBe("Maria-Jose");
  });
});
