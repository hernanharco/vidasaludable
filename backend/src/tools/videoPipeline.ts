/**
 * Video pipeline CLI — `video:analyze` and `video:cut`.
 *
 * Usage (via package scripts, from the backend directory):
 *   pnpm video:analyze <youtube-url>   yt-dlp metadata + auto-subs (es, json3),
 *                                      Gemini segment analysis, persist
 *                                      `videos` + `video_segments` (status=analyzed).
 *   pnpm video:cut <videoId>           download the original once, cut every
 *                                      segment with ffmpeg (status=cut).
 *
 * All external processes (yt-dlp, ffmpeg) and the Gemini call go through
 * injectable dependencies (`runCli(argv, deps)`), so
 * backend/test/video-pipeline.test.ts runs the whole flow without network,
 * subprocesses or a real model.
 *
 * License gate (docs/video-permissions.md): cutting locally is allowed before
 * permission is granted; RE-UPLOADING clips to YouTube is not. The `cut`
 * command prints that reminder on every run.
 */

import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { Db } from "../db/client.js";
import { products } from "../db/schema.js";
import { createVideoService } from "../services/videoService.js";
import type { SegmentRow } from "../services/videoService.js";
import type { SymptomCandidate } from "../services/symptomMatcher.js";
import { matchSymptom } from "../services/symptomMatcher.js";
import type { Video } from "../db/schema.js";
import type { GeminiClient } from "../agent/gemini.js";
import { parseJson3Transcript, parseGeminiSegmentsResult, parseVideoId } from "./parsers.js";
import type { FfmpegClient, YtdlpClient, YtDlpMetadata } from "./media.js";
import {
  buildAnalyzeSystemPrompt,
  buildTranscriptMessage,
  geminiAnalysisFailure,
} from "./videoPrompts.js";
import type { AnalyzeCatalogProduct } from "./videoPrompts.js";
import { runCli } from "./videoCli.js";

// Public surface preserved (S6): the prompt builders and the CLI moved out,
// but every symbol this module exported before the move stays importable here.
export {
  type AnalyzeCatalogProduct,
  buildAnalyzeSystemPrompt,
  buildTranscriptMessage,
  geminiAnalysisFailure,
  runCli,
};
export type { CliDeps } from "./videoCli.js";

/**
 * backend package root, resolved from this file (src/tools → ../..). First
 * `..` consumes this file's own name; robust to cwd whether run via
 * `pnpm --dir backend` or `pnpm video:*`.
 */
const BACKEND_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const DEFAULT_CACHE_DIR = join(BACKEND_ROOT, "data", "cache");
export const DEFAULT_CLIPS_ROOT = join(BACKEND_ROOT, "data", "clips");

// ─── analyze orchestration ────────────────────────────────────────────

export interface AnalyzeVideoOptions {
  url: string;
  db: Db;
  gemini: GeminiClient;
  ytdlp: YtdlpClient;
  /** The assessment_symptoms vocabulary (the 95 rows), read from the DB. */
  vocabulary: SymptomCandidate[];
  /**
   * Pre-acquired json3 artifact (the raw `events` payload).
   *
   * When present, yt-dlp is NEVER invoked: no metadata call, no subtitle
   * download. The already-persisted `videos` row supplies speaker, title and
   * duration. This is the server-side escape hatch for bot-checked IPs — the
   * operator acquires the artifact on a machine with a real session and the
   * server only analyzes it.
   */
  transcript?: unknown;
  /** Cancellation forwarded to the Gemini request (see the analysis runner's
   * deadline): an abort kills the HTTP call instead of leaving it orphaned. */
  signal?: AbortSignal;
}

export interface AnalyzeResult {
  video: Video;
  /** Segment rows as the service exposes them: `symptomIds` (the analyzer's
   * resolved symptom travels as a source='pipeline' pair) + the derived
   * `condition`. */
  segments: SegmentRow[];
}

/**
 * Full `analyze` flow (pure orchestration over injected deps):
 * parse URL → yt-dlp metadata + json3 transcript → timed transcript →
 * Gemini → parseGeminiSegments (catalog refs injected, defensive product
 * validation) → matchSymptom per condition → persist one `videos` row
 * (status=analyzed) + one `video_segments` row per segment (enabled=0),
 * carrying the segment's product mentions + linked catalog refs (T5).
 *
 * Re-running on an existing youtubeId replaces its metadata and segments
 * (idempotent, mirroring the seed scripts) instead of failing on the unique
 * `youtube_id` index.
 */
