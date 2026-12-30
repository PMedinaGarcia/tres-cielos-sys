import { stripAccents } from "../text-normalize";

/**
 * Reglas de nombre de pila para el guion.
 * La decisión final vive aquí; el modelo local (ner-nombre) solo propone
 * el fragmento que parece persona. Todo texto que se guarda pasa por
 * `normalizarNombre` + `esNombrePersona`.
 */

/** Partículas que unen apellidos: “María de los Ángeles”, “Ana del Carmen”. */
const PARTICULAS = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "da",
  "das",
  "dos",
  "van",
  "von",
  "san",
  "santa",
]);

/** Tratamientos que se descartan del nombre guardado. */
const TRATAMIENTOS = new Set([
  "lic",
  "ing",
  "sr",
  "sra",
  "srta",
  "dr",
  "dra",
  "mtro",
  "mtra",
  "arq",
  "prof",
  "profa",
  "don",
  "dona",
  "c",
  "p",
  "cp",
  "mtro",
]);

/**
 * Palabras que nunca forman parte del nombre: cortesía, intención,
 * catálogo, sede, calendario y relaciones. Comparadas sin acentos.
 */
const NO_NOMBRE = new Set([
  // saludos y cortesía
  "hola",
  "ola",
  "hey",
  "buenas",
  "buenos",
  "buen",
  "dias",
  "dia",
  "tardes",
  "noches",
  "gracias",
  "favor",
  "porfa",
  "porfavor",
  "saludos",
  "bienvenido",
  "bienvenida",
  "mande",
  "disculpe",
  "disculpa",
  "perdon",
  "ok",
  "okay",
  "oki",
  "va",
  "dale",
  "sale",
  "si",
  "sip",
  "claro",
  "no",
  "nel",
  "nop",
  "tal",
  "que",
  "qué",
  "como",
  "cómo",
  "quien",
  "quién",
  "cual",
  "cuando",
  "donde",
  // intención / petición
  "quiero",
  "quiere",
  "quisiera",
  "necesito",
  "ocupo",
  "busco",
  "tengo",
  "tiene",
  "dudas",
  "duda",
  "ayuda",
  "ayudame",
  "apoyo",
  "informes",
  "informacion",
  "info",
  "precio",
  "precios",
  "costo",
  "costos",
  "cuanto",
  "cuanta",
  "cuesta",
  "cotizar",
  "cotizacion",
  "cotiza",
  "presupuesto",
  "inversion",
  "reservar",
  "reservacion",
  "apartar",
  "agendar",
  "agenda",
  "visita",
  "visitar",
  "conocer",
  "asesor",
  "asesora",
  "ejecutivo",
  "ejecutiva",
  "persona",
  "humano",
  "hablar",
  "llamar",
  "contacto",
  "whatsapp",
  "telefono",
  "tel",
  "cel",
  "celular",
  "correo",
  "email",
  "interesado",
  "interesada",
  "interesa",
  "interes",
  // catálogo y sede
  "boda",
  "bodas",
  "xv",
  "quince",
  "quinceanera",
  "quinceanero",
  "corporativo",
  "empresa",
  "social",
  "evento",
  "eventos",
  "fiesta",
  "banquete",
  "recepcion",
  "celebracion",
  "tres",
  "cielos",
  "tequesquitengo",
  "morelos",
  "cdmx",
  "df",
  "jardin",
  "venue",
  "sede",
  "salon",
  "terraza",
  "capilla",
  "lote",
  "paquete",
  "paquetes",
  "premium",
  "estandar",
  "esencial",
  "basico",
  "upgrade",
  "pdf",
  "catalogo",
  "tarifas",
  "temporada",
  "personas",
  "invitados",
  "pax",
  "gente",
  // calendario
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "setiembre",
  "octubre",
  "noviembre",
  "diciembre",
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "sept",
  "oct",
  "nov",
  "dic",
  "lunes",
  "martes",
  "miercoles",
  "jueves",
  "viernes",
  "sabado",
  "domingo",
  "semana",
  "mes",
  "anio",
  "ano",
  "fin",
  "primavera",
  "verano",
  "otono",
  "invierno",
  // gramática que aparece al inicio de una frase
  "el",
  "la",
  "lo",
  "los",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "mi",
  "mis",
  "tu",
  "tus",
  "su",
  "sus",
  "es",
  "son",
  "soy",
  "sera",
  "esta",
  "este",
  "esto",
  "estos",
  "estas",
  "aqui",
  "alli",
  "ahi",
  "por",
  "para",
  "con",
  "sin",
  "sobre",
  "entre",
  "desde",
  "hasta",
  "pero",
  "porque",
  "pues",
  "tambien",
  "solo",
  "solin",
  "muy",
  "mas",
  "menos",
  "mucho",
  "mucha",
  "muchos",
  "muchas",
  "poco",
  "poca",
  "todo",
  "toda",
  "todos",
  "todas",
  "otro",
  "otra",
  "otros",
  "otras",
  "mismo",
  "misma",
  "me",
  "te",
  "se",
  "le",
  "les",
  "nos",
  "yo",
  "tu2",
  "usted",
  "ustedes",
  "nosotros",
  "ella",
  "ellos",
  "ellas",
  "fue",
  "era",
  "hay",
  "han",
  "he",
  "ha",
  "hace",
  "hacer",
  "ver",
  "vimos",
  "dijo",
  "dice",
  "seria",
  "serian",
  "estoy",
  "estamos",
  "estan",
  "estaba",
  "quedo",
  "queda",
  "gusto",
  "mucho",
  "encantada",
  "encantado",
  "dia2",
  "ahorita",
  "luego",
  "manana",
  "hoy",
  "ayer",
  // relaciones: nunca son el nombre guardado
  "novia",
  "novio",
  "esposo",
  "esposa",
  "hija",
  "hijo",
  "mama",
  "papa",
  "hermano",
  "hermana",
  "amigo",
  "amiga",
  "primo",
  "prima",
  "tio",
  "tia",
  "abuelo",
  "abuela",
  "pareja",
  "prometido",
  "prometida",
  "futura",
  "futuro",
  "senora",
  "senor",
  "senorita",
  "nina",
  "nino",
  "bebe",
]);

