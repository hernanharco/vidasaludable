/**
 * CLI for the video pipeline — `analyze` and `cut` subcommands.
 * Moved verbatim from `videoPipeline.ts` (T18, file-size refactor); the
 * pipeline re-exports `runCli` and `CliDeps` so tests keep resolving them
 * from the original path.
 */

import { createDatabase } from "../db/client.js";
import type { Db } from "../db/client.js";
import { migrate } from "../db/migrate.js";
import { assessmentSymptoms } from "../db/assessmentSchema.js";
import { createGeminiClient } from "../agent/gemini.js";
import type { GeminiClient } from "../agent/gemini.js";
import { parseSegmentProductList } from "../services/videoService.js";
import { parseVideoId } from "./parsers.js";
import { createFfmpegClient, createYtdlpClient } from "./media.js";
import type { FfmpegClient, YtdlpClient } from "./media.js";
import { analyzeVideo, cutVideo } from "./videoPipeline.js";

// ─── CLI ──────────────────────────────────────────────────────────────

export interface CliDeps {
  /** Injected DB (tests use :memory:). Default: SQLITE_PATH ?? ./data/dev.sqlite. */
  db?: Db;
  /** Injected Gemini client. Default: createGeminiClient() (reads GEMINI_API_KEY). */
  gemini?: GeminiClient;
  /** Injected yt-dlp client. Default: createYtdlpClient(). */
  ytdlp?: YtdlpClient;
  /** Injected ffmpeg client. Default: createFfmpegClient(). */
  ffmpeg?: FfmpegClient;
  /** Injected env (tests). Default: process.env. */
  env?: NodeJS.ProcessEnv;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  cacheDir?: string;
  clipsRoot?: string;
}

const HELP_LINES = [
  "Uso: videoPipeline.ts <comando> [argumentos]",
  "",
  "Comandos:",
  '  analyze <youtube-url>   Metadatos + transcripción (yt-dlp), análisis con Gemini',
  "                          y persistencia de videos + video_segments (status=analyzed).",
  "  cut <videoId>           Descarga el original una vez y recorta cada segmento",
  "                          con ffmpeg (status=cut).",
  "",
  "Opciones:",
  "  -h, --help, help        Muestra esta ayuda.",
  "",
  "Variables de entorno:",
  "  SQLITE_PATH             Ruta de la base SQLite (default ./data/dev.sqlite)",
  "  GEMINI_API_KEY          Obligatoria para analyze.",
  "",
  "Recordatorio: subir clips a YouTube exige permiso escrito del titular",
  "(docs/video-permissions.md). El corte local está permitido.",
];

function printHelp(out: (line: string) => void): void {
  for (const line of HELP_LINES) out(line);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * CLI entry. `argv` = process.argv.slice(2) when invoked as a script.
 * Returns the process exit code (0 ok, 1 runtime failure, 2 usage error)
 * instead of exiting, so tests drive it in-process.
 */
export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.stdout ?? console.log;
  const err = deps.stderr ?? console.error;
  const env = deps.env ?? process.env;
  const [cmd, ...rest] = argv;

  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    printHelp(out);
    return 0;
  }

  if (cmd === "analyze") {
    const url = rest[0];
    if (!url) {
      err("Falta la URL del video de YouTube.");
      err("Uso: video:analyze <youtube-url>");
      return 2;
    }
    if (!parseVideoId(url)) {
      err(`video:analyze — error: URL de YouTube no válida: "${url}". Ejemplo: https://www.youtube.com/watch?v=XXXXXXXXXXX`);
      return 1;
    }
    try {
      const gemini = deps.gemini ?? createGeminiClient({ apiKey: env.GEMINI_API_KEY });
      if (!gemini.isConfigured()) {
        err(
          "video:analyze — error: falta la variable de entorno GEMINI_API_KEY. Configúrala (ver .env.example) para usar video:analyze.",
        );
        return 1;
      }
      const db = deps.db ?? createDatabase(env.SQLITE_PATH ?? "./data/dev.sqlite");
      const ownsDb = !deps.db;
      try {
        await migrate(db);
        const vocabulary = db
          .select()
          .from(assessmentSymptoms)
          .all()
          .map((r) => ({ id: r.id, name_es: r.nameEs }));
        const ytdlp = deps.ytdlp ?? createYtdlpClient();
        const { video, segments } = await analyzeVideo({ url, db, gemini, ytdlp, vocabulary });
        out(`video:analyze — video id=${video.id} (${video.status}) "${video.title}"`);
        out(`  YouTube: ${video.url}`);
        out(`  Speaker: ${video.speaker}${video.durationS ? ` · ${video.durationS}s` : ""}`);
        for (const seg of segments) {
          // The condition shown by the CLI is the DERIVED join text ("A / B").
          const cond = seg.condition
            ? ` (${seg.condition}${seg.symptomIds.length > 0 ? `, symptomIds=${seg.symptomIds.join(",")}` : ""})`
            : " (sin condición asignada)";
          // T5: productos mencionados en el segmento (menciones crudas y
          // refs válidas del catálogo) — visibles en la salida del CLI.
          const mentions = parseSegmentProductList(seg.mentionedProducts);
          const refs = parseSegmentProductList(seg.productReferences);
          const prod =
            mentions.length > 0 || refs.length > 0
              ? ` · productos: ${mentions.join(", ")}${refs.length > 0 ? ` · refs: ${refs.join(", ")}` : ""}`
              : "";
          out(`  - #${seg.id} [${seg.startS}–${seg.endS}s] ${seg.title}${cond}${prod}`);
        }
        out(
          `video:analyze — ${segments.length} segmento(s) creados con enabled=0 (aprueba en el CRM para habilitarlos en chat).`,
        );
      } finally {
        if (ownsDb) db.$client.close();
      }
      return 0;
    } catch (e) {
      err(`video:analyze — error: ${errorMessage(e)}`);
      return 1;
    }
  }

  if (cmd === "cut") {
    const idArg = rest[0];
    if (!idArg) {
      err("Falta el id del video.");
      err("Uso: video:cut <videoId>");
      return 2;
    }
    if (!/^\d+$/.test(idArg)) {
      err(`"${idArg}" no es un id de video válido (se espera un número entero).`);
      err("Uso: video:cut <videoId>");
      return 2;
    }
    try {
      const db = deps.db ?? createDatabase(env.SQLITE_PATH ?? "./data/dev.sqlite");
      const ownsDb = !deps.db;
      try {
        await migrate(db);
        const ytdlp = deps.ytdlp ?? createYtdlpClient();
        const ffmpeg = deps.ffmpeg ?? createFfmpegClient();
        const { video, clips } = await cutVideo(Number(idArg), {
          db,
          ytdlp,
          ffmpeg,
          cacheDir: deps.cacheDir,
          clipsRoot: deps.clipsRoot,
        });
        for (const clip of clips) out(`Recorte generado: ${clip.path}`);
        out(`video:cut — video ${video.id} → status=${video.status} (${clips.length} clip(s)).`);
        out(
          "RECORDATORIO: la subida de clips a YouTube exige permiso escrito del titular del contenido (docs/video-permissions.md). El corte local está permitido.",
        );
      } finally {
        if (ownsDb) db.$client.close();
      }
      return 0;
    } catch (e) {
      err(`video:cut — error: ${errorMessage(e)}`);
      return 1;
    }
  }

  err(`Subcomando desconocido: "${cmd}".`);
  printHelp(err);
  return 2;
}
