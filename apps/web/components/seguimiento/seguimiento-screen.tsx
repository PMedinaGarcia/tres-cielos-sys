"use client";

import {
  BANDA_PRESUPUESTO,
  BANDA_PRESUPUESTO_META,
  type BandaPresupuesto,
  type SeguimientoCliente,
  type SeguimientoGrupoMes,
  type SeguimientoProgreso,
  type SeguimientoResponse,
} from "@tres-cielos/shared";
import { listarSeguimiento, type SeguimientoQuery } from "@/lib/seguimiento-api";
import { ApiError } from "@/lib/http";
import { usePanelRealtime } from "@/lib/use-panel-realtime";
import {
  displayName,
  formatRelativo,
  formatWhen,
} from "@/components/crm/labels";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

const EM_DASH = "\u2014";

type FiltroBanda = BandaPresupuesto | "";

export function SeguimientoScreen() {
  const [banda, setBanda] = useState<FiltroBanda>("");
  const [soloListosBot, setSoloListosBot] = useState(false);
  const [data, setData] = useState<SeguimientoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});

  const query = useMemo<SeguimientoQuery>(
    () => ({
      presupuesto: banda || undefined,
      soloListosBot: soloListosBot || undefined,
    }),
    [banda, soloListosBot],
  );

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      setError(null);
      if (!opts?.silent) setLoading(true);
      try {
        const res = await listarSeguimiento(query);
        setData(res);
        // Solo el mes más inmediato se abre solo; el resto queda colapsado.
        setAbiertos((prev) => {
          const next = { ...prev };
          const primero = res.data.meses[0]?.mes;
          for (const grupo of res.data.meses) {
            if (next[grupo.mes] === undefined) {
              next[grupo.mes] = grupo.mes === primero;
            }
          }
          return next;
        });
      } catch (e) {
        setError(
          e instanceof ApiError ? e.message : "No se pudo cargar el seguimiento",
        );
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [query],
  );

  useEffect(() => {
    void load();
  }, [load]);

  usePanelRealtime({
    onEvent: (event) => {
      if (event.type === "bandeja") void load({ silent: true });
    },
  });

  const meses = data?.data.meses ?? [];
  const meta = data?.meta;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-10">
      <section className="glass-strong relative overflow-hidden rounded-glass px-6 py-6 animate-rise md:px-8 md:py-7">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-teal/12 blur-3xl"
          aria-hidden
        />
        <div className="relative space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal">
                Operaciones
              </p>
              <h1 className="font-display text-3xl leading-tight text-ink md:text-[2.35rem]">
                Seguimiento
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink/60">
                Quién ya contestó, cuánto puede invertir y qué le falta al bot
                para cerrar su guion. Entra al hilo y escribe el follow-up.
              </p>
            </div>
            <div className="flex gap-2">
              <Metric
                etiqueta="Clientes"
                valor={meta?.total}
                detalle={loading ? "Actualizando…" : "con respuesta"}
              />
              <Metric
                etiqueta="Bot completo"
                valor={meta?.totalListosBot}
                detalle={loading ? "Actualizando…" : "sin nada pendiente"}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink/45">
                Presupuesto
              </p>
              <label className="inline-flex items-center gap-2 text-xs text-ink/70">
                <input
                  type="checkbox"
                  className="rounded border-white/80 text-teal focus:ring-teal/30"
                  checked={soloListosBot}
                  onChange={(e) => setSoloListosBot(e.target.checked)}
                />
                Solo con el bot completo
              </label>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Chip active={banda === ""} onClick={() => setBanda("")}>
                Todos
              </Chip>
              {BANDA_PRESUPUESTO.map((id) => (
                <Chip
                  key={id}
                  active={banda === id}
                  onClick={() => setBanda(id)}
                >
                  {BANDA_PRESUPUESTO_META[id].corta}
                </Chip>
              ))}
            </div>
          </div>

          {meta?.truncado ? (
            <p className="rounded-xl bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 ring-1 ring-amber-200/70">
              Hay más clientes de los que caben en una sola vista. Acota con un
              mes o una banda de presupuesto.
            </p>
          ) : null}
        </div>
      </section>

      {error ? (
        <p className="glass rounded-glass px-5 py-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading && meses.length === 0 ? (
        <p className="glass rounded-glass px-6 py-14 text-center text-sm text-ink/50">
          Cargando seguimiento…
        </p>
      ) : null}

      {!loading && meses.length === 0 && !error ? (
        <p className="glass rounded-glass px-6 py-14 text-center text-sm leading-relaxed text-ink/55">
          Nadie con fecha de evento en esta vista.
          <br />
          <span className="text-ink/45">
            Prueba otra banda de presupuesto o quita el filtro de bot completo.
          </span>
        </p>
      ) : null}

      <div className="space-y-4">
        {meses.map((grupo) => (
          <GrupoMes
            key={grupo.mes}
            grupo={grupo}
            abierto={abiertos[grupo.mes] ?? false}
            onToggle={() =>
              setAbiertos((prev) => ({
                ...prev,
                [grupo.mes]: !(prev[grupo.mes] ?? false),
              }))
            }
          />
        ))}
      </div>
    </div>
  );
}