/** Palabras que cortan el fragmento de nombre cuando aparecen después. */
const CORTE_RELACION = new Set([
  "novia",
  "novio",
  "esposo",
  "esposa",
  "hija",
  "hijo",
  "mama",
  "papa",
  "hermano",
  "hermana",
  "amigo",
  "amiga",
  "primo",
  "prima",
  "tio",
  "tia",
  "abuelo",
  "abuela",
  "pareja",
  "prometido",
  "prometida",
  "futura",
  "futuro",
  "senora",
  "senor",
  "senorita",
  "habla",
  "atiende",
  "saluda",
]);

/**
 * Palabras que pueden preceder a un nombre en el habla real
 * (“Es Ana”, “Buenas, Ana”, “la señora Ana”) y no forman parte de él.
 */
const ANTES_DEL_NOMBRE = new Set([
  "es",
  "soy",
  "sera",
  "seria",
  "habla",
  "hablaba",
  "atiende",
  "saluda",
  "buenas",
  "buenos",
  "buen",
  "buena",
  "dia",
  "dias",
  "tarde",
  "tardes",
  "noche",
  "noches",
  "saludos",
  "hola",
  "ola",
  "hey",
  "tal",
  "que",
  "quien",
  "aqui",
  "alli",
  "ahi",
  "si",
  "sip",
  "claro",
  "ok",
  "va",
  "dale",
  "con",
  "de",
  "del",
  "para",
  "por",
  "mi",
  "mis",
  "la",
  "el",
  "los",
  "las",
  "un",
  "una",
  "le",
  "les",
  "me",
  "te",
  "se",
  "nos",
  "yo",
  "senora",
  "senor",
  "senorita",
  "nina",
  "nino",
  "lic",
  "ing",
  "sr",
  "sra",
  "srta",
  "dr",
  "dra",
  "mtro",
  "mtra",
  "arq",
  "prof",
  "don",
  "dona",
  "en",
  "al",
  "a",
  "ante",
  "bajo",
  "contra",
  "desde",
  "durante",
  "hacia",
  "hasta",
  "mediante",
  "segun",
  "tras",
  "sobre",
  "entre",
  "como",
  "cuando",
  "donde",
  "muy",
  "mas",
  "tambien",
  "solo",
  "pues",
  "pero",
  "porque",
  "y",
  "o",
  "u",
  "ni",
  "ya",
  "aun",
  "todavia",
  "entonces",
  "bueno",
  "pues2",
]);

