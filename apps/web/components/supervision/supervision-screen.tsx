"use client";

import { AsignarLead } from "@/components/bandeja/asignar-lead";
import { displayName } from "@/components/crm/labels";
import { reenviarAvisoAsesor } from "@/lib/crm-api";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/http";
import {
  listarSupervision,
  type SupervisionQuery,
} from "@/lib/supervision-api";
import { usePanelRealtime } from "@/lib/use-panel-realtime";
import {
  ETAPA_COTIZACION_LABEL,
  ETAPAS_COTIZACION_SUPERVISION,
  MOTIVO_CALIENTE,
  MOTIVO_CALIENTE_LABEL,
  RANGO_ESPERA_HUMANA,
  RANGO_ESPERA_HUMANA_LABEL,
  SEGMENTO_SUPERVISION,
  SEGMENTO_SUPERVISION_LABEL,
  ULTIMO_AUTOR_SUPERVISION_LABEL,
  VENTANA_WHATSAPP_FILTRO,
  formatEsperaHumana,
  puedeVerSupervision,
  type MotivoCaliente,
  type RangoEsperaHumana,
  type SegmentoSupervision,
  type SupervisionCliente,
  type SupervisionEjecutivo,
  type SupervisionGrupo,
  type SupervisionKpis,
  type SupervisionResponse,
  type UrgenciaEspera,
  type VentanaWhatsAppFiltro,
} from "@tres-cielos/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const EM_DASH = "\u2014";

const KPI_TO_PARAMS: Record<
  keyof SupervisionKpis,
  Partial<Pick<SupervisionQuery, "segmento" | "espera">>
> = {
  calientesEsperando: { segmento: "calientes" },
  vencidos24h: { segmento: "vencidos" },
  porVencer: { segmento: "abiertos", espera: "12_24" },
  sinDueno: { segmento: "sin_dueno" },
};

