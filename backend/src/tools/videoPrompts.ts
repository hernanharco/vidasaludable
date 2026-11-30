/**
 * Pure prompt builders and the Gemini failure mapper for the analyze stage.
 * Moved verbatim from `videoPipeline.ts` (T18, file-size refactor); the
 * pipeline re-exports these symbols so the public import surface is unchanged.
 */

import type { TimedCue } from "./parsers.js";

// ─── Prompt builders (pure, exported for tests) ───────────────────────

/** Catalog product injected into the analyze prompt (name + reference). */
export interface AnalyzeCatalogProduct {
  name: string;
  reference: string;
}

/**
 * System prompt for the segment analyzer:
 * (a) injects the full condition vocabulary (the 95 `assessment_symptoms.name_es`
 *     rows read from the DB), (b) injects the CATALOG (T5: name + reference per
 *     product, read from the `products` table of the same DB), (c) demands
 *     STRICT JSON only, no fences, with the exact `segments[]` shape — now
 *     including the per-segment `products[]` array, (d) requires boundaries
 *     aligned to the timed transcript lines passed in the user message,
 *     (e) Spanish output, no diagnosis language.
 */
export function buildAnalyzeSystemPrompt(
  vocabulary: string[],
  catalog: AnalyzeCatalogProduct[],
): string {
  const vocabBlock =
    vocabulary.length > 0 ? vocabulary.map((name) => `- ${name}`).join("\n") : "(vacío)";
  const catalogBlock =
    catalog.length > 0
      ? catalog.map((p) => `- [${p.reference}] ${p.name}`).join("\n")
      : "(vacío)";
  return [
    "Eres un analizador de videos educativos de salud.",
    "Tu ÚNICA salida debe ser JSON válido (un solo objeto, sin explicaciones, sin texto antes o después, SIN cercas de Markdown tipo ```).",
    'Formato exacto: {"segments":[{"start_s":<enteros>,"end_s":<enteros>,"title":"...","summary":"...","condition":"<una entrada del vocabulario o vacío>","products":[{"mention":"<nombre verbatim del producto>","ref":"<referencia del catálogo o vacío>"}]}]}',
    "Cada segmento debe empezar y terminar EXACTAMENTE en las marcas de tiempo de las líneas de la transcripción temporizada que te pasan en el mensaje del usuario: usa esos valores enteros en segundos como start_s/end_s, con 0 <= start_s < end_s <= duración del video.",
    "Escribe title, summary y condition en español.",
    "No uses lenguaje diagnóstico ni de tratamiento médico: describe de qué habla cada segmento.",
    'En "condition" usa EXACTAMENTE una entrada de este vocabulario (sin añadir ni quitar texto) o cadena vacía si el segmento no corresponde a ninguna:',
    vocabBlock,
    'En "products" lista SOLO los productos que el educador mencione de forma oral en el segmento: "mention" es el nombre EXACTAMENTE como él lo dice (verbatim, sin inventar). Para "ref": si el producto mencionado CORRESPONDE a uno de la lista de abajo — aunque el educador use un nombre corto o coloquial, p. ej. "Cal Mag" o "doble X" — copia EXACTAMENTE su referencia de la lista; si NO corresponde a ningún producto de la lista, deja "ref" vacío. NO inventes productos ni referencias.',
    "PRODUCTOS DEL CATÁLOGO (referencias válidas):",
    catalogBlock,
  ].join("\n");
}

/**
 * User message for the analyzer: the full timed transcript, line by line, so
 * the model can align segment boundaries to real transcript timestamps.
 */
export function buildTranscriptMessage(cues: TimedCue[], durationS: number): string {
  const lines = cues.map((cue) => `[${(cue.startMs / 1000).toFixed(1)}s] ${cue.text}`);
  return [
    `Video educativo de salud. Duración total: ${durationS > 0 ? `${durationS} segundos` : "desconocida"}.`,
    "",
    "Transcripción temporizada (línea a línea, con su marca de tiempo en segundos):",
    ...lines,
    "",
    "Devuelve el JSON de segmentos alineado a estas marcas de tiempo.",
  ].join("\n");
}

/**
 * Maps a Gemini client failure to the actionable message the admin row shows.
 *
 * `videos.analysis_error` is the ONLY surface the operator sees (the row in
 * /admin/videos), so the message must name the decision and not the jerga of the
 * HTTP client: overload (503 → retry in a few minutes), spent quota (429 → wait
 * for the daily reset or use another key) or configuration (400/401/403 → fix
 * the key/model). A 404 is a configuration bug, not an outage: the chain names
 * models this account does not have (renamed, deprecated, typo).
 * Before this, both 429 and 503 showed up as "transient HTTP
 * <n>", which are opposite instructions (incident 2026-11-23).
 *
 * The original error is kept as `cause` so the analysis runner can log the full
 * chain (models tried, attempt counts, Google's status).
 */
export function geminiAnalysisFailure(err: unknown): Error {
  const detail = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number } | null)?.status;
  const cause = err instanceof Error ? err : undefined;

  if (status === 503) {
    return new Error(
      "Gemini está sobrecargado (HTTP 503): ningún modelo respondió. " +
        "Es transitorio — reintentá el análisis en unos minutos.",
      { cause },
    );
  }
  if (status === 429) {
    return new Error(
      "Se agotó la cuota de Gemini en todos los modelos (HTTP 429). " +
        "Esperá el reinicio de la cuota diaria o configurá otra GEMINI_API_KEY.",
      { cause },
    );
  }
  if (status === 404) {
    return new Error(
      "Ningún modelo configurado existe en esta cuenta (HTTP 404): revisá GEMINI_MODELS / GEMINI_MODEL.",
      { cause },
    );
  }
  if (status === 400 || status === 401 || status === 403) {
    return new Error(
      `Gemini rechazó la petición (HTTP ${status}): revisá GEMINI_API_KEY y el modelo configurado.`,
      { cause },
    );
  }
  return new Error(`Gemini falló al analizar la transcripción: ${detail}`, { cause });
}
