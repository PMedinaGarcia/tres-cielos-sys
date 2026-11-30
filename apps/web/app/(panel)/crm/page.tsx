"use client";

import { CrmClienteList } from "@/components/crm/crm-cliente-list";
import { CrmPageToolbar } from "@/components/crm/crm-page-toolbar";
import { ConfirmDeleteDialog } from "@/components/crm/confirm-delete";
import { listUsers } from "@/lib/auth-api";
import {
  deleteCliente,
  listClientes,
  reasignarAsesor,
  reenviarAvisoAsesor,
} from "@/lib/crm-api";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/http";
import { usePanelRealtime } from "@/lib/use-panel-realtime";
import { FormEvent, useCallback, useEffect, useState } from "react";

const AVISO_ERROR: Record<string, string> = {
  ASESOR_NO_ELEGIBLE: "Ese usuario no puede recibir la asignación",
  NO_SE_PUDO_REASIGNAR: "No se pudo cambiar el asesor",
  OPORTUNIDAD_NOT_FOUND: "No hay oportunidad para reasignar",
  DATOS_INCOMPLETOS: "Faltan datos para cambiar el asesor",
  SIN_ASESOR: "Este expediente no tiene asesor",
  AVISO_NO_DISPONIBLE: "El aviso por correo no está disponible",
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

export default function CrmPage() {
  const { user } = useAuth();
  const canReasignar = user?.rol === "admin";
  const [q, setQ] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [estado, setEstado] = useState("");
  const [cola, setCola] = useState("");
  const [tipoEvento, setTipoEvento] = useState("");
  const [sinAsignar, setSinAsignar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listClientes>>["data"]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<{ id: string; nombre: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [asesores, setAsesores] = useState<Array<{ id: string; nombre: string }>>(
    [],
  );
  const [accionClienteId, setAccionClienteId] = useState<string | null>(null);
  const [accionError, setAccionError] = useState<{
    id: string;
    mensaje: string;
  } | null>(null);

  const load = useCallback(
    async (nextQ = qApplied, opts?: { silent?: boolean }) => {
      setError(null);
      if (!opts?.silent) setLoading(true);
      try {
        const res = await listClientes({
          q: nextQ || undefined,
          estadoAtencion: estado || undefined,
          cola: cola || undefined,
          tipoEvento: tipoEvento || undefined,
          sinAsignar: sinAsignar || undefined,
          page: 1,
          pageSize: 40,
        });
        setRows(res.data);
        setTotal(res.meta.total);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "No se pudo cargar el CRM");
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [qApplied, estado, cola, tipoEvento, sinAsignar],
  );

  useEffect(() => {
    void load();
  }, [load]);

  usePanelRealtime({
    onEvent: (event) => {
      if (event.type === "bandeja") void load(qApplied, { silent: true });
    },
  });

  useEffect(() => {
    if (!canReasignar) {
      setAsesores([]);
      return;
    }
    let activo = true;
    void listUsers()
      .then((usuarios) => {
        if (!activo) return;
        setAsesores(
          usuarios
            .filter((usuario) => usuario.rol === "asesor" && usuario.activo)
            .map((usuario) => ({ id: usuario.id, nombre: usuario.nombre }))
            .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
        );
      })
      .catch(() => {
        if (activo) setAsesores([]);
      });
    return () => {
      activo = false;
    };
  }, [canReasignar]);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    setQApplied(q.trim());
  }

  async function cambiarAsesor(
    clienteId: string,
    oportunidadId: string,
    asesorId: string,
  ) {
    setAccionClienteId(clienteId);
    setAccionError(null);
    try {
      await reasignarAsesor(oportunidadId, asesorId);
      await load();
    } catch (e) {
      setAccionError({
        id: clienteId,
        mensaje: mensajeApi(e, "No se pudo cambiar el asesor"),
      });
    } finally {
      setAccionClienteId(null);
    }
  }

  async function reenviarAviso(clienteId: string, oportunidadId: string) {
    setAccionClienteId(clienteId);
    setAccionError(null);
    try {
      await reenviarAvisoAsesor(oportunidadId);
      await load();
    } catch (e) {
      setAccionError({
        id: clienteId,
        mensaje: mensajeApi(e, "No se pudo reenviar el aviso"),
      });
    } finally {
      setAccionClienteId(null);
    }
  }

  async function confirmDelete() {
    if (!pending) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCliente(pending.id);
      setPending(null);
      await load();
    } catch (e) {
      setDeleteError(
        e instanceof ApiError ? e.message : "No se pudo eliminar el registro",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-6 py-10">
      <CrmPageToolbar
        cola={cola}
        onCola={setCola}
        q={q}
        onQ={setQ}
        onSearch={onSearch}
        estado={estado}
        onEstado={setEstado}
        tipoEvento={tipoEvento}
        onTipoEvento={setTipoEvento}
        sinAsignar={sinAsignar}
        onSinAsignar={setSinAsignar}
        total={total}
        loading={loading}
      />

      <CrmClienteList
        rows={rows}
        total={total}
        loading={loading}
        error={error}
        asesores={asesores}
        canReasignar={canReasignar}
        accionClienteId={accionClienteId}
        accionError={accionError}
        onDelete={(id, nombre) => {
          setDeleteError(null);
          setPending({ id, nombre });
        }}
        onReasignar={(clienteId, oportunidadId, asesorId) => {
          void cambiarAsesor(clienteId, oportunidadId, asesorId);
        }}
        onReenviar={(clienteId, oportunidadId) => {
          void reenviarAviso(clienteId, oportunidadId);
        }}
      />

      <ConfirmDeleteDialog
        open={pending != null}
        title="Eliminar registro"
        description={
          pending
            ? `Se borra la ficha de ${pending.nombre}, sus hilos y el historial. El próximo contacto del mismo número o canal creará un expediente nuevo.`
            : ""
        }
        busy={deleting}
        error={deleteError}
        onCancel={() => {
          if (!deleting) {
            setPending(null);
            setDeleteError(null);
          }
        }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
