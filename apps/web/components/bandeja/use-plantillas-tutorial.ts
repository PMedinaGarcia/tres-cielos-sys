"use client";

import type { PlantillaBandejaId } from "@tres-cielos/shared";
import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_PREFIX = "bandeja-plantillas-v1";
const MAX_INTERACCIONES_TUTORIAL = 3;

type PlantillasStorage = {
  /** Conversaciones donde ya se mostró el tutorial. */
  conversaciones: string[];
  descartado: boolean;
  usos: Partial<Record<PlantillaBandejaId, number>>;
  ultimaEn: string | null;
};

const VACIO: PlantillasStorage = {
  conversaciones: [],
  descartado: false,
  usos: {},
  ultimaEn: null,
};

function storageKey(userId?: string): string {
  return `${STORAGE_PREFIX}:${userId ?? "anon"}`;
}

function leer(userId?: string): PlantillasStorage {
  if (typeof window === "undefined") return VACIO;
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return VACIO;
    const parsed = JSON.parse(raw) as Partial<PlantillasStorage>;
    return {
      conversaciones: Array.isArray(parsed.conversaciones)
        ? parsed.conversaciones.filter((c): c is string => typeof c === "string")
        : [],
      descartado: parsed.descartado === true,
      usos: parsed.usos ?? {},
      ultimaEn: parsed.ultimaEn ?? null,
    };
  } catch {
    return VACIO;
  }
}

function guardar(userId: string | undefined, estado: PlantillasStorage) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(estado));
  } catch {
    /* cuota llena: el tutorial se vuelve a mostrar, nada se rompe */
  }
}

/**
 * Tutorial local por asesor. Se muestra al abrir una conversación nueva,
 * durante las primeras tres, registra qué plantillas usó y permite reabrirlo
 * desde la fila de burbujas con "?".
 */
export function usePlantillasTutorial(
  userId: string | undefined,
  claveInteraccion: string | null,
) {
  const [estado, setEstado] = useState<PlantillasStorage>(VACIO);
  const [hydrated, setHydrated] = useState(false);
  const [visible, setVisible] = useState(false);
  const [reabierto, setReabierto] = useState(false);
  const evaluadas = useRef(new Set<string>());

  useEffect(() => {
    if (!claveInteraccion) return;
    const clave = `${userId ?? "anon"}:${claveInteraccion}`;
    if (evaluadas.current.has(clave)) return;
    evaluadas.current.add(clave);

    const previo = leer(userId);
    setEstado(previo);
    setHydrated(true);

    if (previo.descartado || previo.conversaciones.includes(claveInteraccion)) {
      setVisible(false);
      return;
    }
    if (previo.conversaciones.length >= MAX_INTERACCIONES_TUTORIAL) {
      setVisible(false);
      return;
    }

    setVisible(true);
    const siguiente: PlantillasStorage = {
      ...previo,
      conversaciones: [...previo.conversaciones, claveInteraccion],
      ultimaEn: new Date().toISOString(),
    };
    setEstado(siguiente);
    guardar(userId, siguiente);
  }, [userId, claveInteraccion]);

  const actualizar = useCallback(
    (cambio: (prev: PlantillasStorage) => PlantillasStorage) => {
      setEstado((prev) => {
        const next = cambio(prev);
        guardar(userId, next);
        return next;
      });
    },
    [userId],
  );

  const marcarUso = useCallback(
    (id: PlantillaBandejaId) => {
      setVisible(false);
      actualizar((prev) => ({
        ...prev,
        usos: { ...prev.usos, [id]: (prev.usos[id] ?? 0) + 1 },
        ultimaEn: new Date().toISOString(),
      }));
    },
    [actualizar],
  );

  const descartar = useCallback(() => {
    setVisible(false);
    actualizar((prev) => ({
      ...prev,
      descartado: true,
      ultimaEn: new Date().toISOString(),
    }));
  }, [actualizar]);

  const cerrar = useCallback(() => {
    setVisible(false);
    setReabierto(false);
  }, []);

  const reabrir = useCallback(() => {
    setVisible(true);
    setReabierto(true);
  }, []);

  return {
    hydrated,
    mostrarTutorial: hydrated && visible,
    reabierto,
    vecesMostrado: estado.conversaciones.length,
    usos: estado.usos,
    cerrar,
    marcarUso,
    descartar,
    reabrir,
  };
}