/** Marcas de posesión: con una relación antes del nombre, el nombre es de un tercero. */
const POSESIVOS = new Set(["mi", "mis", "su", "sus", "tu", "tus", "nuestro", "nuestra"]);

/** “y” entre dos nombres propios une hermanos/pareja: se conserva el primero. */
const CONECTOR_NOMBRES = new Set(["y", "and", "e"]);

/**
 * “Mi esposo Luis y yo Ana”: cuando el prospecto se nombra tras una cláusula
 * “yo”, ese es su nombre, no el del familiar.
 */
const AUTORREFERENCIA =
  /(?:^|[,;]|\by)\s*yo\s*,?\s*(?:soy\s+|me\s+llamo\s+)?(.+)$/iu;

/** Relación de tercero: “mi hija Ximena”, “es para mi esposo Luis”. */
const NOMBRE_DE_TERCERO =
  /\b(?:mi|mis|su|sus|tu|tus|nuestro|nuestra)\s+(?:\p{L}+\s+){0,2}?(?:hija|hijo|esposo|esposa|novio|novia|pareja|prometid[oa]|hermano|hermana|amigo|amiga|primo|prima|tio|tia|abuelo|abuela|mama|papa|futura|futuro)\b/iu;

/**
 * “soy de Monterrey” habla del origen, no del nombre.
 * Se exige el verbo o una preposición de lugar al inicio: los artículos
 * (“la señora Ana”) y las pistas (“soy Ana”) no caen aquí.
 */
const ORIGEN_NO_NOMBRE =
  /^(?:soy\s+|somos\s+|vengo\s+|venimos\s+)?(?:de|del|desde)\s+\p{L}/iu;

export const NOMBRE_MAX_TOKENS = 5;
export const NOMBRE_MIN_LARGO = 2;
export const NOMBRE_MAX_LARGO = 60;

