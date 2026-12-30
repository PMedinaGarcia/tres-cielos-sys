import { Logger } from "@nestjs/common";
import type { Tokenizer } from "@huggingface/tokenizers";

/**
 * Detector local de nombres (NER) sobre ONNX + WASM.
 *
 * Modelo: `Xenova/distilbert-base-multilingual-cased-ner-hrl` (cuantizado q8).
 * Se carga una sola vez por proceso y se reutiliza entre turnos; si el modelo
 * no está disponible el guion sigue con las reglas léxicas.
 *
 * No sale de la máquina: no hay llamadas a OpenAI ni a ningún proveedor.
 */

export interface EntidadNombre {
  /** Texto detectado, ya sin subtokens (`##`). */
  texto: string;
  /** Probabilidad mínima del span. */
  score: number;
}

export interface DeteccionNombre {
  entidades: EntidadNombre[];
  /** `false` cuando el modelo no cargó y solo corrieron las reglas. */
  modeloDisponible: boolean;
}

export interface DetectorNombresOptions {
  /** Directorio con `config.json`, `tokenizer.json` y `onnx/model_quantized.onnx`. */
  modelDir: string;
  /** Ruta al directorio con `ort-wasm-simd-threaded.wasm`. */
  wasmDir?: string;
  maxTokens?: number;
  logger?: Pick<Logger, "warn" | "debug">;
}

interface EtiquetasModelo {
  id2label: Record<string, string>;
}

const ETIQUETA_PERSONA = "PER";
const PREFIJO_CONTINUACION = "##";
const MAX_TOKENS_DEFAULT = 128;
const SCORE_MIN_SPAN = 0.35;

type OrtModule = typeof import("onnxruntime-web");
type Session = Awaited<ReturnType<OrtModule["InferenceSession"]["create"]>>;

let ortPromise: Promise<OrtModule> | null = null;

async function cargarOrt(wasmDir?: string): Promise<OrtModule> {
  ortPromise ??= import("onnxruntime-web").then((ort) => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    if (wasmDir) {
      // onnxruntime concatena el nombre del .wasm; la barra final es obligatoria.
      ort.env.wasm.wasmPaths = wasmDir.endsWith("/") ? wasmDir : `${wasmDir}/`;
    }
    return ort;
  });
  return ortPromise;
}

function softmax(fila: ArrayLike<number>): number[] {
  let max = -Infinity;
  for (let i = 0; i < fila.length; i += 1) {
    const v = fila[i]!;
    if (v > max) max = v;
  }
  let suma = 0;
  const salida = new Array<number>(fila.length);
  for (let i = 0; i < fila.length; i += 1) {
    const e = Math.exp(fila[i]! - max);
    salida[i] = e;
    suma += e;
  }
  for (let i = 0; i < salida.length; i += 1) salida[i]! /= suma;
  return salida;
}

function argmax(fila: ArrayLike<number>): { indice: number; prob: number } {
  const probs = softmax(fila);
  let indice = 0;
  for (let i = 1; i < probs.length; i += 1) {
    if (probs[i]! > probs[indice]!) indice = i;
  }
  return { indice, prob: probs[indice]! };
}

