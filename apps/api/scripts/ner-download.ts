/**
 * Descarga el modelo NER local que usa el guion para detectar el nombre.
 *
 * El binario ONNX pesa ~135 MB y no vive en git; `config.json` y
 * `tokenizer.json` sí están versionados. Este script es idempotente: si el
 * archivo ya existe con el tamaño esperado, no vuelve a descargarlo.
 *
 * Uso:
 *   pnpm --filter @tres-cielos/api ner:download
 *   NER_FORCE=1 pnpm --filter @tres-cielos/api ner:download
 */
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const REPO = "Xenova/distilbert-base-multilingual-cased-ner-hrl";
const ARCHIVO = "onnx/model_quantized.onnx";
const TAMANO_ESPERADO = 135_359_829;
const DESTINO = join(__dirname, "..", "assets", "ner-nombre", "onnx", "model_quantized.onnx");
const URL = `https://huggingface.co/${REPO}/resolve/main/${ARCHIVO}`;

async function main(): Promise<void> {
  if (!process.env.NER_FORCE && existeCompleto()) {
    console.log(`[ner] modelo presente (${TAMANO_ESPERADO} bytes), sin cambios`);
    return;
  }

  mkdirSync(dirname(DESTINO), { recursive: true });
  const temporal = `${DESTINO}.parcial`;
  console.log(`[ner] descargando ${REPO}/${ARCHIVO}`);

  const res = await fetch(URL, { redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`[ner] HF respondió ${res.status} al pedir ${URL}`);
  }

  const hash = createHash("sha256");
  const origen = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  origen.on("data", (chunk: Buffer) => hash.update(chunk));
  await pipeline(origen, createWriteStream(temporal));

  const bytes = statSync(temporal).size;
  if (bytes !== TAMANO_ESPERADO) {
    rmSync(temporal, { force: true });
    throw new Error(
      `[ner] tamaño inesperado: ${bytes} bytes (esperado ${TAMANO_ESPERADO}). Reintenta o fija NER_FORCE=1.`,
    );
  }

  rmSync(DESTINO, { force: true });
  renameSync(temporal, DESTINO);
  console.log(`[ner] listo: ${DESTINO} (sha256 ${hash.digest("hex").slice(0, 16)}…)`);
}

function existeCompleto(): boolean {
  if (!existsSync(DESTINO)) return false;
  try {
    return statSync(DESTINO).size === TAMANO_ESPERADO;
  } catch {
    return false;
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
