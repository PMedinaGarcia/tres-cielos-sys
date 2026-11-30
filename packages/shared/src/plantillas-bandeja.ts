import { anioTarifaPublicada } from "./catalog";
import {
  GUION_FLUJO_PDFS,
  GUION_PDF_FILENAME,
  GUION_PDF_PUBLIC_PATH,
} from "./sede";

export const PLANTILLA_BANDEJA_IDS = [
  "saludo",
  "paquete",
  "tarifas",
  "seguimiento",
  "visita",
] as const;
export type PlantillaBandejaId = (typeof PLANTILLA_BANDEJA_IDS)[number];

export type PlantillaBandejaMeta = {
  etiqueta: string;
  resumen: string;
  pista: string;
};

export const PLANTILLA_BANDEJA_META: Record<
  PlantillaBandejaId,
  PlantillaBandejaMeta
> = {
  saludo: {
    etiqueta: "Saludo",
    resumen: "Primer contacto con su nombre, tu nombre y el evento.",
    pista: "Úsala al abrir un hilo recién escalado.",
  },
  paquete: {
    etiqueta: "Brochure",
    resumen: "Enlace al paquete de bodas en PDF.",
    pista: "Úsala cuando pidan detalles del paquete.",
  },
  tarifas: {
    etiqueta: "Tarifas",
    resumen: "Enlace al PDF de tarifas publicadas.",
    pista: "Úsala cuando pregunten precios.",
  },
  seguimiento: {
    etiqueta: "Seguimiento",
    resumen: "Cierre amable que deja la puerta abierta a dudas.",
    pista: "Úsala al terminar de compartir material.",
  },
  visita: {
    etiqueta: "Visita",
    resumen: "Invitación a conocer Tres Cielos en persona.",
    pista: "Úsala cuando el interés esté maduro.",
  },
};

export type PlantillaBandejaContexto = {
  nombreCliente?: string | null;
  nombreAsesor: string;
  ocasion?: string | null;
  fechaTexto?: string | null;
  anioTarifa?: number;
  enlacePaquete?: string;
  enlaceTarifas?: string;
};

const PAQUETE_PDF = GUION_PDF_PUBLIC_PATH;
const TARIFAS_PDF =
  GUION_FLUJO_PDFS.find((pdf) => pdf.slug.startsWith("tarifas"))?.publicPath ??
  "/public/guion/tarifas-2027-tres-cielos.pdf";
const TARIFAS_FILENAME =
  GUION_FLUJO_PDFS.find((pdf) => pdf.slug.startsWith("tarifas"))?.filename ??
  "Tarifas - Tres Cielos.pdf";

export function enlacePaqueteBodas(baseUrl = ""): string {
  return `${baseUrl.replace(/\/$/, "")}${PAQUETE_PDF}`;
}

export function enlaceTarifas(baseUrl = ""): string {
  return `${baseUrl.replace(/\/$/, "")}${TARIFAS_PDF}`;
}

/**
 * Textos que el asesor inserta en el composer. Son independientes del guion
 * del bot: aquí importa que el asesor los revise antes de enviarlos.
 */
export function construirPlantillaBandeja(
  id: PlantillaBandejaId,
  ctx: PlantillaBandejaContexto,
): string {
  const cliente = primerNombre(ctx.nombreCliente);
  const asesor = ctx.nombreAsesor.trim() || "tu asesor de Tres Cielos";
  const saludo = cliente ? `¡Hola, *${cliente}*!` : "¡Hola!";
  const ocasion = fraseOcasion(ctx.ocasion);
  const fecha = fraseFecha(ctx.fechaTexto);
  const anio = ctx.anioTarifa ?? anioTarifaPublicada();
  const paquete = ctx.enlacePaquete?.trim() || enlacePaqueteBodas();
  const tarifas = ctx.enlaceTarifas?.trim() || enlaceTarifas();

  switch (id) {
    case "saludo": {
      const interes = [ocasion, fecha].filter(Boolean).join(" en ");
      return limpiarTexto(
        [
          `${saludo} ✨ ¡Qué gusto saludarte! Soy *${asesor}*, tu asesor de Tres Cielos.`,
          interes
            ? `Vi que están buscando fecha para ${interes}. ¡Me encantaría ayudarlos a encontrar la mejor opción! 💗`
            : "¡Me encantaría ayudarlos a encontrar la mejor opción para su evento! 💗",
          "¿Te comparto el paquete y las tarifas para que los revisen con calma?",
        ].join("\n\n"),
      );
    }
    case "paquete": {
      return limpiarTexto(
        [
          `${cliente ? `${cliente}, te` : "Te"} comparto nuestro brochure de Tres Cielos ${anio}. 🍃✨`,
          `Ahí encontrarás qué incluye el paquete completo (${GUION_PDF_FILENAME}).`,
          paquete,
          `Cualquier duda que surja, aquí estoy. — *${asesor}*`,
        ].join("\n\n"),
      );
    }
    case "tarifas": {
      return limpiarTexto(
        [
          `${cliente ? `${cliente}, te` : "Te"} comparto las tarifas ${anio} de Tres Cielos 📄`,
          `Ahí vienen los rangos por temporada (${TARIFAS_FILENAME}).`,
          tarifas,
          `Si quieres, te ayudo a ubicar la opción que mejor se ajuste a su presupuesto. — *${asesor}*`,
        ].join("\n\n"),
      );
    }
    case "seguimiento": {
      return limpiarTexto(
        [
          cliente ? `¡Perfecto, ${cliente}! 🤩` : "¡Perfecto! 🤩",
          "Quedo atento por cualquier duda que les pueda surgir; con gusto los acompaño en cada paso.",
          `Cualquier cosa, escríbeme por aquí y te respondo personalmente. — *${asesor}*`,
        ].join(" "),
      );
    }
    case "visita": {
      return limpiarTexto(
        [
          cliente ? `${cliente}, ¿qué te parece` : "¿Qué te parece",
          "si agendamos una visita para conocer Tres Cielos? 🏡✨",
          "Puedes ver el jardín, los espacios y resolver todas sus dudas con nosotros en persona.",
          `Dime qué día y horario les acomoda y yo lo dejo apartado. — *${asesor}*`,
        ].join(" "),
      );
    }
  }
}

function primerNombre(nombre: string | null | undefined): string {
  const limpio = nombre?.trim().replace(/\s+/g, " ");
  if (!limpio) return "";
  return limpio.split(" ")[0] ?? "";
}

function fraseOcasion(ocasion: string | null | undefined): string {
  const valor = ocasion?.trim().toLowerCase();
  switch (valor) {
    case "boda":
      return "su boda";
    case "xv":
      return "sus XV años";
    case "corporativo":
      return "su evento corporativo";
    case "social":
      return "su celebración";
    case "multi":
    case "otro":
      return "su evento";
    default:
      return "";
  }
}

function fraseFecha(fecha: string | null | undefined): string {
  const valor = fecha?.trim();
  return valor ? valor.replace(/\s+/g, " ") : "";
}

function limpiarTexto(texto: string): string {
  return texto
    .replace(/[ \t]+/g, " ")
    .replace(/ ([.,!?])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
