-- Reloj de respuesta humana: última respuesta de asesor y primer mensaje
-- del cliente posterior, ignorando mensajes del bot.
CREATE INDEX "mensajes_autor_por_conversacion_idx"
  ON "mensajes" ("conversacion_id", "autor", "creado_en" DESC);

-- Último toque de presión (reenvío de aviso) sobre la asignación vigente.
ALTER TABLE "asignaciones" ADD COLUMN "presionado_en" TIMESTAMP(3);
