/**
 * External-process access for the video pipeline: yt-dlp and ffmpeg.
 *
 * Every external process goes through an injectable `CommandRunner`, so tests
 * exercise the real client logic (argument construction, error handling) with
 * a fake runner and never spawn a subprocess or touch the network.
 *
 * Failure messages are in Spanish (CLI contract) and are thrown, not printed:
 * `runCli` is responsible for rendering them and choosing the exit code.
 */

// The implementation lives in ./commandRunner.js, ./ytdlp.js and ./ffmpeg.js
// (split for file-size limits, T4).
// Explicit re-exports — the public surface must stay identical.
export type { CommandResult, CommandRunner, YtdlpFailureCause } from "./commandRunner.js";
export type { YtDlpMetadata, YtdlpClient } from "./ytdlp.js";
export type { FfmpegClient } from "./ffmpeg.js";
export {
  assertCookieMasterReadable,
  classifyYtdlpFailure,
  execCommandRunner,
} from "./commandRunner.js";
export { assertYtdlpAvailable, createYtdlpClient, createYtdlpPreflight } from "./ytdlp.js";
export { buildFfmpegArgs, createFfmpegClient } from "./ffmpeg.js";