/** Capitaliza cada palabra para que el modelo case con texto de WhatsApp en minúsculas. */
export function capitalizarParaModelo(texto: string): string {
  return texto.replace(/(^|[\s\-–—(/])(\p{L})/gu, (_m, _p, c: string) => {
    const idx = _m.length - c.length;
    return _m.slice(0, idx) + c.toUpperCase();
  });
}

/**
 * Une subtokens WordPiece y etiquetas B-/I- en spans legibles.
 * Exportado para probar el post-proceso sin cargar el modelo.
 */
export function spansDesdeEtiquetas(input: {
  tokens: string[];
  etiquetas: string[];
  scores: number[];
  id2label: Record<string, string>;
}): EntidadNombre[] {
  const spans: Array<{ tipo: string; score: number; palabras: string[] }> = [];
  let actual: { tipo: string; score: number; palabras: string[] } | null = null;

  for (let i = 0; i < input.tokens.length; i += 1) {
    const token = input.tokens[i]!;
    if (token === "[CLS]" || token === "[SEP]" || token === "[PAD]") {
      actual = null;
      continue;
    }
    const etiqueta = input.id2label[String(input.etiquetas[i])] ?? "O";
    const score = input.scores[i] ?? 0;
    if (etiqueta === "O") {
      actual = null;
      continue;
    }
    const guion = etiqueta.indexOf("-");
    const prefijo = guion > 0 ? etiqueta.slice(0, guion) : "B";
    const tipo = guion > 0 ? etiqueta.slice(guion + 1) : etiqueta;

    const continua =
      actual != null &&
      actual.tipo === tipo &&
      (prefijo === "I" || token.startsWith(PREFIJO_CONTINUACION));

    if (!continua || !actual) {
      actual = { tipo, score, palabras: [token] };
      spans.push(actual);
      continue;
    }

    const ultima = actual.palabras.length - 1;
    if (token.startsWith(PREFIJO_CONTINUACION)) {
      actual.palabras[ultima] = `${actual.palabras[ultima]!}${token.slice(PREFIJO_CONTINUACION.length)}`;
    } else {
      actual.palabras.push(token);
    }
    actual.score = Math.min(actual.score, score);
  }

  return spans
    .filter((s) => s.tipo === ETIQUETA_PERSONA && s.score >= SCORE_MIN_SPAN)
    .map((s) => ({ texto: s.palabras.join(" ").trim(), score: s.score }))
    .filter((s) => s.texto.length > 0);
}

export class DetectorNombresLocal {
  private readonly logger?: Pick<Logger, "warn" | "debug">;
  private readonly maxTokens: number;
  private tokenizerPromise: Promise<{ tokenizer: Tokenizer; id2label: Record<string, string> } | null> | null =
    null;
  private sessionPromise: Promise<Session | null> | null = null;
  /** Las sesiones WASM no son re-entrantes: un turno a la vez. */
  private cola: Promise<unknown> = Promise.resolve();
  /** Caché corta: el guion repite el mismo texto en harvest y en el turno. */
  private readonly cache = new Map<string, EntidadNombre[]>();
  private readonly cacheMax = 200;

  constructor(private readonly options: DetectorNombresOptions) {
    this.logger = options.logger;
    this.maxTokens = options.maxTokens ?? MAX_TOKENS_DEFAULT;
  }

  /** `true` si el modelo cargó y puede detectar entidades. */
  async disponible(): Promise<boolean> {
    const [recursos, session] = await Promise.all([
      this.recursos(),
      this.session(),
    ]);
    return Boolean(recursos && session);
  }

  async detectar(texto: string): Promise<DeteccionNombre> {
    const limpio = texto?.trim() ?? "";
    if (!limpio) return { entidades: [], modeloDisponible: true };

    const enCache = this.cache.get(limpio);
    if (enCache) return { entidades: enCache, modeloDisponible: true };

    const corrida = this.cola.then(() => this.inferir(limpio));
    this.cola = corrida.catch(() => undefined);
    const resultado = await corrida;
    if (resultado.modeloDisponible && resultado.entidades.length >= 0) {
      this.recordar(limpio, resultado.entidades);
    }
    return resultado;
  }

  private recordar(texto: string, entidades: EntidadNombre[]): void {
    if (this.cache.size >= this.cacheMax) {
      const primera = this.cache.keys().next();
      if (!primera.done) this.cache.delete(primera.value);
    }
    this.cache.set(texto, entidades);
  }

  private async inferir(limpio: string): Promise<DeteccionNombre> {
    const [recursos, session] = await Promise.all([this.recursos(), this.session()]);
    if (!recursos || !session) {
      return { entidades: [], modeloDisponible: false };
    }

    const { tokenizer, id2label } = recursos;
    const entrada = capitalizarParaModelo(limpio);
    const encoded = tokenizer.encode(entrada, { add_special_tokens: true });
    if (!encoded.ids.length) return { entidades: [], modeloDisponible: true };

    const ids = encoded.ids.slice(0, this.maxTokens);
    const mask = encoded.attention_mask.slice(0, this.maxTokens);
    const tokens = encoded.tokens.slice(0, this.maxTokens);

    const ort = await cargarOrt(this.options.wasmDir);
    const feeds: Record<string, import("onnxruntime-web").Tensor> = {
      input_ids: new ort.Tensor(
        "int64",
        BigInt64Array.from(ids.map((n) => BigInt(n))),
        [1, ids.length],
      ),
      attention_mask: new ort.Tensor(
        "int64",
        BigInt64Array.from(mask.map((n) => BigInt(n))),
        [1, ids.length],
      ),
    };
    if (session.inputNames.includes("token_type_ids")) {
      feeds.token_type_ids = new ort.Tensor(
        "int64",
        new BigInt64Array(ids.length),
        [1, ids.length],
      );
    }

    const salida = await session.run(feeds);
    const logits = salida[session.outputNames[0]!]!;
    const dims = logits.dims;
    const etiquetasLen = dims[dims.length - 1]!;
    const secuencia = dims[dims.length - 2]!;
    const datos = logits.data as ArrayLike<number>;

    const etiquetas: string[] = [];
    const scores: number[] = [];
    for (let i = 0; i < secuencia; i += 1) {
      const inicio = i * etiquetasLen;
      const fila = Array.prototype.slice.call(
        datos as unknown as ArrayLike<number>,
        inicio,
        inicio + etiquetasLen,
      ) as number[];
      const { indice, prob } = argmax(fila);
      etiquetas.push(String(indice));
      scores.push(prob);
    }

    const entidades = spansDesdeEtiquetas({ tokens, etiquetas, scores, id2label });
    return { entidades, modeloDisponible: true };
  }

  private async recursos(): Promise<{
    tokenizer: Tokenizer;
    id2label: Record<string, string>;
  } | null> {
    this.tokenizerPromise ??= this.cargarRecursos();
    return this.tokenizerPromise;
  }

  private async cargarRecursos(): Promise<{
    tokenizer: Tokenizer;
    id2label: Record<string, string>;
  } | null> {
    try {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const dir = this.options.modelDir;
      const [tokenizerJson, configJson] = await Promise.all([
        fs.readFile(path.join(dir, "tokenizer.json"), "utf8"),
        fs.readFile(path.join(dir, "config.json"), "utf8"),
      ]);
      const config = JSON.parse(configJson) as EtiquetasModelo;
      const { Tokenizer } = await import("@huggingface/tokenizers");
      const tokenizer = new Tokenizer(JSON.parse(tokenizerJson), config);
      return { tokenizer, id2label: config.id2label ?? {} };
    } catch (err) {
      this.logger?.warn(
        `Detector de nombres: sin tokenizer en ${this.options.modelDir} (${mensajeError(err)}). Sigo con reglas léxicas.`,
      );
      return null;
    }
  }

  private async session(): Promise<Session | null> {
    this.sessionPromise ??= this.cargarSession();
    return this.sessionPromise;
  }

  private async cargarSession(): Promise<Session | null> {
    try {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const archivo = path.join(this.options.modelDir, "onnx", "model_quantized.onnx");
      const modelo = await fs.readFile(archivo);
      const ort = await cargarOrt(this.options.wasmDir);
      const session = await ort.InferenceSession.create(modelo, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      this.logger?.debug?.(`Detector de nombres: modelo cargado desde ${archivo}`);
      return session;
    } catch (err) {
      this.logger?.warn(
        `Detector de nombres: no pude cargar el modelo ONNX (${mensajeError(err)}). Sigo con reglas léxicas.`,
      );
      return null;
    }
  }
}

function mensajeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