export function SupervisionScreen() {
  const { user, loading: authLoading } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<SupervisionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qDraft, setQDraft] = useState(params.get("q") ?? "");
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [accionId, setAccionId] = useState<string | null>(null);
  const [accionError, setAccionError] = useState<{
    id: string;
    mensaje: string;
  } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !puedeVerSupervision(user.rol)) {
      router.replace("/bandeja");
    }
  }, [authLoading, user, router]);

  const query = useMemo<SupervisionQuery>(
    () => ({
      segmento: asSegmento(params.get("segmento")) ?? "calientes",
      asesorId: params.get("asesorId") || undefined,
      motivo: asMotivo(params.get("motivo")),
      etapa: params.get("etapa") || undefined,
      espera: asEspera(params.get("espera")),
      ventana: asVentana(params.get("ventana")),
      q: params.get("q") || undefined,
    }),
    [params],
  );

  const setParams = useCallback(
    (patch: Record<string, string | null>, replaceAll = false) => {
      const search = replaceAll
        ? new URLSearchParams()
        : new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (!value) search.delete(key);
        else search.set(key, value);
      }
      const qs = search.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      setError(null);
      if (!opts?.silent) setLoading(true);
      try {
        const res = await listarSupervision(query);
        setData(res);
        setAbiertos((prev) => {
          const next = { ...prev };
          for (const grupo of res.data.grupos) {
            const key = grupoKey(grupo);
            if (next[key] === undefined) next[key] = true;
          }
          return next;
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          router.replace("/bandeja");
          return;
        }
        setError(
          e instanceof ApiError
            ? e.message
            : "No se pudo cargar la supervisión",
        );
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [query, router],
  );

  useEffect(() => {
    if (authLoading || !user || !puedeVerSupervision(user.rol)) return;
    void load();
  }, [authLoading, user, load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = qDraft.trim();
      if ((query.q ?? "") === next) return;
      setParams({ q: next || null });
    }, 280);
    return () => clearTimeout(timer);
  }, [qDraft, query.q, setParams]);

  usePanelRealtime({
    enabled: Boolean(user && puedeVerSupervision(user.rol)),
    onEvent: (event) => {
      if (event.type === "bandeja") void load({ silent: true });
    },
  });

  if (authLoading || !user || !puedeVerSupervision(user.rol)) {
    return (
      <p className="px-6 py-10 text-sm text-ink/50">Cargando supervisión…</p>
    );
  }

  const kpis = data?.data.kpis;
  const ejecutivos = data?.data.ejecutivos ?? [];
  const grupos = data?.data.grupos ?? [];
  const kpiActivo = kpiSeleccionado(query);

  async function presionar(fila: SupervisionCliente) {
    setAccionId(fila.clienteId);
    setAccionError(null);
    setAviso(null);
    try {
      await reenviarAvisoAsesor(fila.oportunidadId);
      setAviso(`Se presionó a ${fila.asesorNombre ?? "el asesor"}`);
      await load({ silent: true });
    } catch (e) {
      setAccionError({
        id: fila.clienteId,
        mensaje: mensajeApi(e, "No se pudo presionar al asesor"),
      });
    } finally {
      setAccionId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6 lg:px-8">
      <section className="glass-strong relative overflow-hidden rounded-glass px-5 py-5 md:px-6">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-40 w-40 rounded-full bg-teal/10 blur-3xl"
          aria-hidden
        />
        <div className="relative space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal">
                Cierre
              </p>
              <h1 className="font-display text-3xl leading-tight text-ink">
                Supervisión
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink/55">
                Clientes calientes que esperan a un humano, en horas corridas.
                Entra, reasigna o presiona al asesor antes de las 24 h.
              </p>
            </div>
            {aviso ? (
              <p className="rounded-full bg-teal/10 px-3 py-1 text-xs font-medium text-teal">
                {aviso}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {(
              [
                ["calientesEsperando", "Calientes esperando", "teal"],
                ["vencidos24h", "Sin respuesta > 24 h", "rojo"],
                ["porVencer", "Por vencer (12–24 h)", "ambar"],
                ["sinDueno", "Sin dueño", "ink"],
              ] as const
            ).map(([id, etiqueta, tono]) => (
              <KpiCard
                key={id}
                etiqueta={etiqueta}
                valor={kpis?.[id]}
                activo={kpiActivo === id}
                tono={tono}
                onClick={() =>
                  setParams({
                    segmento: KPI_TO_PARAMS[id].segmento ?? null,
                    espera: KPI_TO_PARAMS[id].espera ?? null,
                  })
                }
              />
            ))}
          </div>
        </div>
      </section>

      {ejecutivos.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {ejecutivos.map((ejecutivo) => (
            <EjecutivoCard
              key={ejecutivo.asesorId ?? "sin"}
              ejecutivo={ejecutivo}
              activo={query.asesorId === ejecutivo.asesorId}
              onClick={() =>
                setParams({
                  asesorId:
                    query.asesorId === ejecutivo.asesorId
                      ? null
                      : ejecutivo.asesorId,
                })
              }
            />
          ))}
        </div>
      ) : null}

      <div className="glass flex flex-col gap-2 rounded-glass px-3 py-2.5 md:flex-row md:flex-wrap md:items-center">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SEGMENTO_SUPERVISION.map((id) => (
            <Chip
              key={id}
              active={query.segmento === id}
              onClick={() => setParams({ segmento: id, espera: null })}
            >
              {SEGMENTO_SUPERVISION_LABEL[id]}
            </Chip>
          ))}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Select
            ariaLabel="Ejecutivo"
            value={query.asesorId ?? ""}
            onChange={(v) => setParams({ asesorId: v || null })}
          >
            <option value="">Ejecutivo</option>
            <option value="sin_dueno">Sin dueño</option>
            {ejecutivos.map((e) => (
              <option key={e.asesorId ?? "x"} value={e.asesorId ?? ""}>
                {e.nombre}
              </option>
            ))}
          </Select>
          <Select
            ariaLabel="Motivo caliente"
            value={query.motivo ?? ""}
            onChange={(v) => setParams({ motivo: v || null })}
          >
            <option value="">Motivo</option>
            {MOTIVO_CALIENTE.map((id) => (
              <option key={id} value={id}>
                {MOTIVO_CALIENTE_LABEL[id]}
              </option>
            ))}
          </Select>
          <Select
            ariaLabel="Etapa comercial"
            value={query.etapa ?? ""}
            onChange={(v) => setParams({ etapa: v || null })}
          >
            <option value="">Etapa</option>
            {ETAPAS_COTIZACION_SUPERVISION.map((id) => (
              <option key={id} value={id}>
                {ETAPA_COTIZACION_LABEL[id]}
              </option>
            ))}
          </Select>
          <Select
            ariaLabel="Espera humana"
            value={query.espera ?? ""}
            onChange={(v) => setParams({ espera: v || null })}
          >
            <option value="">Espera</option>
            {RANGO_ESPERA_HUMANA.map((id) => (
              <option key={id} value={id}>
                {RANGO_ESPERA_HUMANA_LABEL[id]}
              </option>
            ))}
          </Select>
          <Select
            ariaLabel="Ventana de WhatsApp"
            value={query.ventana ?? ""}
            onChange={(v) => setParams({ ventana: v || null })}
          >
            <option value="">Ventana WA</option>
            {VENTANA_WHATSAPP_FILTRO.map((id) => (
              <option key={id} value={id}>
                {id === "abierta" ? "Abierta" : "Cerrada"}
              </option>
            ))}
          </Select>
          <input
            className="glass-input-sm w-40 sm:w-52"
            placeholder="Cliente o teléfono"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            aria-label="Buscar cliente o teléfono"
          />
        </div>
      </div>

      {error ? (
        <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <p className="px-1 text-sm text-ink/45">Cargando filas…</p>
      ) : grupos.length === 0 ? (
        <p className="glass rounded-glass px-5 py-8 text-center text-sm text-ink/50">
          Nadie en este recorte. Cambia el segmento o los filtros.
        </p>
      ) : (
        <div className="space-y-2">
          {grupos.map((grupo) => {
            const key = grupoKey(grupo);
            return (
              <GrupoEjecutivo
                key={key}
                grupo={grupo}
                abierto={abiertos[key] !== false}
                onToggle={() =>
                  setAbiertos((prev) => {
                    const abierto = prev[key] !== false;
                    return { ...prev, [key]: !abierto };
                  })
                }
                accionId={accionId}
                accionError={accionError}
                onPresionar={presionar}
                onReasignado={(mensaje) => {
                  setAviso(mensaje);
                  void load({ silent: true });
                }}
              />
            );
          })}
        </div>
      )}

      {data?.meta.truncado ? (
        <p className="text-[11px] text-ink/40">
          Recorte en {data.meta.totalAbiertos} abiertos. Afina filtros si falta alguien.
        </p>
      ) : null}
    </div>
  );
}

