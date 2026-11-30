import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { count, eq } from "drizzle-orm";
import { videoSegments } from "../../db/schema.js";
import type { NewVideo } from "../../db/schema.js";
import { parseVideoId, parsePanelTranscript } from "../../tools/parsers.js";
import { AnalysisPreflightError } from "../../services/analysisPreflight.js";
import type { AdminServices } from "./services.js";

/** Allowed `videos.status` values — the pipeline lifecycle state machine. */
const VIDEO_STATUSES = ["draft", "analyzed", "cut", "published"] as const;

type VideoStatus = (typeof VIDEO_STATUSES)[number];

function isVideoStatus(value: string): value is VideoStatus {
  return (VIDEO_STATUSES as readonly string[]).includes(value);
}

export function registerVideoRoutes(app: Hono, db: Db, { videoService, analysisRunner, analysisPreflight }: AdminServices): void {
  // --- Videos (educational video library): list, create, edit. Delete is
  // FK-guarded — see DELETE /videos/:id below. ---
  app.get("/videos", (c) => c.json({ videos: videoService.listVideos() }));

  app.post("/videos", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const speaker = String(body.speaker ?? "").trim();
    const title = String(body.title ?? "").trim();
    const url = String(body.url ?? "").trim();
    if (!speaker) return c.json({ error: "missing field: speaker" }, 400);
    if (!title) return c.json({ error: "missing field: title" }, 400);
    if (!url) return c.json({ error: "missing field: url" }, 400);
    // `url` is the admin input; the youtubeId is DERIVED via parseVideoId.
    const youtubeId = parseVideoId(url);
    if (!youtubeId) {
      return c.json(
        {
          error:
            "url de YouTube no reconocida: usá youtube.com/watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID, /live/ID o el ID solo",
        },
        400,
      );
    }
    if (videoService.getVideoByYoutubeId(youtubeId)) {
      return c.json({ error: "youtubeId already exists" }, 409);
    }
    const input: NewVideo = { speaker, title, url, youtubeId };
    if (body.durationS != null) {
      const durationS = Number(body.durationS);
      if (!Number.isInteger(durationS) || durationS < 0) {
        return c.json({ error: "durationS must be a non-negative integer" }, 400);
      }
      input.durationS = durationS;
    }
    if (body.status != null) {
      const status = String(body.status);
      if (!isVideoStatus(status)) {
        return c.json({ error: "status must be draft, analyzed, cut or published" }, 400);
      }
      input.status = status;
    }
    // Carrera TOCTOU: el pre-check de arriba es el camino rápido y amable,
    // pero entre el check y el insert puede insertarse otro video con el mismo
    // youtubeId (p. ej. dos requests concurrentes). SQLite lo resuelve con la
    // UNIQUE (solo una fila sobrevive); aquí solo se mapea el error del driver
    // al mismo 409 del pre-check en vez de dejar un 500. Cualquier otro error
    // se propaga igual que antes.
    try {
      return c.json({ video: videoService.createVideo(input) }, 201);
    } catch (err) {
      const e = err as { message?: string; code?: string };
      const uniqueViolation =
        (typeof e?.message === "string" && e.message.includes("UNIQUE constraint failed")) ||
        (typeof e?.code === "string" && e.code.startsWith("SQLITE_CONSTRAINT"));
      if (uniqueViolation) {
        return c.json({ error: "youtubeId already exists" }, 409);
      }
      throw err;
    }
  });

  app.patch("/videos/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Partial<NewVideo> = {};
    if (body.title != null) {
      const title = String(body.title).trim();
      if (!title) return c.json({ error: "title cannot be empty" }, 400);
      patch.title = title;
    }
    if (body.speaker != null) {
      const speaker = String(body.speaker).trim();
      if (!speaker) return c.json({ error: "speaker cannot be empty" }, 400);
      patch.speaker = speaker;
    }
    if (body.status != null) {
      const status = String(body.status);
      if (!isVideoStatus(status)) {
        return c.json({ error: "status must be draft, analyzed, cut or published" }, 400);
      }
      patch.status = status;
    }
    if (body.licenseNote != null) patch.licenseNote = String(body.licenseNote);
    if (body.durationS != null) {
      const durationS = Number(body.durationS);
      if (!Number.isInteger(durationS) || durationS < 0) {
        return c.json({ error: "durationS must be a non-negative integer" }, 400);
      }
      patch.durationS = durationS;
    }
    if (Object.keys(patch).length === 0) return c.json({ error: "nothing to update" }, 400);

    const video = videoService.updateVideo(id, patch);
    if (!video) return c.json({ error: "video not found" }, 404);
    return c.json({ video });
  });

  /**
   * admin-video-analyze S1/S2 — fire-and-forget server-side pipeline.
   * 202: claimed and fired in the background (the CRM polls GET /videos for
   * analysis_state); 409: another analysis is in flight (single-flight);
   * 503 `code` — configuration refused before the slot is claimed:
   * `youtube_cookies_unavailable` (server-side acquisition only),
   * `gemini_not_configured` (both modes), `ytdlp_unavailable` (server-side
   * acquisition only). Prod incident 2026-11-22: these used to answer 202 and
   * store an identical analysis_error on every retry;
   * 404/400: absent video / bad id / bad transcript. Status/segments update
   * happens inside analyzeVideo only on success — failures land in
   * analysis_error (S3).
   *
   * Optional body — TWO mutually exclusive input forms:
   * - `{ transcript: <json3> }`: the operator acquired the artifact
   *   elsewhere (the server IP is bot-checked, prod incident 2026-11-22), so
   *   the pipeline never invokes yt-dlp.
   * - `{ transcriptText: <string> }`: the human-readable text copied from
   *   YouTube's "Transcripción" panel; converted to json3 via
   *   `parsePanelTranscript` and injected exactly like the artifact above
   *   (same escape hatch: no yt-dlp). Supplying both fields, a non-string
   *   `transcriptText`, or text that yields no cues answers 400 with a
   *   Spanish message BEFORE the single-flight claim.
   * Absent body → the original server-side acquisition, unchanged.
   */
  app.post("/videos/:id/analyze", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);

    const body = (await c.req.json().catch(() => null)) as {
      transcript?: unknown;
      transcriptText?: unknown;
    } | null;
    let transcript: unknown;
    if (body != null && body.transcript !== undefined && body.transcriptText !== undefined) {
      return c.json(
        {
          error:
            "invalid body: envía 'transcript' (json3) o 'transcriptText' (texto del panel), no ambos",
        },
        400,
      );
    }
    if (body != null && body.transcript !== undefined) {
      const candidate = body.transcript;
      const events = (candidate as { events?: unknown } | null)?.events;
      // Reject BEFORE the claim: a bad artifact must not take the
      // single-flight slot nor mark the row running.
      if (typeof candidate !== "object" || candidate === null || !Array.isArray(events)) {
        return c.json({ error: "invalid transcript: se espera un objeto json3 con 'events'" }, 400);
      }
      transcript = candidate;
    } else if (body != null && body.transcriptText !== undefined) {
      if (typeof body.transcriptText !== "string") {
        return c.json(
          { error: "invalid transcriptText: se espera un string con el texto del panel" },
          400,
        );
      }
      // A parse failure (zero cues) is a 400 carrying the thrown message —
      // also BEFORE the claim, same rule as the json3 branch above.
      try {
        transcript = parsePanelTranscript(body.transcriptText);
      } catch (err) {
        const message = err instanceof Error ? err.message : "transcriptText inválido";
        return c.json({ error: message }, 400);
      }
    }

    const video = videoService.getVideo(id);
    if (!video) return c.json({ error: "video not found" }, 404);
    // Environment preflight BEFORE the single-flight slot: a broken cookie
    // master, a missing GEMINI_API_KEY or a missing yt-dlp binary are
    // configuration errors, not runtime failures. Without this, prod (incident
    // 2026-11-22) replied 202 and stored an identical analysis_error on every
    // retry. 503 rather than 409: 409 already means "analysis already running"
    // in this route's contract. Each cause carries its own `code`.
    try {
      await analysisPreflight({ acquire: transcript === undefined });
    } catch (err) {
      if (err instanceof AnalysisPreflightError) {
        return c.json({ error: err.message, code: err.code }, 503);
      }
      throw err;
    }
    if (!analysisRunner.claim(id)) {
      return c.json({ error: "analysis already running" }, 409);
    }
    analysisRunner.start(video, transcript);
    // Fresh row: analysis_state now 'running' — the 202 body drives polling.
    return c.json({ video: videoService.getVideo(id) }, 202);
  });

  /**
   * DELETE /admin/videos/:id — FK decision (T7, documented rule): **409 when
   * the video still has segments** (`{ error: "video has segments", count }`),
   * mirroring catalog's "reference in use" 409. The route NEVER cascades:
   * enabled segments are live chat knowledge (injected into the assistant and
   * rendered by the widget), so removal is explicit — the admin deletes (or
   * first disables) the segments, then the video. With no segments left →
   * 204 like every other admin delete; absent id → 404.
   */
  app.delete("/videos/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const [row] = db
      .select({ cnt: count() })
      .from(videoSegments)
      .where(eq(videoSegments.videoId, id))
      .all();
    if (row && row.cnt > 0) {
      return c.json({ error: "video has segments", count: row.cnt }, 409);
    }
    let removed: boolean;
    try {
      removed = videoService.removeVideo(id);
    } catch (err) {
      // Carrera FK: un segmento insertado entre el conteo y el delete haría
      // fallar el DELETE (foreign_keys está ON) con un 500. Se devuelve el
      // mismo 409 del pre-check, re-contando para `count` (consulta puntual
      // sobre el índice por video_id). Cualquier otro error se propaga.
      const e = err as { message?: string };
      if (typeof e?.message === "string" && e.message.includes("FOREIGN KEY constraint failed")) {
        const [again] = db
          .select({ cnt: count() })
          .from(videoSegments)
          .where(eq(videoSegments.videoId, id))
          .all();
        return c.json({ error: "video has segments", count: again?.cnt ?? 0 }, 409);
      }
      throw err;
    }
    if (!removed) return c.json({ error: "video not found" }, 404);
    return c.body(null, 204);
  });

}
