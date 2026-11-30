"use client";

import { AsignarLead } from "@/components/bandeja/asignar-lead";
import {
  ETAPA_COTIZACION_LABEL,
  displayName,
  formatRelativo,
} from "@/components/crm/labels";
import type {
  ClienteListItem,
  EtapaCotizacion,
  NivelPrioridad,
} from "@tres-cielos/shared";
import type { ReactNode } from "react";

const RAIL: Record<NivelPrioridad, string> = {
  critica: "bg-red-500",
  alta: "bg-amber-400",
  media: "bg-teal/60",
  baja: "bg-transparent",
  cerrada: "bg-ink/10",
};

const BADGE: Record<NivelPrioridad, string> = {
  critica: "bg-red-50 text-red-800 ring-red-100",
  alta: "bg-amber-50 text-amber-900 ring-amber-100",
  media: "bg-teal/[0.08] text-teal ring-teal/15",
  baja: "bg-white/70 text-ink/55 ring-white/80",
  cerrada: "bg-white/50 text-ink/40 ring-white/60",
};

type Props = {
  row: ClienteListItem;
  active: boolean;
  onSelect: () => void;
  /** Solo coordinador/admin: habilita la acción de asignar en la fila. */
  puedeAsignar: boolean;
  onAsignado: (mensaje: string) => void;
};

export function HiloRow({ row, active, onSelect, puedeAsignar, onAsignado }: Props) {
  const nombre = displayName(row.nombre);
  const ultimo = row.ultimoMensaje;
  const sinLeer = ultimo?.autor === "prospecto" && ultimo.direccion === "entrante";
  const cuando = formatRelativo(ultimo?.creadoEn ?? row.ultimoContactoEn);
  const preview = ultimo
    ? `${ultimo.autor === "asesor" ? "Tú: " : ultimo.autor === "bot" ? "Bot: " : ""}${ultimo.contenido}`
    : (row.resumenComercial?.siguienteParaAsesor ?? row.siguienteAccion);
  const etapa =
    row.resumenComercial?.titulo ??
    (row.etapaCotizacion
      ? (ETAPA_COTIZACION_LABEL[row.etapaCotizacion as EtapaCotizacion] ??
        row.etapaCotizacion)
      : null);
  const prioridad = row.prioridad;
  const nivel = prioridad?.nivel ?? "baja";

  return (
    <div
      className={`group relative flex w-full items-start gap-0 transition ${
        active ? "bg-white/85" : "hover:bg-white/45"
      }`}
    >
      <span
        className={`absolute inset-y-0 left-0 w-[2px] ${RAIL[nivel]}`}
        aria-hidden
      />
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className="flex min-w-0 flex-1 items-start gap-2.5 py-2.5 pl-3 pr-2 text-left"
      >
        <Avatar nombre={nombre} nivel={nivel} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={`truncate text-[13px] ${
                  sinLeer ? "font-semibold text-ink" : "font-medium text-ink/90"
                }`}
              >
                {nombre}
              </span>
              {sinLeer ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden />
              ) : null}
            </span>
            <span className="shrink-0 text-[10px] tabular-nums text-ink/40">
              {cuando}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-ink/55">
            {preview}
          </span>
          {prioridad || etapa ? (
            <span className="mt-1.5 flex min-w-0 items-center gap-1">
              {prioridad ? (
                <span
                  title={prioridad.motivo}
                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ring-1 ${BADGE[nivel]}`}
                >
                  {prioridad.etiqueta}
                </span>
              ) : null}
              {etapa && !esRuido(etapa, prioridad?.etiqueta) ? (
                <span className="min-w-0 truncate text-[10px] text-ink/45">
                  {etapa}
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
      </button>

      {puedeAsignar ? (
        <div className="absolute right-1.5 top-1.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
          <AsignarLead
            clienteId={row.id}
            oportunidadId={row.oportunidadId}
            nombreCliente={nombre}
            duenoNombre={row.asesorAsignadoNombre ?? null}
            onDone={onAsignado}
            triggerClassName="rounded-lg bg-white/90 px-2 py-1 text-[10px] font-medium text-teal shadow-sm ring-1 ring-white/90 transition hover:bg-white"
          >
            {row.asesorAsignadoNombre ? "Reasignar" : "Asignar"}
          </AsignarLead>
        </div>
      ) : null}
    </div>
  );
}

export function HiloRowSkeleton() {
  return (
    <div className="flex items-start gap-2.5 px-3 py-2.5" aria-hidden>
      <span className="skeleton h-8 w-8 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="skeleton block h-2.5 w-2/5 rounded-full" />
          <span className="skeleton block h-2 w-8 rounded-full" />
        </span>
        <span className="skeleton block h-2 w-4/5 rounded-full" />
        <span className="skeleton block h-3.5 w-16 rounded-md" />
      </span>
    </div>
  );
}

export function SeccionHilos({
  titulo,
  count,
  children,
}: {
  titulo: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <li className="list-none">
      <p className="sticky top-0 z-10 flex items-baseline gap-1.5 border-b border-white/40 bg-[rgba(247,252,255,0.82)] px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink/40 backdrop-blur">
        {titulo}
        <span className="tabular-nums text-ink/30">{count}</span>
      </p>
      <ul>{children}</ul>
    </li>
  );
}function Avatar({
  nombre,
  nivel,
}: {
  nombre: string;
  nivel: NivelPrioridad;
}) {
  const ring =
    nivel === "critica"
      ? "ring-red-200"
      : nivel === "alta"
        ? "ring-amber-200"
        : "ring-white";
  return (
    <span
      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal/10 text-[10px] font-semibold text-teal ring-2 ${ring}`}
      aria-hidden
    >
      {iniciales(nombre)}
    </span>
  );
}

function iniciales(nombre: string): string {
  const parts = nombre.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0 || nombre === "Sin nombre") return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

/**
 * El título comercial del bot repite el badge ("Listo para cotizar — 350–499 mil"
 * junto a "Listo para cotizar"). Se oculta cuando aporta poco y se deja cuando
 * agrega información distinta, como la etapa del pipeline.
 */
function esRuido(etapa: string, etiqueta: string | undefined): boolean {
  if (!etiqueta) return false;
  const normal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const e = normal(etapa);
  const p = normal(etiqueta);
  return e === p || e.startsWith(p) || e.includes("—") || e.length > 28;
}
