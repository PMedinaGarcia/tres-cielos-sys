import type {
  MotivoCaliente,
  RangoEsperaHumana,
  SegmentoSupervision,
  SupervisionResponse,
  VentanaWhatsAppFiltro,
} from "@tres-cielos/shared";
import { apiFetch, readJson } from "./http";

export interface SupervisionQuery {
  segmento?: SegmentoSupervision;
  asesorId?: string;
  motivo?: MotivoCaliente;
  etapa?: string;
  espera?: RangoEsperaHumana;
  ventana?: VentanaWhatsAppFiltro;
  q?: string;
}

export async function listarSupervision(
  query: SupervisionQuery = {},
): Promise<SupervisionResponse> {
  const params = new URLSearchParams();
  if (query.segmento) params.set("segmento", query.segmento);
  if (query.asesorId) params.set("asesorId", query.asesorId);
  if (query.motivo) params.set("motivo", query.motivo);
  if (query.etapa) params.set("etapa", query.etapa);
  if (query.espera) params.set("espera", query.espera);
  if (query.ventana) params.set("ventana", query.ventana);
  if (query.q) params.set("q", query.q);
  const qs = params.toString();
  const res = await apiFetch(`/supervision${qs ? `?${qs}` : ""}`);
  return readJson<SupervisionResponse>(res);
}