function Metric({
  etiqueta,
  valor,
  detalle,
}: {
  etiqueta: string;
  valor: number | undefined;
  detalle: string;
}) {
  return (
    <div className="rounded-2xl border border-white/70 bg-white/40 px-4 py-3 text-right shadow-sm">
      <p className="text-[10px] font-medium uppercase tracking-wider text-ink/45">
        {etiqueta}
      </p>
      <p className="font-display text-2xl leading-none text-ink tabular-nums">
        {valor ?? EM_DASH}
      </p>
      <p className="mt-0.5 text-[11px] text-ink/50">{detalle}</p>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs transition ${
        active
          ? "bg-white font-medium text-teal shadow-sm ring-1 ring-white/80"
          : "bg-white/25 text-ink/60 hover:bg-white/45 hover:text-ink/80"
      }`}
    >
      {children}
    </button>
  );
}

function GrupoMes({
  grupo,
  abierto,
  onToggle,
}: {
  grupo: SeguimientoGrupoMes;
  abierto: boolean;
  onToggle: () => void;
}) {
  const resumenBanda = grupo.porBanda
    .slice(0, 3)
    .map(
      (b) =>
        `${BANDA_PRESUPUESTO_META[b.banda].corta} ${b.total}`,
    )
    .join(" · ");

  return (
    <section className="glass overflow-hidden rounded-glass">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-white/25 md:px-6"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span
            className={`shrink-0 text-teal transition-transform ${
              abierto ? "rotate-90" : ""
            }`}
            aria-hidden
          >
            ▸
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-lg leading-tight text-ink">
              {grupo.etiqueta}
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-ink/50">
              {grupo.total} cliente{grupo.total === 1 ? "" : "s"} ·{" "}
              {grupo.listosBot} con el bot completo
              {resumenBanda ? ` · ${resumenBanda}` : ""}
            </span>
          </span>
        </span>
      </button>

      {abierto ? (
        <ul className="divide-y divide-white/35 border-t border-white/40">
          {grupo.clientes.map((c) => (
            <ClienteRow key={c.clienteId} cliente={c} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ClienteRow({ cliente: c }: { cliente: SeguimientoCliente }) {
  const nombre = displayName(c.nombre);
  const evento = c.fechaEvento ? fechaCorta(c.fechaEvento) : null;
  const cuando = c.ultimaRespuestaEn
    ? formatRelativo(c.ultimaRespuestaEn)
    : null;
  const cuandoFull = c.ultimaRespuestaEn
    ? formatWhen(c.ultimaRespuestaEn)
    : "";

  return (
    <li
      className={`transition hover:bg-white/25 ${
        c.estancado ? "bg-amber-50/30" : ""
      }`}
    >
      <div className="flex flex-col gap-3 px-5 py-4 md:px-6 lg:flex-row lg:items-start lg:gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link
              href={`/crm/${c.clienteId}`}
              className="min-w-0 truncate text-sm font-semibold text-ink transition hover:text-teal"
            >
              {nombre}
            </Link>
            <PresupuestoChip cliente={c} />
            {evento ? (
              <span className="shrink-0 rounded-full bg-white/55 px-2 py-0.5 text-[10px] text-ink/55 ring-1 ring-white/70">
                {evento}
              </span>
            ) : null}
            {c.estancado ? (
              <span className="shrink-0 rounded-full bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 ring-1 ring-amber-200/80">
                Estancado
              </span>
            ) : null}
          </div>

          <p className="mt-1 truncate text-xs text-ink/50">
            {[c.telefono, c.canalOrigen, c.siguienteAccion]
              .filter(Boolean)
              .join(" · ")}
          </p>

          <LineaPasos progreso={c.progresoBot} />
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end">
          <span className="text-xs text-ink/45 tabular-nums">
            {cuando ? (
              <time dateTime={c.ultimaRespuestaEn ?? undefined} title={cuandoFull}>
                Respondió {cuando}
              </time>
            ) : (
              "Sin respuesta"
            )}
          </span>
          {c.ventanaWhatsAppAbierta ? (
            <Link
              href={`/bandeja?c=${c.clienteId}`}
              className="rounded-xl bg-teal px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-teal-dark"
            >
              Escribir
            </Link>
          ) : (
            <span className="flex flex-col items-start gap-1 lg:items-end">
              <Link
                href={`/bandeja?c=${c.clienteId}`}
                className="rounded-xl border border-white/70 bg-white/40 px-3 py-1.5 text-xs font-medium text-ink/70 transition hover:bg-white/60"
              >
                Escribir
              </Link>
              <span
                className="text-[10px] leading-snug text-amber-900/80"
                title="Pasaron más de 24 h desde su último mensaje: WhatsApp exige plantilla."
              >
                Ventana de 24 h cerrada
              </span>
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

function PresupuestoChip({ cliente }: { cliente: SeguimientoCliente }) {
  const { presupuesto } = cliente;
  const tono =
    presupuesto.banda === "sin_dato" || presupuesto.banda === "por_definir"
      ? "bg-white/55 text-ink/55 ring-white/70"
      : presupuesto.banda === "fuera_piso"
        ? "bg-red-50 text-red-800 ring-red-100"
        : "bg-teal/10 text-teal ring-teal/15";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${tono}`}
      title={presupuesto.etiqueta ?? "Sin presupuesto capturado"}
    >
      {presupuesto.etiqueta ?? BANDA_PRESUPUESTO_META[presupuesto.banda].corta}
    </span>
  );
}

function LineaPasos({ progreso }: { progreso: SeguimientoProgreso }) {
  const pct =
    progreso.total > 0 ? Math.round((progreso.completos / progreso.total) * 100) : 0;
  const texto =
    progreso.falta.length === 0
      ? "Bot completo"
      : `Falta ${progreso.falta.join(", ")}`;
  const color = progreso.completa
    ? "bg-teal"
    : progreso.completos === 0
      ? "bg-ink/25"
      : "bg-teal/50";

  return (
    <div className="mt-2 max-w-sm">
      <div className="flex items-center justify-between gap-2 text-[10px] text-ink/45">
        <span className="tabular-nums">
          {progreso.completos}/{progreso.total} pasos
        </span>
        <span className={progreso.completa ? "text-teal" : ""}>{texto}</span>
      </div>
      <div
        className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-ink/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progreso.total}
        aria-valuenow={progreso.completos}
        aria-label={texto}
      >
        <span
          className={`block h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
