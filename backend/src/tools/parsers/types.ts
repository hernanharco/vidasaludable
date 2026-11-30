/** One timed transcript line, in milliseconds (json3 native unit). */
export interface TimedCue {
  startMs: number;
  durMs: number;
  text: string;
}

/** One product mention inside a segment (T5), already validated. */
export interface ParsedProduct {
  mention: string; // verbatim (trimmed) product name the educator said
  ref: string; // catalog ref — "" when the ref was empty or NOT in the catalog
}

/** One validated segment produced by the analyzer (integer seconds). */
export interface ParsedSegment {
  startS: number;
  endS: number;
  title: string;
  summary: string;
  condition: string;
  products: ParsedProduct[]; // T5: mentions extracted from this segment
}
/**
 * A json3-shaped payload produced from a pasted YouTube panel transcript.
 * Structurally identical to the yt-dlp json3 subset the pipeline consumes,
 * so `parseJson3Transcript` accepts it unchanged.
 */
export interface PanelTranscriptJson {
  events: Array<{
    tStartMs: number;
    dDurationMs: number;
    segs: Array<{ utf8: string }>;
  }>;
}
/**
 * Defensively parse the raw Gemini reply into validated segments.
 *
 * - Strips ``` fences (with or without a `json` language tag) and, as a last
 *   resort, the outermost `{...}` span.
 * - Invalid JSON / non-array payload → `[]` with a warning (never throws).
 * - Coerces bounds to integers, drops non-finite/swapped/out-of-range bounds
 *   and empty titles, and clamps `end_s` to `durationS` when known
 *   (`durationS <= 0` means "duration unknown" → no clamping).
 * - Products (T5): each `products[]` entry must be an object with a non-empty
 *   trimmed string `mention`. The `ref` survives ONLY when it exists in
 *   `catalogRefs` — the refs injected into the analyze prompt from the
 *   products table. Defensive by design: an unknown/empty ref is dropped
 *   (kept as `""`), the mention stays raw. Entries are skipped outright when
 *   the mention is missing/blank, whatever the ref says.
 */
export interface SegmentsParseResult {
  /** Every segment that survived validation. */
  segments: ParsedSegment[];
  /**
   * Why `segments` is empty, or `null` when at least one survived. The caller
   * puts this in the row message: the old single "sin segmentos utilizables"
   * string could not tell a truncated reply from bounds that ate every segment.
   */
  problem: string | null;
  /** Raw reply length in characters (diagnostics only). */
  rawLength: number;
}
