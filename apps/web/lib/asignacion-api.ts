import type {
  AsignacionManualResultado,
  CandidatosAsignacion,
  SoltarLeadResultado,
} from "@tres-cielos/shared";
import { apiFetch, readJson } from "./http";

export async function getCandidatos(query: {
  clienteId?: string;
  oportunidadId?: string;
}): Promise<CandidatosAsignacion> {
  const params = new URLSearchParams();
  if (query.clienteId) params.set("clienteId", query.clienteId);
  if (query.oportunidadId) params.set("oportunidadId", query.oportunidadId);
  const res = await apiFetch(`/asignacion/candidatos?${params.toString()}`);
  const json = await readJson<{ data: CandidatosAsignacion }>(res);
  return json.data;
}

export async function asignarLead(input: {
  clienteId?: string;
  oportunidadId?: string;
  asesorId: string;
  motivo?: string;
}): Promise<AsignacionManualResultado> {
  const res = await apiFetch("/asignaciones", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const json = await readJson<{ data: AsignacionManualResultado }>(res);
  return json.data;
}

export async function soltarLead(input: {
  clienteId?: string;
  oportunidadId?: string;
  motivo?: string;
}): Promise<SoltarLeadResultado> {
  const res = await apiFetch("/asignaciones", {
    method: "DELETE",
    body: JSON.stringify(input),
  });
  const json = await readJson<{ data: SoltarLeadResultado }>(res);
  return json.data;
}

/** El API responde `{ error: { code, message } }`; la UI habla con el código. */
export function codigoAsignacion(error: unknown): string | null {
  const raw = error instanceof Error ? error.message : "";
  try {
    const body = JSON.parse(raw) as {
      error?: { code?: string };
      message?: string | string[];
    };
    if (body.error?.code) return body.error.code;
    const message = Array.isArray(body.message) ? body.message[0] : body.message;
    return message ?? null;
  } catch {
    return null;
  }
}
