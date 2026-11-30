import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { CommandRunner } from "./commandRunner.js";
import { execCommandRunner, tailStderr } from "./commandRunner.js";

/**
 * Exact ffmpeg argument array for a frame-accurate re-encode cut
 * (`-y` overwrite first — re-cuts never prompt/fail on an existing clip —
 * then `-ss`/`-to` before `-i`, libx264 + aac). Pure — asserted verbatim by
 * backend/test/video-pipeline.test.ts.
 */
export function buildFfmpegArgs(input: string, output: string, startS: number, endS: number): string[] {
  return [
    "-y",
    "-ss",
    String(startS),
    "-to",
    String(endS),
    "-i",
    input,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-c:a",
    "aac",
    output,
  ];
}

/** Injectable ffmpeg access. Tests inject fakes; production uses createFfmpegClient. */
export interface FfmpegClient {
  /** `ffmpeg -version` preflight — throws a Spanish error when missing. */
  getVersion(): Promise<string>;
  /** Cut `input` between `startS`/`endS` into `output` (creates the output dir). */
  cut(input: string, output: string, startS: number, endS: number): Promise<void>;
}

/** Real ffmpeg client. `runner` is injectable for tests. */
export function createFfmpegClient(runner: CommandRunner = execCommandRunner): FfmpegClient {
  return {
    async getVersion(): Promise<string> {
      const res = await runner("ffmpeg", ["-version"]);
      if (res.code !== 0) {
        throw new Error(
          `No se encontró el binario 'ffmpeg' o no respondió (-version). Instálalo e inténtalo de nuevo. Detalle: ${tailStderr(res.stderr)}`,
        );
      }
      return res.stdout.trim();
    },

    async cut(input: string, output: string, startS: number, endS: number): Promise<void> {
      await mkdir(dirname(output), { recursive: true });
      const res = await runner("ffmpeg", buildFfmpegArgs(input, output, startS, endS));
      if (res.code !== 0) {
        throw new Error(
          `ffmpeg falló al recortar [${startS}s–${endS}s] de ${input}. Detalle: ${tailStderr(res.stderr)}`,
        );
      }
    },
  };
}
