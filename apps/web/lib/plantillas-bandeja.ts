import { publicApiUrl } from "@/lib/api-url";
import { GUION_PDF_PUBLIC_PATH, type ClienteDetail, type ConversacionResumenDto } from "@tres-cielos/shared";

const TARIFAS_PUBLIC_PATH = "/public/guion/tarifas-2027-tres-cielos.pdf";

/**
 * URL absoluta que el cliente abre desde WhatsApp. En local apunta al API
 * (`:3011`) y en Railway al proxy same-origin (`/backend`).
 */
export function urlPublicaGuion(path: string): string {
  const base = publicApiUrl();
  if (/^https?:\/\//i.test(base)) {
    return `${base.replace(/\/$/, "")}${path}`;
  }
  if (typeof window !== "undefined") {
    return `${window.location.origin}${base.replace(/\/$/, "")}${path}`;
  }
  return `${base.replace(/\/$/, "")}${path}`;
}

export function enlacesPlantillasBandeja(): {
  enlacePaquete: string;
  enlaceTarifas: string;
} {
  return {
    enlacePaquete: urlPublicaGuion(GUION_PDF_PUBLIC_PATH),
    enlaceTarifas: urlPublicaGuion(TARIFAS_PUBLIC_PATH),
  };
}

export type ContextoPlantillas = {
  nombreCliente: string | null;
  ocasion: string | null;
  fechaTexto: string | null;
  enlacePaquete: string;
  enlaceTarifas: string;
};

export function contextoPlantillasBandeja(input: {
  cliente: ClienteDetail;
  conv: ConversacionResumenDto | null;
}): ContextoPlantillas {
  const oportunidad = input.cliente.oportunidades[0] ?? null;
  const fechaIso =
    input.conv?.fechaEvento ?? oportunidad?.fechaTentativa ?? null;
  return {
    nombreCliente:
      input.cliente.nombre?.trim() ||
      input.cliente.nombrePerfilCanal?.trim() ||
      null,
    ocasion: input.cliente.tipoEvento ?? oportunidad?.tipoEvento ?? null,
    fechaTexto: fechaLegible(fechaIso),
    ...enlacesPlantillasBandeja(),
  };
}

/** Formatea una fecha ISO como "octubre de 2027". */
export function fechaLegible(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return fecha.toLocaleDateString("es-MX", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
