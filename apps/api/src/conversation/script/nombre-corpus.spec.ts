import { detectarNombre } from "./nombre-captura";
import type { DetectorNombresLocal } from "./nombre-ner.local";
import type { PasoGuion } from "../types";

/**
 * Corpus de aceptación del nombre.
 *
 * El detector se sustituye por un doble que imita al NER local con los spans
 * que el modelo devuelve en producción para cada frase. Así la suite corre en
 * CI sin cargar ONNX y sigue cubriendo la decisión real (reglas + post-proceso).
 */

interface Caso {
  texto: string;
  paso: PasoGuion;
  esperado: string | null;
  /** Spans que el NER local devuelve para este texto. */
  ner?: Array<{ texto: string; score: number }>;
  nombreExistente?: string | null;
}

const CASOS: Caso[] = [
  // --- el turno pide el nombre ---
  { texto: "Ana", paso: "nombre", esperado: "Ana", ner: [{ texto: "Ana", score: 0.46 }] },
  { texto: "ana", paso: "nombre", esperado: "Ana", ner: [] },
  { texto: "ANA", paso: "nombre", esperado: "Ana", ner: [{ texto: "ANA", score: 0.98 }] },
  { texto: "Ana Ruiz", paso: "nombre", esperado: "Ana Ruiz", ner: [{ texto: "Ana Ruiz", score: 0.99 }] },
  { texto: "ana ruiz", paso: "nombre", esperado: "Ana Ruiz", ner: [] },
  { texto: "Patricio Medina", paso: "nombre", esperado: "Patricio Medina", ner: [{ texto: "Patricio Medina", score: 0.99 }] },
  { texto: "Karla", paso: "nombre", esperado: "Karla", ner: [{ texto: "Karla", score: 0.99 }] },
  { texto: "Lupita", paso: "nombre", esperado: "Lupita", ner: [{ texto: "Lupita", score: 0.99 }] },
  { texto: "María de los Ángeles", paso: "nombre", esperado: "María de los Ángeles", ner: [{ texto: "María de los Ángeles", score: 0.99 }] },
  { texto: "José Luis Hernández Pérez", paso: "nombre", esperado: "José Luis Hernández Pérez", ner: [{ texto: "José Luis Hernández Pérez", score: 0.99 }] },

  // --- pistas explícitas ---
  { texto: "me llamo Ana", paso: "nombre", esperado: "Ana" },
  { texto: "mi nombre es Ana Ruiz", paso: "nombre", esperado: "Ana Ruiz" },
  { texto: "Mi nombre: karla", paso: "nombre", esperado: "Karla" },
  { texto: "Hola, soy Patricio", paso: "nombre", esperado: "Patricio" },
  { texto: "soy ana ruiz", paso: "nombre", esperado: "Ana Ruiz" },
  { texto: "Le habla Ana", paso: "nombre", esperado: "Ana" },
  { texto: "Aquí Ana", paso: "nombre", esperado: "Ana" },
  { texto: "Me llamo Ana, ¿cuánto cuesta el paquete?", paso: "nombre", esperado: "Ana" },
  { texto: "me llamo Ana y quiero informes", paso: "nombre", esperado: "Ana" },

  // --- cortesía y ruido ---
  { texto: "Buenas, Ana Ruiz", paso: "nombre", esperado: "Ana Ruiz" },
  { texto: "Buen día, Ana", paso: "nombre", esperado: "Ana" },
  { texto: "Es Ana", paso: "nombre", esperado: "Ana" },
  { texto: "la señora Ana", paso: "nombre", esperado: "Ana" },
  { texto: "la novia Ana", paso: "nombre", esperado: "Ana" },
  { texto: "Lic. Fernanda Gómez", paso: "nombre", esperado: "Fernanda Gómez" },
  { texto: "Ing. Ana Ruiz", paso: "nombre", esperado: "Ana Ruiz" },
  { texto: "Ana.", paso: "nombre", esperado: "Ana" },
  { texto: "Ana G.", paso: "nombre", esperado: "Ana" },
  { texto: "Ana y Luis", paso: "nombre", esperado: "Ana" },
  { texto: "Ana, Luis y Pedro", paso: "nombre", esperado: "Ana" },
  { texto: "Ana, la novia", paso: "nombre", esperado: "Ana" },

  // --- terceros: no son el contacto ---
  { texto: "Es para mi hija Ximena", paso: "nombre", esperado: null, ner: [{ texto: "Ximena", score: 0.99 }] },
  { texto: "mi hija Ximena", paso: "nombre", esperado: null, ner: [{ texto: "Ximena", score: 0.99 }] },
  { texto: "Mi esposo Luis y yo Ana", paso: "nombre", esperado: "Ana", ner: [{ texto: "Luis", score: 0.99 }] },
  { texto: "Ana y mi esposo Luis", paso: "nombre", esperado: "Ana", ner: [{ texto: "Ana", score: 0.99 }] },

  // --- lo que no es nombre ---
  { texto: "Hola", paso: "nombre", esperado: null, ner: [] },
  { texto: "buenas tardes", paso: "nombre", esperado: null, ner: [{ texto: "Buenas tardes", score: 0.69 }] },
  { texto: "Quiero reservar", paso: "nombre", esperado: null, ner: [] },
  { texto: "Tengo dudas", paso: "nombre", esperado: null, ner: [] },
  { texto: "Si estoy interesado", paso: "nombre", esperado: null, ner: [] },
  { texto: "Quiero cotizar una boda para 150 personas", paso: "nombre", esperado: null, ner: [] },
  { texto: "Quiero hablar con un asesor", paso: "nombre", esperado: null, ner: [] },
  { texto: "Me interesa el paquete premium", paso: "nombre", esperado: null, ner: [] },
  { texto: "Tres Cielos Tequesquitengo", paso: "nombre", esperado: null, ner: [] },
  { texto: "Jun-Sep 2027", paso: "fecha_ventana", esperado: null, ner: [] },
  { texto: "Ene-May", paso: "fecha_ventana", esperado: null, ner: [] },
  { texto: "150", paso: "nombre", esperado: null, ner: [] },
  { texto: "120 personas", paso: "nombre", esperado: null, ner: [] },
  { texto: "no", paso: "nombre", esperado: null, ner: [] },
  { texto: "ok", paso: "nombre", esperado: null, ner: [] },
  { texto: "mi correo es ana@test.com", paso: "nombre", esperado: null, ner: [] },
  { texto: "mi tel es 5512345678", paso: "nombre", esperado: null, ner: [] },
  { texto: "el 22 de diciembre", paso: "nombre", esperado: null, ner: [] },
  { texto: "soy de Monterrey", paso: "nombre", esperado: null, ner: [] },

  // --- paso de fecha: solo un nombre suelto se cuela ---
  { texto: "Ana", paso: "fecha_ventana", esperado: "Ana", ner: [{ texto: "Ana", score: 0.46 }] },
  { texto: "soy Ana", paso: "fecha_ventana", esperado: "Ana" },
  { texto: "Hola Patricio", paso: "fecha_ventana", esperado: "Patricio", ner: [{ texto: "Hola Patricio", score: 0.86 }] },
  { texto: "diciembre", paso: "fecha_ventana", esperado: null, ner: [] },
  { texto: "quiero una boda", paso: "fecha_ventana", esperado: null, ner: [] },

  // --- nombre + fecha en el mismo turno ---
  { texto: "Soy Ana, diciembre 2027, unas 150", paso: "nombre_fecha", esperado: "Ana", ner: [{ texto: "Ana", score: 0.99 }] },
  { texto: "Ana Ruiz, 22 de diciembre 2027", paso: "nombre_fecha", esperado: "Ana Ruiz", ner: [{ texto: "Ana Ruiz", score: 0.99 }] },

  // --- un nombre ya guardado no se pisa con frases ---
  { texto: "precio del paquete estandar", paso: "faq_libre", esperado: null, nombreExistente: "Ana", ner: [] },
  { texto: "Quiero reservar", paso: "faq_libre", esperado: null, nombreExistente: "Ana", ner: [] },
];

