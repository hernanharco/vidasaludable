import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";

/** Result of a single external command invocation. */
export interface CommandResult {
  code: number; // process exit code (127-style when the binary is missing)
  stdout: string;
  stderr: string;
}

/**
 * Runs `cmd args...` and resolves with its outcome.
 *
 * ENOENT (binary missing) resolves with `code: 127` instead of rejecting, so
 * every caller handles "binary unavailable" uniformly through `code !== 0`.
 */
export type CommandRunner = (cmd: string, args: string[]) => Promise<CommandResult>;

/** How long a failed `yt-dlp --version` check is trusted before re-checking. */
export const YTDLP_RECHECK_MS = 30_000;

/** Default runner backed by `node:child_process.execFile`. */
export const execCommandRunner: CommandRunner = (cmd, args) =>
  new Promise<CommandResult>((resolve) => {
    execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) {
        const rawCode: unknown = (err as { code?: unknown }).code;
        // err.code is a number for non-zero exits, the string 'ENOENT' when
        // the binary does not exist → report 127 (command not found).
        const code = typeof rawCode === "number" ? rawCode : 127;
        resolve({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? err.message ?? "") });
        return;
      }
      resolve({ code: 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
    });
  });

/** Last few lines of stderr — enough context without dumping full yt-dlp logs. */
export function tailStderr(stderr: string): string {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.slice(-3).join(" | ") || "sin detalles";
}

/**
 * Root cause of a failed yt-dlp extraction, derived from its own stderr.
 *
 * Why this exists: one generic "falló" message collapsed six unrelated
 * failures into one (prod incident 2026-11-22 — the admin was told to check
 * the URL and the installation, and neither was wrong). `unknown` is the
 * honest fallback: never assert a cause the log does not show.
 */
export type YtdlpFailureCause =
  | "anti_bot"
  | "cookies_invalid"
  | "auth_required"
  | "geo_blocked"
  | "unavailable"
  | "network"
  | "unknown";

/**
 * Ordered — first match wins, so the most specific signal must come first.
 * `anti_bot` leads because YouTube's own message also says "cookies" and
 * "sign in", which every later matcher would otherwise mis-claim.
 */
const FAILURE_MATCHERS: ReadonlyArray<{ cause: YtdlpFailureCause; pattern: RegExp }> = [
  { cause: "anti_bot", pattern: /sign in to confirm you.re not a bot/i },
  { cause: "cookies_invalid", pattern: /cookies? are no longer valid|cookies? (?:have )?expired/i },
  {
    cause: "auth_required",
    pattern: /private video|members-only|members only|join this channel|only available to/i,
  },
  {
    cause: "geo_blocked",
    pattern: /not available in your country|geo.?restrict|in your country by the uploader/i,
  },
  {
    cause: "unavailable",
    pattern: /video unavailable|this video is (?:not available|no longer available)|has been removed|does not exist/i,
  },
  {
    cause: "network",
    pattern:
      /timed out|timeout|temporary failure in name resolution|getaddrinfo|connection reset|network is unreachable|unable to download webpage/i,
  },
];

/** Classifies yt-dlp stderr into a cause. Pure — asserted by the media tests. */
export function classifyYtdlpFailure(stderr: string): YtdlpFailureCause {
  for (const { cause, pattern } of FAILURE_MATCHERS) {
    if (pattern.test(stderr)) return cause;
  }
  return "unknown";
}

/**
 * Builds the thrown message for a failed extraction, naming the actual cause
 * and its next action instead of blaming the URL and the installation.
 *
 * `action` is a verb phrase without the URL ("leer los metadatos"), so the
 * URL is printed exactly once per message.
 */
export function ytdlpFailureMessage(stderr: string, action: string, url: string): string {
  const detail = tailStderr(stderr);
  switch (classifyYtdlpFailure(stderr)) {
    case "anti_bot":
      return (
        `YouTube bloqueó la petición (verificación anti-bot) al ${action} de ${url}. ` +
        "La IP del servidor no la pasa: adquirí el contenido desde una máquina con sesión real " +
        `(p. ej. "yt-dlp --cookies-from-browser …") y subí la transcripción, o renová las cookies de YT_COOKIES_PATH. Detalle: ${detail}`
      );
    case "cookies_invalid":
      return (
        `Las cookies de YouTube configuradas en YT_COOKIES_PATH vencieron al ${action} de ${url}. ` +
        `Reexportá el archivo de cookies, o adquirí el contenido localmente. Detalle: ${detail}`
      );
    case "auth_required":
      return `${url} es privado o requiere sesión al ${action}. Detalle: ${detail}`;
    case "geo_blocked":
      return `${url} no está disponible en la región del servidor al ${action}. Detalle: ${detail}`;
    case "unavailable":
      return (
        `El video ${url} no existe o fue eliminado (no se pudo ${action}). ` +
        `Verificá la URL. Detalle: ${detail}`
      );
    case "network":
      return (
        `Fallo de red al ${action} de ${url} (timeout, DNS o conexión cortada). ` +
        `Puede ser transitorio: reintentá. Detalle: ${detail}`
      );
    default:
      return `yt-dlp falló al ${action} de ${url}. Detalle: ${detail}`;
  }
}

/**
 * Message for a configured-but-unreadable cookie master. Distinct from
 * `ytdlpFailureMessage`: this is a pre-flight configuration failure, so there
 * is no yt-dlp stderr to classify and no extraction is attempted at all.
 */
export function cookiesUnavailableMessage(path: string, reason: string): string {
  return (
    `No se pudo leer el archivo de cookies de YouTube (YT_COOKIES_PATH=${path}): ${reason}. ` +
    "No se intentó la extracción: sin cookies válidas YouTube bloquea la IP del servidor " +
    "(verificación anti-bot). Verificá que el archivo exista y que el volumen esté montado, " +
    "y reexportá las cookies si vencieron."
  );
}

/**
 * Cheap preflight for callers that must refuse work BEFORE claiming a slot
 * (the admin analyze route): throws the same cause-naming error as
 * `prepareCookies`, without copying and without touching the master. Unset env
 * is a no-op — the local dev path may legitimately run without cookies.
 */
export function assertCookieMasterReadable(): void {
  const path = process.env.YT_COOKIES_PATH?.trim();
  if (!path) return;
  try {
    // isFile() as well as R_OK: a readable DIRECTORY passes accessSync but
    // fails copyFileSync (EISDIR), which would let the request be claimed and
    // reproduce the 202-then-identical-error pattern the preflight exists to
    // prevent.
    if (!statSync(path).isFile()) {
      throw new Error("no es un archivo regular");
    }
    accessSync(path, constants.R_OK);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(cookiesUnavailableMessage(path, reason));
  }
}

/** `yt-dlp --version` failure message — the binary is a deploy dependency. */
export function ytdlpMissingMessage(detail: string): string {
  return (
    `No se encontró el binario 'yt-dlp' o no respondió (--version). Detalle: ${detail}. ` +
    "Instalalo en la imagen (python3 -m pip install 'yt-dlp[default]' curl_cffi) o subí la transcripción manualmente."
  );
}
