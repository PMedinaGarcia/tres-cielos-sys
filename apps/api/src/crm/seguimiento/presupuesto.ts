import {
  labelPresupuestoBrief,
  BANDA_PRESUPUESTO_META,
  type BandaPresupuesto,
  type SeguimientoPresupuesto,
} from "@tres-cielos/shared";
import type { CamposCapturados } from "../../conversation/types";

const POR_RANGO_INVERSION: Record<string, BandaPresupuesto> = {
  r500_mas: "r500_mas",
  r350_499: "r350_499",
  r250_349: "r250_349",
  por_definir: "por_definir",
  // `menor_250` significa que el lead se declaró por debajo del piso.
  menor_250: "fuera_piso",
};

const POR_RANGO_FUERA: Record<string, BandaPresupuesto> = {
  r250_300: "r250_349",
  r200_250: "r200_250",
  fuera_rango: "fuera_piso",
};

/**
 * El rango declarado tras el CTA «fuera de presupuesto» manda sobre el rango
 * de inversión: es la respuesta más reciente del lead.
 *
 * Acepta `string` porque los hilos viejos pueden traer valores que ya no
 * existen en el enum; cualquier valor desconocido cae en `sin_dato`.
 */
export function bandaPresupuesto(
  campos: {
    rangoInversion?: string | null;
    rangoPresupuestoFuera?: string | null;
  } | null | undefined,
): BandaPresupuesto {
  const fuera = campos?.rangoPresupuestoFuera;
  if (fuera && fuera in POR_RANGO_FUERA) return POR_RANGO_FUERA[fuera]!;
  const inversion = campos?.rangoInversion;
  if (inversion && inversion in POR_RANGO_INVERSION) {
    return POR_RANGO_INVERSION[inversion]!;
  }
  return "sin_dato";
}

export function presupuestoSeguimiento(
  campos: {
    rangoInversion?: string | null;
    rangoPresupuestoFuera?: string | null;
  } | null | undefined,
): SeguimientoPresupuesto {
  const banda = bandaPresupuesto(campos);
  return {
    banda,
    etiqueta:
      labelPresupuestoBrief({
        rangoInversion: campos?.rangoInversion ?? null,
        rangoPresupuestoFuera: campos?.rangoPresupuestoFuera ?? null,
      }) ?? (banda === "sin_dato" ? null : BANDA_PRESUPUESTO_META[banda].etiqueta),
    orden: BANDA_PRESUPUESTO_META[banda].orden,
    rangoInversion: campos?.rangoInversion ?? null,
    rangoPresupuestoFuera: campos?.rangoPresupuestoFuera ?? null,
  };
}
