import { copyFileSync, existsSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CommandResult, CommandRunner } from "./commandRunner.js";
import {
  cookiesUnavailableMessage,
  execCommandRunner,
  tailStderr,
  ytdlpFailureMessage,
  ytdlpMissingMessage,
  YTDLP_RECHECK_MS,
} from "./commandRunner.js";
import { parseVideoId } from "./parsers.js";

/**
 * Preflight factory for the `yt-dlp` binary: one `--version` spawn per instance
 * while it succeeds; a failure is re-checked after a short TTL instead of
 * spawning on every admin click. Separate instances keep independent memos, so
 * tests never share state with production.
 */
export function createYtdlpPreflight(runner: CommandRunner = execCommandRunner): () => Promise<void> {
  let verified = false;
  let failedAt = 0;
  return async () => {
    if (verified) return;
    if (failedAt !== 0 && Date.now() - failedAt < YTDLP_RECHECK_MS) {
      throw new Error(ytdlpMissingMessage("verificación reciente fallida"));
    }
    const res = await runner("yt-dlp", ["--version"]);
    if (res.code !== 0) {
      failedAt = Date.now();
      throw new Error(ytdlpMissingMessage(tailStderr(res.stderr) || `exit ${res.code}`));
    }
    verified = true;
  };
}

/** Process-wide default used by the admin analyze preflight. */
export const assertYtdlpAvailable = createYtdlpPreflight();

/** Normalized `yt-dlp -J` metadata. */
export interface YtDlpMetadata {
  id: string;
  title: string;
  durationS: number | null; // integer seconds, null when unknown
  speaker: string; // from `uploader`
}

/** Injectable yt-dlp access. Tests inject fakes; production uses createYtdlpClient. */
export interface YtdlpClient {
  /** `yt-dlp --version` preflight — throws a Spanish error when missing. */
  getVersion(): Promise<string>;
  /** `yt-dlp -J <url>` → title / duration / uploader (speaker). */
  getMetadata(url: string): Promise<YtDlpMetadata>;
  /**
   * `yt-dlp --skip-download --write-auto-subs --sub-langs es --sub-format
   * json3 -o <tmpdir>/%(id)s <url>` → the raw json3 payload. Owns the temp
   * dir lifecycle (created with mkdtemp, removed after reading).
   */
  getTranscript(url: string): Promise<unknown>;
  /** `yt-dlp -f "bv*+ba/b" -o <output> <url>` — download the original once. */
  downloadVideo(url: string, output: string): Promise<void>;
}

