"use client";

import { HiloRow, HiloRowSkeleton, SeccionHilos } from "@/components/bandeja/hilo-row";
import { PanelEdgeToggle } from "@/components/bandeja/panel-edge-toggle";
import { COLA_LABEL } from "@/components/crm/labels";
import type {
  ClienteListItem,
  ColaCrm,
  ConteosBandeja,
  NivelPrioridad,
  OrdenBandeja,
} from "@tres-cielos/shared";
import { COLA_CRM } from "@tres-cielos/shared";
import { useMemo, type ReactNode } from "react";

type Props = {
  q: string;
  onQ: (value: string) => void;
  cola: string;
  onCola: (cola: string) => void;
  orden: OrdenBandeja;
  onOrden: (orden: OrdenBandeja) => void;
  rows: ClienteListItem[];
  total: number;
  conteos?: ConteosBandeja;
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Coordinador/admin ven la acción de asignar y el dueño de cada hilo. */
  puedeAsignar: boolean;
  onAsignado: (mensaje: string) => void;
  onCollapseBandeja?: () => void;
};

type Grupo = {
  id: string;
  titulo: string;
  filas: ClienteListItem[];
};

const GRUPOS: Array<{ id: string; titulo: string; niveles: NivelPrioridad[] }> = [
  { id: "urgentes", titulo: "Urgentes", niveles: ["critica"] },
  { id: "alta", titulo: "Atender ahora", niveles: ["alta"] },
  { id: "media", titulo: "Seguimiento", niveles: ["media"] },
  { id: "baja", titulo: "En reposo", niveles: ["baja"] },
  { id: "cerrada", titulo: "Cerrados", niveles: ["cerrada"] },
];

