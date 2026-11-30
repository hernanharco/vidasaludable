/**
 * Pure parsers for the video pipeline — no I/O, no subprocess, no network.
 *
 * - `parseVideoId`: extracts the YouTube id from the supported URL forms.
 * - `parseJson3Transcript`: turns a yt-dlp json3 subtitle payload into timed
 *   text lines (the "transcript line timestamps" the analyzer must align to).
 * - `parsePanelTranscript`: turns the human-readable text copied from
 *   YouTube's "Transcripción" panel into a json3-shaped object, so an
 *   operator can paste what the YouTube UI shows instead of the artifact.
 * - `parseGeminiSegments`: defensively turns the model's raw reply into
 *   validated segments (fences stripped, bounds coerced/clamped, junk dropped)
 *   including the per-segment product mentions linked to the injected catalog.
 */

// The implementation lives in ./parsers/ (split for file-size limits, T3).
// Explicit re-exports — the public surface must stay identical.
export type {
  TimedCue,
  ParsedProduct,
  ParsedSegment,
  PanelTranscriptJson,
  SegmentsParseResult,
} from "./parsers/types.js";
export { parseVideoId } from "./parsers/videoId.js";
export { parseJson3Transcript, parsePanelTranscript } from "./parsers/transcript.js";
export { parseGeminiSegmentsResult, parseGeminiSegments } from "./parsers/geminiSegments.js";