function GrupoEjecutivo({
  grupo,
  abierto,
  onToggle,
  accionId,
  accionError,
  onPresionar,
  onReasignado,
}: {
  grupo: SupervisionGrupo;
  abierto: boolean;
  onToggle: () => void;
  accionId: string | null;
  accionError: { id: string; mensaje: string } | null;
  onPresionar: (fila: SupervisionCliente) => void;
  onReasignado: (mensaje: string) => void;
}) {
  const espera = formatEsperaHumana(grupo.esperaMasAntiguaMs);
  return (
    <section className="glass overflow-hidden rounded-glass">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/30"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className={`shrink-0 text-teal transition-transform ${abierto ? "rotate-90" : ""}`}
            aria-hidden
          >
            ▸
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ink">
              {grupo.nombre}
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-ink/50">
              {grupo.total} · {grupo.calientesEsperando} esperando ·{" "}
              {grupo.vencidos24h} vencidos
              {grupo.esperaMasAntiguaMs != null ? ` · máx ${espera}` : ""}
            </span>
          </span>
        </span>
      </button>
      {abierto ? (
        <ul className="divide-y divide-white/35 border-t border-white/40">
          {grupo.clientes.map((c) => (
            <FilaCliente
              key={c.clienteId}
              cliente={c}
              busy={accionId === c.clienteId}
              error={accionError?.id === c.clienteId ? accionError.mensaje : null}
              onPresionar={() => onPresionar(c)}
              onReasignado={onReasignado}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function FilaCliente({
  cliente: c,
  busy,
  error,
  onPresionar,
  onReasignado,
}: {
  cliente: SupervisionCliente;
  busy: boolean;
  error: string | null;
  onPresionar: () => void;
  onReasignado: (mensaje: string) => void;
}) {
  const nombre = displayName(c.nombre);
  const espera = formatEsperaHumana(c.esperaMs);
  const presionado = c.presionadoEn
    ? `Presionado hace ${formatEsperaHumana(Date.now() - new Date(c.presionadoEn).getTime())}`
    : null;
  const autor = c.ultimoAutor
    ? ULTIMO_AUTOR_SUPERVISION_LABEL[c.ultimoAutor]
    : null;

  return (
    <li className="group relative">
      <div
        className="absolute inset-y-0 left-0 w-1"
        style={{ background: colorUrgencia(c.urgencia) }}
        aria-hidden
      />
      <div className="flex flex-col gap-2 py-2.5 pl-4 pr-3 sm:flex-row sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-ink">
              {nombre}
            </span>
            {c.telefono ? (
              <span className="truncate text-[11px] tabular-nums text-ink/45">
                {c.telefono}
              </span>
            ) : null}
            {c.motivoPrincipal ? (
              <span className="rounded-full bg-teal/10 px-2 py-0.5 text-[10px] font-medium text-teal">
                {MOTIVO_CALIENTE_LABEL[c.motivoPrincipal]}
              </span>
            ) : null}
            <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-medium text-ink/70 ring-1 ring-white/80">
              {c.etapaLabel}
            </span>
            {c.atorado ? (
              <span className="rounded-full bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                Atorado
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink/50">
            <span className="tabular-nums font-medium text-ink/70">{espera}</span>
            {autor ? <span>Último: {autor}</span> : null}
            {presionado ? <span>{presionado}</span> : null}
            {!c.ventanaWhatsAppAbierta ? (
              <span className="font-medium text-amber-900/90">
                Ventana WhatsApp cerrada
              </span>
            ) : null}
          </p>
          {error ? <p className="mt-1 text-[11px] text-red-800">{error}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          {c.conversacionId || c.clienteId ? (
            <Link
              href={`/bandeja?c=${c.clienteId}`}
              className="rounded-lg bg-teal px-2.5 py-1 text-[11px] font-medium text-white shadow-sm transition hover:bg-teal-dark"
            >
              Entrar
            </Link>
          ) : null}
          <AsignarLead
            clienteId={c.clienteId}
            oportunidadId={c.oportunidadId}
            nombreCliente={nombre}
            duenoNombre={c.asesorNombre}
            triggerClassName="rounded-lg border border-white/70 bg-white/50 px-2.5 py-1 text-[11px] font-medium text-ink/70 transition hover:bg-white/80"
            onDone={onReasignado}
          >
            Reasignar
          </AsignarLead>
          <button
            type="button"
            disabled={busy || !c.asesorAsignadoId}
            onClick={onPresionar}
            className="rounded-lg border border-white/70 bg-white/50 px-2.5 py-1 text-[11px] font-medium text-ink/70 transition hover:bg-white/80 disabled:opacity-40"
          >
            {busy ? "…" : "Presionar"}
          </button>
          <Link
            href={`/crm/${c.clienteId}`}
            className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-ink/50 transition hover:bg-white/60 hover:text-ink"
          >
            Ver ficha
          </Link>
        </div>
      </div>
    </li>
  );
}

function KpiCard({
  etiqueta,
  valor,
  activo,
  tono,
  onClick,
}: {
  etiqueta: string;
  valor: number | undefined;
  activo: boolean;
  tono: "teal" | "rojo" | "ambar" | "ink";
  onClick: () => void;
}) {
  const ring =
    tono === "rojo"
      ? "ring-red-200"
      : tono === "ambar"
        ? "ring-amber-200"
        : tono === "ink"
          ? "ring-ink/15"
          : "ring-teal/25";
  const num =
    tono === "rojo"
      ? "text-red-800"
      : tono === "ambar"
        ? "text-amber-900"
        : tono === "ink"
          ? "text-ink"
          : "text-teal";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl bg-white/55 px-3 py-3 text-left ring-1 transition hover:bg-white/80 ${
        activo ? `shadow-sm ring-2 ${ring}` : "ring-white/80"
      }`}
    >
      <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
        {etiqueta}
      </span>
      <span className={`mt-1 block font-display text-2xl tabular-nums leading-none ${num}`}>
        {valor ?? EM_DASH}
      </span>
    </button>
  );
}

function EjecutivoCard({
  ejecutivo,
  activo,
  onClick,
}: {
  ejecutivo: SupervisionEjecutivo;
  activo: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-44 shrink-0 rounded-2xl bg-white/55 px-3 py-2.5 text-left ring-1 transition hover:bg-white/80 ${
        activo ? "ring-2 ring-teal/30 shadow-sm" : "ring-white/80"
      }`}
    >
      <p className="truncate text-xs font-semibold text-ink">{ejecutivo.nombre}</p>
      <p className="mt-1 text-[10px] leading-snug text-ink/50">
        {ejecutivo.calientesEsperando} esperando · {ejecutivo.vencidos24h} vencidos
      </p>
      <p className="mt-0.5 text-[10px] tabular-nums text-ink/45">
        {ejecutivo.esperaMasAntiguaMs != null
          ? `Máx ${formatEsperaHumana(ejecutivo.esperaMasAntiguaMs)}`
          : "Sin espera"}
      </p>
    </button>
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
      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] transition ${
        active
          ? "bg-white font-medium text-teal shadow-sm"
          : "text-ink/55 hover:bg-white/70 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function Select({
  value,
  onChange,
  ariaLabel,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <select
      aria-label={ariaLabel}
      className="glass-input-sm w-auto max-w-[9.5rem]"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
}

function grupoKey(grupo: SupervisionGrupo): string {
  return grupo.asesorId ?? "sin_dueno";
}

function colorUrgencia(urgencia: UrgenciaEspera): string {
  switch (urgencia) {
    case "vencida":
      return "#b42318";
    case "por_vencer":
      return "#d97706";
    case "media":
      return "#f5c451";
    case "ok":
      return "#0f8a8a";
    default:
      return "rgba(26,39,64,0.18)";
  }
}

function kpiSeleccionado(query: SupervisionQuery): keyof SupervisionKpis | null {
  for (const [key, target] of Object.entries(KPI_TO_PARAMS) as Array<
    [keyof SupervisionKpis, (typeof KPI_TO_PARAMS)[keyof SupervisionKpis]]
  >) {
    const segmentoOk = (query.segmento ?? "calientes") === (target.segmento ?? "calientes");
    const esperaOk = (query.espera ?? undefined) === target.espera;
    if (segmentoOk && esperaOk) return key;
  }
  return null;
}

function asSegmento(value: string | null): SegmentoSupervision | undefined {
  return SEGMENTO_SUPERVISION.includes(value as SegmentoSupervision)
    ? (value as SegmentoSupervision)
    : undefined;
}

function asMotivo(value: string | null): MotivoCaliente | undefined {
  return MOTIVO_CALIENTE.includes(value as MotivoCaliente)
    ? (value as MotivoCaliente)
    : undefined;
}

function asEspera(value: string | null): RangoEsperaHumana | undefined {
  return RANGO_ESPERA_HUMANA.includes(value as RangoEsperaHumana)
    ? (value as RangoEsperaHumana)
    : undefined;
}

function asVentana(value: string | null): VentanaWhatsAppFiltro | undefined {
  return VENTANA_WHATSAPP_FILTRO.includes(value as VentanaWhatsAppFiltro)
    ? (value as VentanaWhatsAppFiltro)
    : undefined;
}

const AVISO_ERROR: Record<string, string> = {
  SIN_ASESOR: "Este expediente no tiene asesor",
  AVISO_NO_DISPONIBLE: "El aviso por correo no está disponible",
  OPORTUNIDAD_NOT_FOUND: "No hay oportunidad para presionar",
};

function mensajeApi(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  try {
    const body = JSON.parse(error.message) as { message?: string | string[] };
    const crudo = Array.isArray(body.message) ? body.message[0] : body.message;
    if (typeof crudo === "string" && crudo.trim()) {
      return AVISO_ERROR[crudo] ?? crudo;
    }
  } catch {
    /* el cuerpo no es JSON */
  }
  return error.message || fallback;
}
