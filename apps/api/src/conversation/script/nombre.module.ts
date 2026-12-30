import { Logger, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DetectorNombresLocal } from "./nombre-ner.local";
import { NOMBRE_DETECTOR } from "./nombre.tokens";

/**
 * Resuelve el directorio del modelo NER.
 * En desarrollo vive en `apps/api/assets/ner-nombre`; en el build de Nest
 * (`dist/src/...`) se sube dos niveles hasta la raíz del paquete.
 */
export function resolverModelDir(config?: ConfigService | null): string {
  const configurado = config?.get<string>("conversation.nombreNer.modelDir");
  if (configurado?.trim()) return configurado.trim();

  const candidatos = [
    join(process.cwd(), "assets", "ner-nombre"),
    join(__dirname, "..", "..", "..", "assets", "ner-nombre"),
    join(__dirname, "..", "..", "..", "..", "assets", "ner-nombre"),
  ];
  return candidatos.find((dir) => existsSync(join(dir, "config.json"))) ?? candidatos[0]!;
}

/**
 * Directorio de los `.wasm` de onnxruntime-web.
 * En el monorepo con `node-linker=hoisted` el paquete queda en la raíz; en la
 * imagen de producción vive en `/app/node_modules`.
 */
export function resolverWasmDir(config?: ConfigService | null): string | undefined {
  const configurado = config?.get<string>("conversation.nombreNer.wasmDir");
  if (configurado?.trim()) return configurado.trim();

  const candidatos = [
    join(process.cwd(), "node_modules", "onnxruntime-web", "dist"),
    join(process.cwd(), "..", "..", "node_modules", "onnxruntime-web", "dist"),
    join(__dirname, "..", "..", "..", "..", "node_modules", "onnxruntime-web", "dist"),
  ];
  return candidatos.find((dir) => existsSync(join(dir, "ort-wasm-simd-threaded.wasm")));
}

export function crearDetectorNombres(
  config?: ConfigService | null,
  logger?: Logger,
): DetectorNombresLocal | null {
  const modo = config?.get<string>("conversation.nombreNer.mode") ?? "local";
  if (modo === "off") return null;
  return new DetectorNombresLocal({
    modelDir: resolverModelDir(config),
    wasmDir: resolverWasmDir(config),
    logger: logger ?? new Logger("DetectorNombres"),
  });
}

/**
 * Expone el detector de nombres como singleton del proceso.
 * Se carga una vez y se reutiliza; si el modelo falta, el guion sigue con reglas.
 */
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: NOMBRE_DETECTOR,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        crearDetectorNombres(config, new Logger("DetectorNombres")),
    },
  ],
  exports: [NOMBRE_DETECTOR],
})
export class NombreModule {}
