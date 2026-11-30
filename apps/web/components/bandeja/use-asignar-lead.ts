"use client";

import {
  asignarLead,
  codigoAsignacion,
  getCandidatos,
  soltarLead,
} from "@/lib/asignacion-api";
import { mensajeAsignacionError } from "@tres-cielos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type Options = {
  clienteId: string;
  oportunidadId?: string | null;
  enabled: boolean;
};

export function useAsignarLead({ clienteId, oportunidadId, enabled }: Options) {
  const queryClient = useQueryClient();

  const candidatos = useQuery({
    queryKey: ["asignacion", "candidatos", clienteId],
    queryFn: () => getCandidatos({ clienteId, oportunidadId: oportunidadId ?? undefined }),
    enabled: enabled && Boolean(clienteId),
    staleTime: 15_000,
  });

  function invalidar(cliente: string) {
    void queryClient.invalidateQueries({ queryKey: ["bandeja", "clientes"] });
    void queryClient.invalidateQueries({ queryKey: ["bandeja", "cliente", cliente] });
    void queryClient.invalidateQueries({ queryKey: ["asignacion", "candidatos", cliente] });
  }

  const asignar = useMutation({
    mutationFn: (input: { asesorId: string; motivo?: string }) =>
      asignarLead({ clienteId, oportunidadId: oportunidadId ?? undefined, ...input }),
    onSuccess: () => invalidar(clienteId),
  });

  const soltar = useMutation({
    mutationFn: (motivo?: string) =>
      soltarLead({ clienteId, oportunidadId: oportunidadId ?? undefined, motivo }),
    onSuccess: () => invalidar(clienteId),
  });

  return {
    candidatos,
    asignar,
    soltar,
    errorCandidatos: candidatos.error
      ? mensajeAsignacionError(codigoAsignacion(candidatos.error))
      : null,
    errorAsignar: asignar.error
      ? mensajeAsignacionError(codigoAsignacion(asignar.error))
      : null,
    errorSoltar: soltar.error
      ? mensajeAsignacionError(codigoAsignacion(soltar.error))
      : null,
  };
}