/** Real yt-dlp client. `runner` is injectable for tests. */
export function createYtdlpClient(runner: CommandRunner = execCommandRunner): YtdlpClient {
  // yt-dlp ≥2026.10 needs a JS runtime to solve YouTube's challenges
  // (EJS); without it extraction fails with "No supported JavaScript
  // runtime" (the I2 finding of the admin-video-analyze verification, which
  // surfaced as a real prod failure). `node` ships in the image and is on
  // PATH; --version needs no runtime, extraction calls all get the flag.
  const jsRuntime = ["--js-runtimes", "node"] as const;
  // yt-dlp plan B for datacenter IPs (prod incident 2026-10-25): YouTube
  // bot-checks Hetzner's IP and impersonation alone does NOT pass it —
  // verified probes; only authenticated sessions work.
  //
  // COOKIE-JAR TRAP (prod incident 2026-10-26): `--cookies FILE` is a
  // read-AND-DUMP target — on exit yt-dlp rewrites the jar and the dump
  // PRUNES the Google auth family (26 → 13 cookies on the first successful
  // run; SID, __Secure-1PSID, LOGIN_INFO… silently gone → the next run is
  // bot-checked again). A read-only file crashes instead (OSError 30). So
  // the master file (env YT_COOKIES_PATH, rw volume, NEVER in git) must
  // NEVER be the --cookies target: every extraction copies it to a
  // disposable "<path>.run" sibling, passes that, and removes the copy
  // afterwards — the master stays byte-identical run after run. Unset env →
  // no flag, behavior unchanged (local runs on a residential IP may pass
  // without cookies). Configured but unreadable → throws (see the catch).
  const prepareCookies = (): { args: string[]; dispose: () => void } => {
    const path = process.env.YT_COOKIES_PATH?.trim();
    if (!path) return { args: [], dispose: () => {} };
    const run = `${path}.run`;
    try {
      copyFileSync(path, run);
    } catch (err) {
      // Configured but unusable (prod incident 2026-11-22): the old behavior
      // ran WITHOUT cookies, which on a datacenter IP guarantees YouTube's
      // bot-check — so the CRM stored a failure that named neither the cookies
      // nor the file, and every admin retry reproduced it. Abort before
      // spawning yt-dlp so the stored message is the real cause. The master
      // path is still never created, written or pruned: the copy failed, so no
      // extraction is attempted at all.
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(cookiesUnavailableMessage(path, reason));
    }
    return {
      args: ["--cookies", run],
      dispose: () => {
        try {
          rmSync(run, { force: true });
        } catch {
          // best effort — a leftover .run is overwritten next run
        }
      },
    };
  };
  return {
    async getVersion(): Promise<string> {
      const res = await runner("yt-dlp", ["--version"]);
      if (res.code !== 0) {
        throw new Error(
          `No se encontró el binario 'yt-dlp' o no respondió (--version). Instálalo (p. ej. \"python3 -m pip install yt-dlp\") e inténtalo de nuevo. Detalle: ${tailStderr(res.stderr)}`,
        );
      }
      return res.stdout.trim();
    },

    async getMetadata(url: string): Promise<YtDlpMetadata> {
      const cookies = prepareCookies();
      let res: CommandResult;
      try {
        res = await runner("yt-dlp", [...jsRuntime, ...cookies.args, "-J", url]);
      } finally {
        cookies.dispose();
      }
      if (res.code !== 0) {
        throw new Error(ytdlpFailureMessage(res.stderr, "leer los metadatos", url));
      }
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(res.stdout) as Record<string, unknown>;
      } catch {
        throw new Error("yt-dlp devolvió metadatos ilegibles (JSON inválido).");
      }

      const id =
        typeof data.id === "string" && data.id.trim()
          ? data.id.trim()
          : parseVideoId(url);
      if (!id) throw new Error("yt-dlp no devolvió el id del video.");

      const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Sin título";
      const durationRaw = Number(data.duration);
      const durationS = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : null;
      const speaker =
        typeof data.uploader === "string" && data.uploader.trim() ? data.uploader.trim() : "Desconocido";

      return { id, title, durationS, speaker };
    },

    async getTranscript(url: string): Promise<unknown> {
      // Cookies first: a broken configuration must abort BEFORE any side
      // effect (temp dir, subprocess), so a failed acquisition leaks nothing.
      const cookies = prepareCookies();
      let dir: string | undefined;
      try {
        // Inside the try: the .run copy holds the live YouTube session, so a
        // failing mkdtemp must still reach the dispose() below.
        dir = await mkdtemp(join(tmpdir(), "video-subs-"));
        const res = await runner("yt-dlp", [
          ...jsRuntime,
          ...cookies.args,
          "--skip-download",
          "--write-auto-subs",
          "--sub-langs",
          "es",
          "--sub-format",
          "json3",
          "-o",
          join(dir, "%(id)s"),
          url,
        ]);
        if (res.code !== 0) {
          throw new Error(ytdlpFailureMessage(res.stderr, "descargar los subtítulos", url));
        }
        const files = await readdir(dir);
        const subFile = files.find((f) => f.endsWith(".json3"));
        if (!subFile) {
          throw new Error(
            "No se encontró transcripción: el video no tiene subtítulos automáticos en español (formato json3).",
          );
        }
        const rawText = await readFile(join(dir, subFile), "utf8");
        try {
          return JSON.parse(rawText);
        } catch {
          throw new Error("El archivo de subtítulos json3 está dañado y no se pudo interpretar.");
        }
      } finally {
        cookies.dispose();
        if (dir) await rm(dir, { recursive: true, force: true });
      }
    },

    async downloadVideo(url: string, output: string): Promise<void> {
      // Same ordering rule as getTranscript: fail on the cookie master before
      // creating a cache directory for a download that will never start.
      const cookies = prepareCookies();
      let res: CommandResult;
      try {
        // Inside the try for the same reason: a failing mkdir must not strand
        // the credential-bearing .run copy.
        await mkdir(dirname(output), { recursive: true });
        res = await runner("yt-dlp", [
          ...jsRuntime,
          ...cookies.args,
          "-f",
          "bv*+ba/b",
          "-o",
          output,
          url,
        ]);
      } finally {
        cookies.dispose();
      }
      if (res.code !== 0) {
        throw new Error(
          `yt-dlp falló al descargar el video original a ${output}. Detalle: ${tailStderr(res.stderr)}`,
        );
      }
      if (!existsSync(output)) {
        throw new Error(`yt-dlp terminó pero el archivo ${output} no existe.`);
      }
    },
  };
}
