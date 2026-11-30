"use client";

import { useAsignarLead } from "@/components/bandeja/use-asignar-lead";
import type { CandidatoAsignacion } from "@tres-cielos/shared";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const DESCARTE_LABEL: Record<string, string> = {
  excluido: "Excluido",
  no_disponible: "No disponible",
  fuera_de_horario: "Fuera de horario",
  tope_sin_contactar: "Tope de sin contactar",
  tope_abiertas: "Tope de abiertas",
  tope_dia: "Tope del día",
  sin_especialidad: "Sin especialidad",
};

type Props = {
  clienteId: string;
  oportunidadId?: string | null;
  nombreCliente: string;
  /** Dueño actual para el encabezado; el detalle fresco llega del API. */
  duenoNombre?: string | null;
  /** Contenido del disparador; si falta, es un botón "Asignar". */
  children?: ReactNode;
  triggerClassName?: string;
  onDone?: (mensaje: string) => void;
};

export function AsignarLead({
  clienteId,
  oportunidadId,
  nombreCliente,
  duenoNombre,
  children,
  triggerClassName,
  onDone,
}: Props) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [motivo, setMotivo] = useState("");
  const [motivoAbierto, setMotivoAbierto] = useState(false);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const idPanel = useId();
  const [posicion, setPosicion] = useState<CSSProperties>({});
  const [montado, setMontado] = useState(false);

  useEffect(() => setMontado(true), []);

  const {
    candidatos,
    asignar,
    soltar,
    errorCandidatos,
    errorAsignar,
    errorSoltar,
  } = useAsignarLead({ clienteId, oportunidadId, enabled: abierto });


  /**
   * La lista vive en una columna angosta, con scroll y con `backdrop-filter`,
   * así que el panel se monta en el body y se ancla al viewport. Se elige el
   * lado con más espacio y se limita por ese espacio, no por el alto actual:
   * el contenido (lista de asesores) llega después de la primera medición.
   */
  const reposicionar = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const t = trigger.getBoundingClientRect();
    const margen = 12;
    const holgura = 6;
    const ancho = Math.min(336, window.innerWidth - margen * 2);
    const left = Math.max(margen, Math.min(t.right - ancho, window.innerWidth - ancho - margen));
    const abajo = window.innerHeight - t.bottom - holgura - margen;
    const arriba = t.top - holgura - margen;
    const base = { position: "fixed" as const, left, width: ancho, zIndex: 60 };
    if (abajo >= arriba) {
      setPosicion({ ...base, top: t.bottom + holgura, maxHeight: Math.max(abajo, 240) });
    } else {
      setPosicion({
        ...base,
        bottom: Math.max(margen, window.innerHeight - t.top + holgura),
        maxHeight: Math.max(arriba, 240),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!abierto) return;
    reposicionar();
    const panel = panelRef.current;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reposicionar);
    if (panel && observer) observer.observe(panel);
    window.addEventListener("resize", reposicionar);
    window.addEventListener("scroll", reposicionar, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", reposicionar);
      window.removeEventListener("scroll", reposicionar, true);
    };
  }, [abierto, reposicionar, candidatos.data]);

  const cerrar = useCallback(() => {
    setAbierto(false);
    setSeleccion(null);
    setMotivo("");
    setMotivoAbierto(false);
    setBusqueda("");
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!abierto) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        cerrar();
      }
    }
    function onPointer(e: PointerEvent) {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setAbierto(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [abierto, cerrar]);

  const data = candidatos.data;
  const lista = data?.candidatos ?? [];
  const filtrada = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((c) => c.nombre.toLowerCase().includes(q));
  }, [lista, busqueda]);
  const elegido = lista.find((c) => c.asesorId === seleccion) ?? null;
  const recomendado = lista.find((c) => c.esRecomendado) ?? null;
  const ocupado = asignar.isPending || soltar.isPending;
  const error = errorAsignar ?? errorSoltar;

  function elegir(c: CandidatoAsignacion) {
    if (!c.elegible || ocupado) return;
    setSeleccion(c.asesorId);
  }

  async function confirmar() {
    if (!seleccion) return;
    const nombre = elegido?.nombre ?? "el asesor";
    try {
      const res = await asignar.mutateAsync({
        asesorId: seleccion,
        motivo: motivo.trim() || undefined,
      });
      onDone?.(
        res.estado === "sin_cambios"
          ? `Ya estaba con ${nombre}.`
          : `Asignado a ${res.asesorNombre ?? nombre}.`,
      );
      cerrar();
    } catch {
      /* el hook expone errorAsignar */
    }
  }

  async function quitar() {
    try {
      const res = await soltar.mutateAsync(undefined);
      onDone?.(
        res.estado === "liberado" ? "Lead sin asesor." : "El lead ya no tenía dueño.",
      );
      cerrar();
    } catch {
      /* el hook expone errorSoltar */
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-controls={abierto ? idPanel : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setAbierto((v) => !v);
        }}
        className={triggerClassName}
      >
        {children ?? "Asignar"}
      </button>

      {abierto && montado
        ? createPortal(
        <div
          ref={panelRef}
          id={idPanel}
          role="dialog"
          aria-label={`Asignar ${nombreCliente}`}
          style={posicion}
          onClick={(e) => e.stopPropagation()}
          className="z-50 flex flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/95 shadow-[0_18px_50px_rgba(26,39,64,0.16)] backdrop-blur-xl"
        >
          <header className="shrink-0 border-b border-ink/[0.06] px-3.5 pb-2.5 pt-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/40">
              Asignar lead
            </p>
            <p className="mt-0.5 truncate text-sm font-medium text-ink">
              {nombreCliente}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-ink/45">
              {data?.actual
                ? `Ahora: ${data.actual.nombre}`
                : duenoNombre
                  ? `Ahora: ${duenoNombre}`
                  : "Sin asesor asignado"}
            </p>
          </header>

          {candidatos.isLoading ? (
            <ListaSkeleton />
          ) : errorCandidatos ? (
            <p className="px-3.5 py-4 text-xs text-red-800">{errorCandidatos}</p>
          ) : lista.length === 0 ? (
            <p className="px-3.5 py-4 text-xs leading-relaxed text-ink/50">
              No hay asesores en la sede de este lead.
            </p>
          ) : (
            <>
              {recomendado && !seleccion ? (
                <div className="mx-2.5 mt-2.5 rounded-xl border border-teal/15 bg-teal/[0.06] px-2.5 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-teal/80">
                    Recomendado
                  </p>
                  <p className="mt-0.5 truncate text-xs font-medium text-ink">
                    {recomendado.nombre}
                  </p>
                  {data?.motivoRecomendacion ? (
                    <p className="text-[10.5px] leading-snug text-ink/50">
                      {data.motivoRecomendacion}
                    </p>
                  ) : null}
                </div>
              ) : data && !data.recomendadoId && data.motivoRecomendacion ? (
                <p className="mx-2.5 mt-2.5 rounded-xl bg-amber-50 px-2.5 py-2 text-[10.5px] leading-snug text-amber-900">
                  {data.motivoRecomendacion}
                </p>
              ) : null}

              {lista.length > 6 ? (
                <div className="px-2.5 pt-2.5">
                  <input
                    className="glass-input-sm"
                    placeholder="Buscar asesor"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    aria-label="Buscar asesor"
                  />
                </div>
              ) : null}

              <ul
                className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5"
                role="listbox"
                aria-label="Asesores"
              >
                {filtrada.map((c) => (
                  <FilaAsesor
                    key={c.asesorId}
                    candidato={c}
                    seleccionado={c.asesorId === seleccion}
                    onElegir={() => elegir(c)}
                  />
                ))}
                {filtrada.length === 0 ? (
                  <li className="px-2 py-3 text-center text-[11px] text-ink/40">
                    Ningún asesor con ese nombre.
                  </li>
                ) : null}
              </ul>

              <div className="shrink-0 border-t border-ink/[0.06] px-2.5 py-2">
                {motivoAbierto ? (
                  <input
                    className="glass-input-sm mb-2"
                    placeholder="Motivo (opcional)"
                    maxLength={280}
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    aria-label="Motivo de la asignación"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setMotivoAbierto(true)}
                    className="mb-1.5 text-[11px] text-teal/80 underline-offset-2 hover:underline"
                  >
                    Añadir nota
                  </button>
                )}

                {error ? (
                  <p className="mb-2 text-[11px] text-red-800" role="alert">
                    {error}
                  </p>
                ) : null}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!seleccion || ocupado}
                    onClick={() => void confirmar()}
                    className="btn-teal min-w-0 flex-1 px-2.5 py-1.5 text-[11px]"
                  >
                    {asignar.isPending
                      ? "Asignando…"
                      : elegido
                        ? `Asignar a ${elegido.nombre}`
                        : "Elegir asesor"}
                  </button>
                  {data?.actual ? (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void quitar()}
                      className="shrink-0 rounded-xl px-2 py-1.5 text-[11px] text-red-800/80 transition hover:bg-red-50 disabled:opacity-40"
                    >
                      Quitar
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>,
            document.body,
          )
        : null}
    </>
  );
}