export async function analyzeVideo(opts: AnalyzeVideoOptions): Promise<AnalyzeResult> {
  const { url, db, gemini, ytdlp, vocabulary, transcript, signal } = opts;

  const youtubeId = parseVideoId(url);
  if (!youtubeId) {
    throw new Error(
      `URL de YouTube no válida: "${url}". Ejemplo: https://www.youtube.com/watch?v=XXXXXXXXXXX`,
    );
  }

  const svc = createVideoService(db);
  const existing = svc.getVideoByYoutubeId(youtubeId);

  // Acquisition, two paths. Default: yt-dlp on THIS box. Injected: the caller
  // already has the json3 artifact, so no yt-dlp call happens at all and the
  // persisted row is the metadata source (prod incident 2026-11-22: the server
  // IP was bot-checked, so acquisition moved off the box).
  let meta: YtDlpMetadata;
  let rawTranscript: unknown;
  if (transcript !== undefined) {
    if (!existing) {
      throw new Error(
        `No hay un video registrado para ${url}: creá la fila con POST /admin/videos antes de analizar una transcripción inyectada.`,
      );
    }
    meta = {
      id: youtubeId,
      title: existing.title,
      durationS: existing.durationS ?? null,
      speaker: existing.speaker,
    };
    rawTranscript = transcript;
  } else {
    meta = await ytdlp.getMetadata(url);
    rawTranscript = await ytdlp.getTranscript(url);
  }

  const cues = parseJson3Transcript(rawTranscript);
  if (cues.length === 0) {
    throw new Error("No se encontró transcripción utilizable en el video (json3 vacío o ilegible).");
  }

  // T5: el catálogo (products table de ESTA base) se inyecta en el prompt y
  // ancla la validación de refs del parser (defensa anti-invención).
  const catalogProducts: AnalyzeCatalogProduct[] = db
    .select()
    .from(products)
    .all()
    .map((p) => ({ name: p.name, reference: p.reference }));

  // Duration falls back to the artifact's last cue: a hand-created row has no
  // duration_s (and yt-dlp metadata can omit it), and a 0 here would clamp
  // every segment away in parseGeminiSegments.
  const durationS =
    meta.durationS && meta.durationS > 0
      ? meta.durationS
      : Math.round(
          cues.reduce((max, cue) => Math.max(max, cue.startMs + cue.durMs), 0) / 1000,
        );
  const systemPrompt = buildAnalyzeSystemPrompt(
    vocabulary.map((s) => s.name_es),
    catalogProducts,
  );
  const userMessage = buildTranscriptMessage(cues, durationS);

  // A long tutorial yields dozens of segments. With no explicit cap the
  // provider default truncated the JSON mid-object (incident 2026-11-23) and
  // the parser could only report "unusable segments". Gemini Flash accepts a
  // 32K output budget; the gemma entries keep the default (gemini.ts gates it).
  const ANALYSIS_MAX_OUTPUT_TOKENS = 32768;

  let raw: string;
  try {
    raw = await gemini.generate({
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      maxOutputTokens: ANALYSIS_MAX_OUTPUT_TOKENS,
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    throw geminiAnalysisFailure(err);
  }

  const parsedResult = parseGeminiSegmentsResult(
    raw,
    durationS,
    catalogProducts.map((p) => p.reference),
  );
  if (parsedResult.segments.length === 0) {
    // Name the cause. The row message is the operator's only view, and the old
    // "JSON inválido o todos los segmentos descartados" hid which of the three
    // it was (truncated payload, discard rules, empty array).
    throw new Error(
      `Gemini devolvió una respuesta sin segmentos utilizables: ${parsedResult.problem ?? "causa desconocida"}.`,
    );
  }
  const parsed = parsedResult.segments;

  // Fix M1: the segment swap (delete old + insert new) runs as ONE atomic
  // replace BEFORE status/metadata updates — a mid-swap DB failure rolls
  // back (previous segments intact) and leaves status untouched (S3).
  //
  // Normalize each condition against the same vocabulary that was injected and
  // carry it as a `symptomIds` pair with source='pipeline' (segment-
  // multi-symptom T4): the S3 preservation rule (keep the segment's manual
  // symptoms, skip the pipeline's for those) lives in replaceSegments — no
  // overlap/merge logic is duplicated here.
  const replacementRows = parsed.map((seg) => {
    const hit = seg.condition ? matchSymptom(seg.condition, vocabulary) : null;
    return {
      symptomIds: hit ? [hit.id] : [],
      symptomSource: "pipeline" as const,
      startS: seg.startS,
      endS: seg.endS,
      title: seg.title,
      summary: seg.summary,
      enabled: 0,
      // T5: menciones crudas (todas) + solo las refs válidas del catálogo.
      mentionedProducts: seg.products.map((p) => p.mention),
      productReferences: seg.products.filter((p) => p.ref).map((p) => p.ref),
    };
  });

  let video = svc.getVideoByYoutubeId(youtubeId);
  if (video) {
    // Re-análisis: reemplaza los segmentos previos para no duplicar filas
    // (atómico — un fallo a mitad de swap no puede perder los existentes).
    const segments = svc.replaceSegments(video.id, replacementRows);
    video =
      svc.updateVideo(video.id, {
        speaker: meta.speaker,
        url,
        title: meta.title,
        durationS: durationS > 0 ? durationS : null,
        status: "analyzed",
      }) ?? video;
    return { video, segments };
  }

  video = svc.createVideo({
    speaker: meta.speaker,
    youtubeId,
    url,
    title: meta.title,
    durationS: durationS > 0 ? durationS : null,
    // Fix r2-L2: draft first — 'analyzed' is only ever set AFTER a successful
    // swap, so a failed replacement can't orphan an analyzed row with zero
    // segments (matches the "status untouched on failure" invariant).
    status: "draft",
  });
  const segments = svc.replaceSegments(video.id, replacementRows);
  video = svc.updateVideo(video.id, { status: "analyzed" }) ?? video;
  return { video, segments };
}

// ─── cut orchestration ────────────────────────────────────────────────

export interface CutVideoDeps {
  db: Db;
  ytdlp: YtdlpClient;
  ffmpeg: FfmpegClient;
  /** Directory for the cached originals (default: backend/data/cache). */
  cacheDir?: string;
  /** Root for generated clips (default: backend/data/clips). */
  clipsRoot?: string;
}

export interface CutVideoResult {
  video: Video;
  clips: Array<{ segmentId: number; path: string }>;
}

/**
 * Full `cut` flow (pure orchestration over injected deps): load video +
 * segments (refuse when none), preflight binaries, download the original ONCE
 * to `<cacheDir>/<youtubeId>.mp4`, cut each segment to
 * `<clipsRoot>/<videoId>/<segmentId>.mp4` via `buildFfmpegArgs`, then promote
 * the video to `status=cut`.
 */
export async function cutVideo(videoId: number, deps: CutVideoDeps): Promise<CutVideoResult> {
  const { db, ytdlp, ffmpeg } = deps;
  const cacheDir = deps.cacheDir ?? DEFAULT_CACHE_DIR;
  const clipsRoot = deps.clipsRoot ?? DEFAULT_CLIPS_ROOT;

  const svc = createVideoService(db);
  const video = svc.listVideos().find((v) => v.id === videoId);
  if (!video) {
    throw new Error(`No existe el video con id ${videoId}. Ejecuta primero video:analyze.`);
  }
  const segments = svc
    .listSegments()
    .filter((s) => s.videoId === videoId)
    .sort((a, b) => a.startS - b.startS || a.id - b.id);
  if (segments.length === 0) {
    throw new Error(`El video ${videoId} no tiene segmentos para recortar (ejecuta primero video:analyze).`);
  }

  // Preflight: fallar pronto y con mensaje claro si falta un binario.
  await ytdlp.getVersion();
  await ffmpeg.getVersion();

  const inputPath = join(cacheDir, `${video.youtubeId}.mp4`);
  await ytdlp.downloadVideo(video.url, inputPath);

  const clips: Array<{ segmentId: number; path: string }> = [];
  for (const seg of segments) {
    const output = join(clipsRoot, String(videoId), `${seg.id}.mp4`);
    await ffmpeg.cut(inputPath, output, seg.startS, seg.endS);
    clips.push({ segmentId: seg.id, path: output });
  }

  svc.updateVideo(videoId, { status: "cut" });
  const updated = svc.getVideoByYoutubeId(video.youtubeId) ?? video;
  return { video: updated, clips };
}

// Allow `tsx src/tools/videoPipeline.ts …` to run directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
}
