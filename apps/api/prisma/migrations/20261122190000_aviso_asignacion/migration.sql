-- Estado del aviso por correo al asesor que recibe el lead.

CREATE TYPE "EstadoNotificacionAsesor" AS ENUM (
  'pendiente',
  'enviada',
  'fallida',
  'sin_correo',
  'sin_config'
);

ALTER TABLE "asignaciones"
  ADD COLUMN "notificacion_estado" "EstadoNotificacionAsesor",
  ADD COLUMN "notificacion_detalle" TEXT,
  ADD COLUMN "notificacion_en" TIMESTAMP(3);
