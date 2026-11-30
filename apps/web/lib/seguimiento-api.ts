import type {
  BandaPresupuesto,
  SeguimientoResponse,
} from "@tres-cielos/shared";
import { apiFetch, readJson } from "./http";

export interface SeguimientoQuery {
  mesDesde?: string;
  mesHasta?: string;
  presupuesto?: BandaPresupuesto;
  soloListosBot?: boolean;
  soloConRespuesta?: boolean;
  asesorId?: string;
}

export async function listarSeguimiento(
  query: SeguimientoQuery = {},
): Promise<SeguimientoResponse> {
  const params = new URLSearchParams();
  if (query.mesDesde) params.set("mesDesde", query.mesDesde);
  if (query.mesHasta) params.set("mesHasta", query.mesHasta);
  if (query.presupuesto) params.set("presupuesto", query.presupuesto);
  if (query.soloListosBot) params.set("soloListosBot", "true");
  if (query.soloConRespuesta === false) params.set("soloConRespuesta", "false");
  if (query.asesorId) params.set("asesorId", query.asesorId);
  const qs = params.toString();
  const res = await apiFetch(`/seguimiento${qs ? `?${qs}` : ""}`);
  return readJson<SeguimientoResponse>(res);
}
