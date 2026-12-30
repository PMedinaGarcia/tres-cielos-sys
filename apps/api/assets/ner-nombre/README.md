# Modelo NER de nombre

Modelo local que usa el guion para detectar el nombre del prospecto. Corre en
el proceso del API con `onnxruntime-web` (WASM): no hace llamadas de red ni
consume tokens de proveedores.

| Archivo | Origen | ¿En git? |
|---|---|---|
| `config.json` | `Xenova/distilbert-base-multilingual-cased-ner-hrl` | Sí |
| `tokenizer.json` | idem | Sí |
| `tokenizer_config.json`, `special_tokens_map.json` | idem | Sí |
| `onnx/model_quantized.onnx` (135 MB) | idem, cuantizado q8 | **No** |

## Descargar el modelo

```bash
pnpm --filter @tres-cielos/api ner:download
```

El script es idempotente: si el `.onnx` ya está con el tamaño esperado no
vuelve a descargarlo. `NER_FORCE=1` fuerza la descarga.

El build de Docker (`Dockerfile.api`) corre el mismo comando, así que la
imagen de producción ya incluye el modelo.

## Sin el modelo

El guion sigue funcionando: cae a las reglas léxicas de
`src/conversation/script/nombre-reglas.ts` y deja un aviso en el log. Los
nombres sueltos y las pistas explícitas (“me llamo Ana”) se siguen capturando;
lo que se pierde es la detección de nombres en texto libre y en minúsculas.
