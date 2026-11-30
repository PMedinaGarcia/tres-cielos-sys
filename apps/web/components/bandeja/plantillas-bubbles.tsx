"use client";

import { usePlantillasTutorial } from "@/components/bandeja/use-plantillas-tutorial";
import {
  PLANTILLA_BANDEJA_IDS,
  PLANTILLA_BANDEJA_META,
  construirPlantillaBandeja,
  type PlantillaBandejaContexto,
  type PlantillaBandejaId,
} from "@tres-cielos/shared";
import { useEffect, useRef, useState } from "react";

type Props = {
  contexto: PlantillaBandejaContexto;
  userId?: string;
  claveInteraccion?: string | null;
  disabled?: boolean;
  onInsertar: (texto: string, id: PlantillaBandejaId) => void;
};

export function PlantillasBubbles({
  contexto,
  userId,
  claveInteraccion,
  disabled,
  onInsertar,
}: Props) {
  const tutorial = usePlantillasTutorial(
    userId,
    disabled ? null : (claveInteraccion ?? null),
  );
  const [paso, setPaso] = useState(0);
  const [insertada, setInsertada] = useState<PlantillaBandejaId | null>(null);
  const salida = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPaso(0);
  }, [tutorial.mostrarTutorial]);

  useEffect(() => {
    return () => {
      if (salida.current) clearTimeout(salida.current);
    };
  }, []);

  function usar(id: PlantillaBandejaId) {
    onInsertar(construirPlantillaBandeja(id, contexto), id);
    tutorial.marcarUso(id);
    setInsertada(id);
    if (salida.current) clearTimeout(salida.current);
    salida.current = setTimeout(() => setInsertada(null), 1600);
  }

  function siguientePaso() {
    if (paso === 0) {
      setPaso(1);
      return;
    }
    tutorial.cerrar();
  }

  return (
    <div className="relative mb-2">
      {tutorial.mostrarTutorial ? (
        <aside
          role="note"
          aria-live="polite"
          className="animate-rise absolute bottom-full left-0 z-20 mb-2 w-[min(21rem,calc(100vw-2.5rem))] rounded-xl border border-teal/25 bg-white/95 p-3 text-[11px] leading-snug text-ink shadow-glass-lg backdrop-blur"
        >
          <div className="mb-1.5 flex items-center gap-1.5">
            <span className="rounded-full bg-teal/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal">
              Nuevo
            </span>
            <p className="font-medium text-ink">Respuestas listas</p>
            <button
              type="button"
              onClick={tutorial.descartar}
              className="ml-auto text-ink/35 transition hover:text-ink/70"
              aria-label="No volver a mostrar el tutorial"
              title="No volver a mostrar"
            >
              ✕
            </button>
          </div>
          {paso === 0 ? (
            <p>
              Toca una burbuja y el mensaje se escribe solo, ya con el nombre
              del cliente.
            </p>
          ) : (
            <p>
              Revisa el texto y pulsa <span className="text-teal">Enviar</span>.
              Puedes editarlo antes: nada se manda sin tu confirmación.
            </p>
          )}
          <div className="mt-2 flex items-center gap-2">
            <span className="text-[10px] text-ink/40">
              {paso === 0 ? "Paso 1 de 2" : "Paso 2 de 2"}
              {tutorial.reabierto
                ? " · guía"
                : tutorial.vecesMostrado <= 1
                  ? " · primera vez"
                  : ` · ${tutorial.vecesMostrado} de 3 interacciones`}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={paso === 0 ? tutorial.descartar : tutorial.cerrar}
                className="rounded-lg px-1.5 py-1 text-[10px] text-ink/45 transition hover:text-ink/70"
              >
                {paso === 0 ? "No mostrar más" : "Cerrar"}
              </button>
              <button
                type="button"
                onClick={siguientePaso}
                className="rounded-lg bg-teal px-2.5 py-1 text-[10px] font-medium text-white transition hover:bg-teal-dark"
              >
                {paso === 0 ? "Siguiente" : "Entendido"}
              </button>
            </div>
          </div>
        </aside>
      ) : null}

      <div
        className={`flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          tutorial.mostrarTutorial
            ? "rounded-xl ring-2 ring-teal/25 ring-offset-2 ring-offset-transparent"
            : ""
        }`}
      >
        <span className="shrink-0 pr-0.5 text-[10px] uppercase tracking-wide text-ink/35">
          Plantillas
        </span>
        {PLANTILLA_BANDEJA_IDS.map((id) => {
          const meta = PLANTILLA_BANDEJA_META[id];
          const activa = insertada === id;
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => usar(id)}
              title={meta.pista}
              aria-label={`${meta.etiqueta}: ${meta.resumen}`}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
                activa
                  ? "border-teal/50 bg-teal/15 text-teal"
                  : "border-white/70 bg-white/55 text-ink/70 hover:border-teal/40 hover:bg-white/85 hover:text-teal"
              }`}
            >
              {activa ? "✓ " : ""}
              {meta.etiqueta}
            </button>
          );
        })}
        <button
          type="button"
          onClick={tutorial.reabrir}
          aria-label="Ver cómo funcionan las plantillas"
          title="Ver cómo funcionan las plantillas"
          className="ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/70 bg-white/40 text-[10px] text-ink/40 transition hover:border-teal/40 hover:text-teal"
        >
          ?
        </button>
      </div>
    </div>
  );
}
