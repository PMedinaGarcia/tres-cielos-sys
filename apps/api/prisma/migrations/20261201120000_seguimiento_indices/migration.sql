-- Vista de seguimiento: filtro por mes de evento y última respuesta por hilo.

-- Rango de fechas de evento (agrupación por mes del follow-up).
CREATE INDEX "oportunidades_fecha_tentativa_idx"
  ON "oportunidades" ("fecha_tentativa");

-- Última respuesta del cliente por conversación (DISTINCT ON sobre entrantes).
CREATE INDEX "mensajes_entrante_por_conversacion_idx"
  ON "mensajes" ("conversacion_id", "creado_en" DESC)
  WHERE "direccion" = 'entrante';