export function ListaHilos({
  q,
  onQ,
  cola,
  onCola,
  orden,
  onOrden,
  rows,
  total,
  conteos,
  loading,
  selectedId,
  onSelect,
  puedeAsignar,
  onAsignado,
  onCollapseBandeja,
}: Props) {
  const grupos = useMemo<Grupo[]>(() => {
    if (orden !== "prioridad") return [];
    const buckets = new Map<string, ClienteListItem[]>();
    for (const row of rows) {
      const nivel = row.prioridad?.nivel ?? "baja";
      const grupo = GRUPOS.find((g) => g.niveles.includes(nivel));
      const id = grupo?.id ?? "baja";
      const lista = buckets.get(id) ?? [];
      lista.push(row);
      buckets.set(id, lista);
    }
    return GRUPOS.map((g) => ({
      id: g.id,
      titulo: g.titulo,
      filas: buckets.get(g.id) ?? [],
    })).filter((g) => g.filas.length > 0);
  }, [rows, orden]);

  const enCargaInicial = loading && rows.length === 0;

  return (
    <section className="glass flex h-full min-h-0 flex-col overflow-hidden rounded-glass">
      <div className="space-y-2 border-b border-white/50 px-3 pb-2.5 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 className="font-display text-lg leading-none text-ink">Bandeja</h1>
            <span className="text-[11px] tabular-nums text-ink/40">
              {loading ? "\u00b7\u00b7\u00b7" : total}
            </span>
          </div>
          {onCollapseBandeja ? (
            <div className="hidden shrink-0 lg:block">
              <PanelEdgeToggle
                side="left"
                expanded
                onToggle={onCollapseBandeja}
                label="Ocultar bandeja"
              />
            </div>
          ) : null}
        </div>

        {conteos ? (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-tight text-ink/45">
            <Conteo activo={conteos.urgentes > 0} tono="red">
              {conteos.urgentes} urgentes
            </Conteo>
            <Sep />
            <Conteo activo={conteos.listos > 0} tono="amber">
              {conteos.listos} listos
            </Conteo>
            {puedeAsignar ? (
              <>
                <Sep />
                <Conteo activo={conteos.sinDueno > 0} tono="teal">
                  {conteos.sinDueno} sin dueño
                </Conteo>
              </>
            ) : null}
            <Sep />
            <span className="tabular-nums">{conteos.abiertos} abiertos</span>
          </p>
        ) : null}

        <input
          className="glass-input-sm"
          placeholder={"Buscar nombre o tel\u00e9fono"}
          value={q}
          onChange={(e) => onQ(e.target.value)}
          aria-label="Buscar clientes"
        />

        <div className="flex items-center gap-1.5">
          <div
            className="flex shrink-0 rounded-lg bg-white/35 p-0.5"
            role="group"
            aria-label="Orden de la bandeja"
          >
            <OrdenBtn active={orden === "prioridad"} onClick={() => onOrden("prioridad")}>
              Prioridad
            </OrdenBtn>
            <OrdenBtn active={orden === "recientes"} onClick={() => onOrden("recientes")}>
              Recientes
            </OrdenBtn>
          </div>
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Chip active={cola === ""} onClick={() => onCola("")}>
              Todos
            </Chip>
            {COLA_CRM.map((id) => (
              <Chip key={id} active={cola === id} onClick={() => onCola(id)}>
                {COLA_LABEL[id as ColaCrm]}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {enCargaInicial ? (
          <>
            <HiloRowSkeleton />
            <HiloRowSkeleton />
            <HiloRowSkeleton />
            <HiloRowSkeleton />
          </>
        ) : rows.length === 0 ? (
          <li className="px-4 py-10 text-center text-xs leading-relaxed text-ink/45">
            No hay clientes en esta cola.
            <br />
            <span className="text-ink/35">Prueba otra cola o ajusta la búsqueda.</span>
          </li>
        ) : orden === "prioridad" ? (
          grupos.map((grupo) => (
            <SeccionHilos key={grupo.id} titulo={grupo.titulo} count={grupo.filas.length}>
              {grupo.filas.map((row) => (
                <li key={row.id}>
                  <HiloRow
                    row={row}
                    active={row.id === selectedId}
                    onSelect={() => onSelect(row.id)}
                    puedeAsignar={puedeAsignar}
                    onAsignado={onAsignado}
                  />
                </li>
              ))}
            </SeccionHilos>
          ))
        ) : (
          rows.map((row) => (
            <li key={row.id}>
              <HiloRow
                row={row}
                active={row.id === selectedId}
                onSelect={() => onSelect(row.id)}
                puedeAsignar={puedeAsignar}
                onAsignado={onAsignado}
              />
            </li>
          ))
        )}
        {!loading && total > rows.length ? (
          <li className="px-3 py-2 text-center text-[11px] text-ink/40">
            {"Mostrando "}
            {rows.length}
            {" de "}
            {total}
            {". Afina la b\u00fasqueda."}
          </li>
        ) : null}
      </ul>
    </section>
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
      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] ${
        active ? "bg-white font-medium text-teal shadow-sm" : "text-ink/55 hover:bg-white/50"
      }`}
    >
      {children}
    </button>
  );
}

function OrdenBtn({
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
      aria-pressed={active}
      className={`rounded-md px-2 py-1 text-[10.5px] transition ${
        active
          ? "bg-white font-semibold text-ink shadow-sm"
          : "font-medium text-ink/45 hover:text-ink/70"
      }`}
    >
      {children}
    </button>
  );
}

function Conteo({
  activo,
  tono,
  children,
}: {
  activo: boolean;
  tono: "red" | "amber" | "teal";
  children: ReactNode;
}) {
  const color = !activo
    ? "text-ink/40"
    : tono === "red"
      ? "text-red-700"
      : tono === "amber"
        ? "text-amber-700"
        : "text-teal";
  return (
    <span className={`tabular-nums ${color} ${activo ? "font-medium" : ""}`}>
      {children}
    </span>
  );
}

function Sep() {
  return (
    <span className="text-ink/20" aria-hidden>
      ·
    </span>
  );
}
