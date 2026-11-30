"use client";

import { AsignarLead } from "@/components/bandeja/asignar-lead";
import {
  TIPO_HECHO_LABEL,
  displayName,
  formatWhen,
} from "@/components/crm/labels";
import type {
  ClienteDetail,
  ConversacionResumenDto,
  HistorialItemDto,
  PrioridadHilo,
  TipoInteraccion,
} from "@tres-cielos/shared";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

const HECHOS = new Set<string>([
  "toma_control",
  "handoff",
  "cambio_etapa",
  "cambio_visita",
  "propuesta_enviada",
  "brief_actualizado",
  "cambio_estado_atencion",
]);

type Props = {
  cliente: ClienteDetail | null;
  items: HistorialItemDto[];
  loading: boolean;
  userId?: string;
  /** Coordinador/admin: muestra dueño y permite reasignar desde el hilo. */
  puedeAsignar?: boolean;
  onAsignado?: (mensaje: string) => void;
  onBack: () => void;
  onDatos: () => void;
  onTomar: () => void;
  onDevolver: () => void;
  busy: boolean;
  composer: ReactNode;
};

export function Hilo({
  cliente,
  items,
  loading,
  userId,
  puedeAsignar = false,
  onAsignado,
  onBack,
  onDatos,
  onTomar,
  onDevolver,
  busy,
  composer,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const conv = cliente?.conversaciones[0] ?? null;

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [items, cliente?.id]);

  if (!cliente) {
    return (
      <section className="glass flex h-full min-h-0 flex-col items-center justify-center rounded-glass px-6 text-center text-sm text-ink/45">
        {loading ? "Cargando hilo…" : "Elige un cliente para ver el hilo y responder."}
      </section>
    );
  }

  const estado = estadoDe(conv, userId);
  const visible = items.filter(
    (item) => item.kind === "mensaje" || HECHOS.has(item.tipo),
  );
  const puedeTomar = conv != null && conv.estadoBot !== "humano" && !ajeno(conv, userId);
  const puedeDevolver =
    conv != null && conv.estadoBot === "humano" && !ajeno(conv, userId);
  const senal = cliente.prioridad ? senalDe(cliente.prioridad) : null;
  const nombreCliente = displayName(cliente.nombre);

  return (
    <section className="glass flex h-full min-h-0 flex-col overflow-hidden rounded-glass">
      <header className="border-b border-white/50 px-3 py-2.5">
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 rounded-lg px-2 py-1 text-xs text-teal lg:hidden"
          >
            ‹
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate font-display text-lg leading-tight text-ink">
                {nombreCliente}
              </h2>
              {senal ? (
                <span
                  title={cliente.prioridad?.motivo}
                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide ring-1 ${senal.badge}`}
                >
                  {senal.etiqueta}
                </span>
              ) : null}
            </div>
            <p className="truncate text-[11px] text-ink/50">
              {cliente.telefono ?? "sin teléfono"}
              {conv?.canal ? ` · ${conv.canal}` : ""}
            </p>
            <p className={`mt-0.5 text-[11px] ${estado.clase}`}>{estado.label}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <button
              type="button"
              onClick={onDatos}
              className="rounded-lg px-2 py-1 text-[11px] text-teal xl:hidden"
            >
              Datos
            </button>
            {puedeTomar ? (
              <button
                type="button"
                disabled={busy}
                onClick={onTomar}
                className="rounded-lg border border-teal/30 px-2 py-1 text-[11px] text-teal disabled:opacity-40"
              >
                Silenciar bot
              </button>
            ) : null}
            {puedeDevolver ? (
              <button
                type="button"
                disabled={busy}
                onClick={onDevolver}
                className="rounded-lg px-2 py-1 text-[11px] text-ink/50 disabled:opacity-40"
              >
                Devolver al bot
              </button>
            ) : null}
          </div>
        </div>

        {puedeAsignar ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-medium uppercase tracking-wide text-ink/35">
              Dueño
            </span>
            <AsignarLead
              clienteId={cliente.id}
              oportunidadId={cliente.oportunidadId}
              nombreCliente={nombreCliente}
              duenoNombre={cliente.asesorAsignadoNombre ?? null}
              align="left"
              onDone={onAsignado}
              triggerClassName="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-medium text-ink/70 ring-1 ring-white/80 transition hover:bg-white hover:text-teal"
            >
              {cliente.asesorAsignadoNombre ?? "Sin asignar"}
              <span className="ml-1 text-[10px] text-teal">
                {cliente.asesorAsignadoNombre ? "Cambiar" : "Asignar"}
              </span>
            </AsignarLead>
          </div>
        ) : null}
      </header>
      <div ref={scroller} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {loading && visible.length === 0 ? (
          <p className="text-xs text-ink/40">Cargando hilo…</p>
        ) : null}
        {!loading && visible.length === 0 ? (
          <p className="text-xs text-ink/40">Todavía no hay mensajes.</p>
        ) : null}
        {visible.map((item) =>
          item.kind === "mensaje" ? (
            <Burbuja key={item.id} item={item} />
          ) : (
            <p key={item.id} className="py-0.5 text-center text-[11px] text-ink/40">
              {TIPO_HECHO_LABEL[item.tipo as TipoInteraccion] ?? item.tipo}
              {item.contenido ? ` · ${item.contenido}` : ""}
            </p>
          ),
        )}
      </div>
      {composer}
    </section>
  );
}

function Burbuja({ item }: { item: HistorialItemDto }) {
  const asesor = item.autorMensaje === "asesor" || item.actor === "asesor";
  const bot = !asesor && (item.autorMensaje === "bot" || item.actor === "bot");
  const propia = asesor || bot;
  const quien = asesor ? "Tú" : bot ? "Bot" : "Cliente";
  return (
    <div className={`flex ${propia ? "justify-end" : "justify-start"}`}>
      <div className="max-w-[85%]">
        <p className={`mb-0.5 text-[10px] text-ink/35 ${propia ? "text-right" : ""}`}>
          {quien}
          <span className="ml-1">{formatWhen(item.creadoEn)}</span>
        </p>
        <div
          className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-snug ${
            asesor
              ? "rounded-br-md bg-teal text-white"
              : bot
                ? "rounded-br-md border border-white/70 bg-white/35 text-ink/75"
                : "rounded-bl-md border border-white/70 bg-white/80 text-ink"
          }`}
        >
          {item.contenido ? <p>{item.contenido}</p> : null}
          {item.adjuntos.length > 0 ? (
            <ul className={`mt-1 space-y-1 ${asesor ? "text-white/90" : ""}`}>
              {item.adjuntos.map((adj, i) => (
                <li key={adj.id ?? `${item.id}-adj-${i}`}>
                  <AdjuntoBubble adj={adj} invertido={asesor} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AdjuntoBubble({
  adj,
  invertido,
}: {
  adj: HistorialItemDto["adjuntos"][number];
  invertido: boolean;
}) {
  const nombre = adj.nombreOriginal ?? adj.mimeType;
  const esImagen = adj.mimeType.startsWith("image/");
  const esVideo = adj.mimeType.startsWith("video/");
  if (adj.url && esImagen) {
    return (
      <a href={adj.url} target="_blank" rel="noopener noreferrer" className="block">
        <img
          src={adj.url}
          alt={nombre}
          className="max-h-48 rounded-lg object-cover"
        />
      </a>
    );
  }
  if (adj.url && esVideo) {
    return (
      <video
        src={adj.url}
        controls
        className="max-h-48 max-w-full rounded-lg"
        preload="metadata"
      />
    );
  }
  if (adj.url) {
    return (
      <a
        href={adj.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`text-xs underline ${invertido ? "text-white" : "text-teal"}`}
      >
        {nombre}
      </a>
    );
  }
  return <span className="text-xs opacity-80">{nombre}</span>;
}

function ajeno(conv: ConversacionResumenDto, userId?: string): boolean {
  return Boolean(conv.asesorLockId && userId && conv.asesorLockId !== userId);
}

function estadoDe(
  conv: ConversacionResumenDto | null,
  userId?: string,
): { label: string; clase: string } {
  if (!conv) return { label: "Sin hilo", clase: "text-ink/40" };
  if (ajeno(conv, userId)) {
    return { label: "Otro asesor", clase: "text-amber-800" };
  }
  if (conv.estadoBot === "humano") {
    return {
      label: conv.asesorLockId === userId ? "En atención · tú" : "En atención",
      clase: "text-teal",
    };
  }
  if (conv.estadoBot === "escalado") {
    const partes = ["Escalado"];
    if (conv.motivoHandoff) partes.push(conv.motivoHandoff.replaceAll("_", " "));
    const sla = slaDe(conv.slaVenceEn);
    if (sla) partes.push(sla);
    return { label: partes.join(" · "), clase: "text-red-800" };
  }
  return { label: "Bot activo", clase: "text-ink/45" };
}

function slaDe(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return "fuera de ventana";
  const min = Math.max(1, Math.round(ms / 60_000));
  return `${min} min`;
}

/**
 * El servidor decide la prioridad; aquí solo se elige el tono y, cuando hay
 * ventana de SLA, se cuenta hacia atrás para que el reloj no se congele.
 */
function senalDe(p: PrioridadHilo): { etiqueta: string; badge: string } {
  const etiqueta =
    p.slaEstado !== "sin_sla" && p.slaVenceEn ? etiquetaSla(p.slaVenceEn) : p.etiqueta;
  const badge =
    p.nivel === "critica"
      ? "bg-red-50 text-red-800 ring-red-100"
      : p.nivel === "alta"
        ? "bg-amber-50 text-amber-900 ring-amber-100"
        : p.nivel === "media"
          ? "bg-teal/[0.08] text-teal ring-teal/15"
          : "bg-white/70 text-ink/55 ring-white/80";
  return { etiqueta, badge };
}

function etiquetaSla(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return "SLA";
  if (ms <= 0) {
    const min = Math.max(1, Math.round(-ms / 60_000));
    return `SLA vencido ${min} min`;
  }
  return `SLA ${Math.max(1, Math.round(ms / 60_000))} min`;
}