const TOKEN_NOMBRE = /^\p{L}[\p{L}'’.-]*$/u;
const INICIAL_SUELTA = /^\p{L}\.?$/u;
const SOLO_LETRAS = /^\p{L}+$/u;

/** Apellidos con guion o apóstrofo: “Ana-Ruiz”, “Ana O'Neil”. */
const TOKEN_COMPUESTO = /^\p{L}+(?:[-'’]\p{L}+)+$/u;

export function esParticula(token: string): boolean {
  return PARTICULAS.has(stripAccents(token.toLowerCase()));
}

export function esTratamiento(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/\.$/, "");
  return TRATAMIENTOS.has(t);
}

/** ¿La palabra está vetada como parte de un nombre? */
export function esPalabraNoNombre(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  if (!t) return true;
  if (NO_NOMBRE.has(t)) return true;
  if (CORTE_RELACION.has(t)) return true;
  // “Ene-May” y demás abreviaturas de temporada del list-picker.
  return t.split(/[-–—/]/).some((parte) => parte.length > 0 && NO_NOMBRE.has(parte));
}

function capitalizar(token: string): string {
  const lower = token.toLocaleLowerCase("es-MX");
  if (TOKEN_COMPUESTO.test(lower)) {
    // “ana-ruiz” → “Ana-Ruiz”, “o'neil” → “O'Neil”
    return lower.replace(
      /(^|[-'’])(\p{L})/gu,
      (_m, sep: string, c: string) => sep + c.toLocaleUpperCase("es-MX"),
    );
  }
  return lower.charAt(0).toLocaleUpperCase("es-MX") + lower.slice(1);
}

/**
 * Limpia un fragmento y lo deja en formato de nombre propio.
 * Devuelve `null` si no queda nada con forma de nombre.
 */
export function normalizarNombre(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const texto = String(raw)
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/[;:!?¡¿"“”()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!texto) return null;

  // Lista de personas: “Ana, Luis y Pedro” → solo la primera.
  // Solo se corta si ambos lados parecen nombres (“Buen día, Ana” no es lista).
  const partes = texto.split(",").map((p) => p.trim()).filter(Boolean);
  let fuente = texto;
  if (partes.length > 1) {
    const primera = partes[0]!;
    const resto = partes.slice(1).join(" ");
    const primeraTokens = primera.split(" ").filter(Boolean);
    // “Ana, la novia” no es lista: la coma solo aclara quién es.
    const restoEsAclaracion = resto
      .split(" ")
      .filter(Boolean)
      .every((t) => esAntesDelNombre(t) || esCorteRelacion(t) || esConectorNombres(t));
    const primeraEsNombre =
      primeraTokens.length > 0 &&
      !primeraTokens.every((t) => esAntesDelNombre(t) || esParticula(t)) &&
      primeraTokens.every((t) => !esPalabraNoNombre(t) || esParticula(t)) &&
      !INICIAL_SUELTA.test(primera);
    const restoTraeNombre =
      !restoEsAclaracion &&
      resto
        .split(" ")
        .some((t) => !esPalabraNoNombre(t) && !esAntesDelNombre(t) && !esConectorNombres(t));
    if (primeraEsNombre && restoTraeNombre) fuente = primera;
  }

  const tokens = fuente.split(" ").filter(Boolean);
  const salida: string[] = [];
  let iniciado = false;

  for (const tokenBruto of tokens) {
    const token = tokenBruto.replace(/^[.,]+|[.,]+$/g, "");
    if (!token) continue;
    if (!iniciado) {
      // Ruido antes del nombre: “Es Ana”, “Buenas, Ana”, “la novia Ana”.
      if (esAntesDelNombre(token) || esTratamiento(token)) continue;
      if (esParticula(token)) continue;
      if (INICIAL_SUELTA.test(token)) continue;
      // Una relación antes del nombre describe a la persona, no la nombra.
      if (esRelacion(token)) continue;
      if (esPalabraNoNombre(token)) continue;
      iniciado = true;
      salida.push(token);
      continue;
    }
    // Después de iniciar: “y” une a otra persona y corta el nombre guardado.
    if (esConectorNombres(token) || esCorteRelacion(token)) break;
    if (esAntesDelNombre(token) || esTratamiento(token)) break;
    if (INICIAL_SUELTA.test(token)) continue;
    salida.push(token);
  }

  while (salida.length > 1 && esParticula(salida[salida.length - 1]!)) salida.pop();
  while (salida.length > 1 && esParticula(salida[0]!)) salida.shift();
  if (salida.length === 0 || salida.length > NOMBRE_MAX_TOKENS) return null;

  const nombre = salida
    .map((token, i) =>
      i > 0 && esParticula(token) ? token.toLocaleLowerCase("es-MX") : capitalizar(token),
    )
    .join(" ")
    .trim();
  if (nombre.length < NOMBRE_MIN_LARGO || nombre.length > NOMBRE_MAX_LARGO) {
    return null;
  }
  return nombre;
}

function esConectorNombres(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  return CONECTOR_NOMBRES.has(t);
}

/**
 * El mensaje nombra a un tercero (“es para mi hija Ximena”) y no al prospecto.
 * En ese caso el nombre no se guarda como contacto.
 */
export function nombreDeTercero(texto: string): boolean {
  return NOMBRE_DE_TERCERO.test(texto);
}

/**
 * La relación de tercero aparece antes que el nombre propuesto:
 * “Es para mi hija Ximena” sí, “Ana y mi esposo Luis” no.
 */
export function terceroAntesDelNombre(texto: string, nombre: string): boolean {
  const rel = NOMBRE_DE_TERCERO.exec(texto);
  if (!rel) return false;
  const idxNombre = texto.toLocaleLowerCase("es-MX").indexOf(nombre.toLocaleLowerCase("es-MX"));
  if (idxNombre < 0) return false;
  return rel.index < idxNombre;
}

/** Fragmento donde el prospecto se nombra a sí mismo (“… y yo Ana”). */
export function extraerAutorreferencia(texto: string): string | null {
  const m = AUTORREFERENCIA.exec(texto);
  return m?.[1]?.trim() ?? null;
}

export function esPosesivo(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  return POSESIVOS.has(t);
}

function esAntesDelNombre(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  if (!t) return true;
  if (PARTICULAS.has(t)) return false;
  return ANTES_DEL_NOMBRE.has(t);
}

function esCorteRelacion(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  if (!t) return true;
  // “de los Ángeles” no corta: la partícula pertenece al nombre compuesto.
  if (PARTICULAS.has(t)) return false;
  return CORTE_RELACION.has(t) || NO_NOMBRE.has(t);
}

/** Palabra de parentesco o rol (“la novia”, “mi hija”). */
function esRelacion(token: string): boolean {
  const t = stripAccents(token.toLowerCase()).replace(/[.,;:!?¡¿"'“”()]/g, "");
  return Boolean(t) && CORTE_RELACION.has(t);
}

/**
 * Veredicto final sobre un nombre ya normalizado.
 * Rechaza frases, catálogo, fechas, correos y teléfonos.
 */
export function esNombrePersona(valor: string | null | undefined): boolean {
  if (!valor) return false;
  const limpio = valor.trim().replace(/\s+/g, " ");
  if (limpio.length < NOMBRE_MIN_LARGO || limpio.length > NOMBRE_MAX_LARGO) {
    return false;
  }
  if (/[0-9@:/\\]/.test(limpio)) return false;
  if (/https?:/i.test(limpio)) return false;

  const tokens = limpio.split(" ");
  if (tokens.length > NOMBRE_MAX_TOKENS) return false;

  let significativos = 0;
  for (const token of tokens) {
    if (esParticula(token)) continue;
    if (!TOKEN_NOMBRE.test(token)) return false;
    if (INICIAL_SUELTA.test(token)) return false;
    if (TOKEN_COMPUESTO.test(token)) {
      if (esPalabraNoNombre(token)) return false;
      significativos += 1;
      continue;
    }
    const sinPunto = token.replace(/\./g, "");
    if (!SOLO_LETRAS.test(sinPunto)) return false;
    if (sinPunto.length < NOMBRE_MIN_LARGO) return false;
    if (esPalabraNoNombre(token)) return false;
    significativos += 1;
  }
  return significativos >= 1;
}

/**
 * ¿Todo el mensaje es el nombre? Se usa para aceptar un nombre suelto
 * aunque el paso enfocado sea otro.
 *
 * Solo importa lo que va *antes* del nombre: “Buenas, Ana” es un turno de
 * nombre; “quiero cotizar una boda para Ana” no, porque trae contenido antes.
 * Lo que sigue al nombre puede ser una aclaración (“Ana, la novia”) o una
 * segunda persona (“Ana y Luis”).
 */
export function mensajeEsSoloNombre(texto: string): boolean {
  const limpio = texto
    .replace(/[.,;:!?¡¿"“”()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpio) return false;
  // “soy de Monterrey” habla del origen, no del nombre.
  if (ORIGEN_NO_NOMBRE.test(limpio)) return false;
  const nombre = normalizarNombre(limpio);
  if (!nombre || !esNombrePersona(nombre)) return false;

  const tokens = limpio.split(" ").filter(Boolean);
  let iniciado = false;
  for (const tokenBruto of tokens) {
    const token = tokenBruto.replace(/^[.,]+|[.,]+$/g, "");
    if (!token) continue;
    if (!iniciado) {
      if (
        esAntesDelNombre(token) ||
        esTratamiento(token) ||
        esParticula(token) ||
        esRelacion(token) ||
        INICIAL_SUELTA.test(token)
      ) {
        continue;
      }
      // La primera palabra con contenido debe abrir el nombre.
      if (esPalabraNoNombre(token)) return false;
      iniciado = true;
      continue;
    }
    if (esConectorNombres(token)) break;
  }
  return iniciado;
}

/** Cuántas palabras del mensaje forman el nombre (para decidir si domina el turno). */
export function proporcionNombre(nombre: string, texto: string): number {
  const palabrasTexto = texto.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
  if (palabrasTexto === 0) return 0;
  const palabrasNombre = nombre
    .split(/\s+/)
    .filter((w) => !esParticula(w)).length;
  return palabrasNombre / palabrasTexto;
}