function detectorDe(caso: Caso): DetectorNombresLocal | null {
  if (!caso.ner) return null;
  return {
    detectar: async () => ({ entidades: caso.ner!, modeloDisponible: true }),
  } as unknown as DetectorNombresLocal;
}

describe("captura de nombre (corpus)", () => {
  it.each(CASOS.map((c) => [c.texto, c] as const))(
    "%s",
    async (_etiqueta, caso) => {
      const r = await detectarNombre({
        texto: caso.texto,
        pasoGuion: caso.paso,
        nombreExistente: caso.nombreExistente ?? null,
        detector: detectorDe(caso),
      });
      expect(r?.nombre ?? null).toBe(caso.esperado);
    },
  );
});

describe("captura de nombre (modelo real)", () => {
  const modelDir = `${process.cwd()}/assets/ner-nombre`;
  const wasmDir = `${process.cwd()}/../../node_modules/onnxruntime-web/dist`;
  const disponible = (() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { existsSync } = require("node:fs") as typeof import("node:fs");
      return (
        existsSync(`${modelDir}/onnx/model_quantized.onnx`) &&
        existsSync(`${wasmDir}/ort-wasm-simd-threaded.wasm`)
      );
    } catch {
      return false;
    }
  })();

  const correr = disponible ? it : it.skip;

  correr("detecta nombres en minúsculas y sin acentos con el modelo", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DetectorNombresLocal: Detector } = require("./nombre-ner.local") as typeof import("./nombre-ner.local");
    const detector = new Detector({ modelDir, wasmDir });
    expect(await detector.disponible()).toBe(true);

    for (const [texto, esperado] of [
      ["hola soy juan carlos", "Juan Carlos"],
      ["patricio medina", "Patricio Medina"],
      ["Mi nombre es María de los Ángeles", "María de los Ángeles"],
    ] as const) {
      const r = await detectarNombre({ texto, pasoGuion: "nombre", detector });
      expect(r?.nombre).toBe(esperado);
    }
  }, 60_000);
});