function FilaAsesor({
  candidato: c,
  seleccionado,
  onElegir,
}: {
  candidato: CandidatoAsignacion;
  seleccionado: boolean;
  onElegir: () => void;
}) {
  const razon = c.descarte ? (DESCARTE_LABEL[c.descarte] ?? c.descarte) : null;
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={seleccionado}
        aria-disabled={!c.elegible}
        disabled={!c.elegible}
        onClick={onElegir}
        className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition ${
          seleccionado
            ? "bg-teal/[0.08] ring-1 ring-inset ring-teal/25"
            : c.elegible
              ? "hover:bg-ink/[0.03]"
              : "opacity-55"
        }`}
      >
        <span
          className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal/10 text-[10px] font-semibold text-teal"
          aria-hidden
        >
          {iniciales(c.nombre)}
          <span
            className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-white ${
              !c.activo
                ? "bg-ink/25"
                : !c.dentroDeHorario
                  ? "bg-amber-400"
                  : c.disponible
                    ? "bg-teal"
                    : "bg-ink/30"
            }`}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-ink">
              {c.nombre}
            </span>
            {c.esActual ? (
              <span className="shrink-0 rounded-full bg-ink/[0.06] px-1.5 text-[9px] font-medium uppercase tracking-wide text-ink/55">
                Actual
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-[10px] text-ink/45">
            <span className="tabular-nums">
              {c.abiertas} abiertas · {c.sinContactar} sin contactar
            </span>
            {c.fueraDeSla > 0 ? (
              <span className="shrink-0 text-red-700">· {c.fueraDeSla} SLA</span>
            ) : null}
          </span>
          {razon ? (
            <span className="mt-0.5 block truncate text-[10px] text-amber-800/90">
              {razon}
            </span>
          ) : c.especialidades.length > 0 ? (
            <span className="mt-0.5 block truncate text-[10px] text-ink/35">
              {c.especialidades.join(" · ")}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

function ListaSkeleton() {
  return (
    <ul className="space-y-1 px-2.5 py-2.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex items-center gap-2 py-1">
          <span className="skeleton h-7 w-7 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-1">
            <span className="skeleton block h-2.5 w-1/2 rounded-full" />
            <span className="skeleton block h-2 w-3/4 rounded-full" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0]!.slice(0, 2).toUpperCase();
  return `${partes[0]![0] ?? ""}${partes[partes.length - 1]![0] ?? ""}`.toUpperCase();
}
