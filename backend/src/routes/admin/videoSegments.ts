import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { eq } from "drizzle-orm";
import { videoSegments, videos } from "../../db/schema.js";
import type { SegmentCreateInput, SegmentPatchInput } from "../../services/videoService.js";
import {
  resolveSegmentProductPatch,
  resolveSegmentSymptoms,
  toSegmentWire,
} from "./segmentHelpers.js";
import type { AdminServices } from "./services.js";

/** Cap for POST /admin/video-segments/bulk-delete. Far above any real segment
 * count (a long conference yields ~20) and below SQLite's bind-parameter
 * limit, so an oversized inArray can never surface as an unhandled 500. */
const BULK_DELETE_MAX_IDS = 500;

export function registerVideoSegmentRoutes(app: Hono, db: Db, { videoService, catalog }: AdminServices): void {
  // --- Video segments: timestamped excerpts per condition. All rows (enabled
  // and not) are listed; approval is PATCH enabled=1. Product fields (T5) are
  // delivered as PARSED arrays — see toSegmentWire. ---
  app.get("/video-segments", (c) => {
    const videoIdRaw = c.req.query("video_id");
    if (videoIdRaw != null && videoIdRaw !== "") {
      const videoId = Number(videoIdRaw);
      if (!Number.isInteger(videoId)) return c.json({ error: "invalid video_id" }, 400);
      return c.json({
        segments: videoService.listSegments(videoId).map(toSegmentWire),
      });
    }
    return c.json({ segments: videoService.listSegments().map(toSegmentWire) });
  });

  app.post("/video-segments", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const videoId = Number(body.videoId);
    if (!Number.isInteger(videoId)) return c.json({ error: "videoId must be an integer" }, 400);
    const video = db.select().from(videos).where(eq(videos.id, videoId)).get();
    if (!video) return c.json({ error: "video not found" }, 404);

    const startS = Number(body.startS);
    const endS = Number(body.endS);
    if (!Number.isInteger(startS) || !Number.isInteger(endS)) {
      return c.json({ error: "startS and endS must be integers" }, 400);
    }
    if (startS < 0 || endS <= startS) {
      return c.json({ error: "bounds must satisfy 0 <= startS < endS" }, 400);
    }
    const title = String(body.title ?? "").trim();
    if (!title) return c.json({ error: "missing field: title" }, 400);

    // Condition normalization (segment-multi-symptom T3): `symptomIds` is the
    // multi-symptom wire (the sent set REPLACES the previous one with
    // source='manual'); the legacy `symptomId`/free-text `condition` path
    // resolves at most one symptom with source='pipeline'. Neither path ever
    // writes the deprecated columns.
    const resolved = resolveSegmentSymptoms(db, body);
    if (resolved.action === "error") return c.json({ error: resolved.error }, 400);

    // T5: product mentions + catalog refs (arrays or JSON strings; refs
    // validated against the catalog, invalid ones dropped — never invented).
    const productFields = resolveSegmentProductPatch(catalog, body);
    if (productFields.action === "error") {
      return c.json({ error: productFields.error }, 400);
    }

    const input: SegmentCreateInput = {
      videoId,
      startS,
      endS,
      title,
      summary: body.summary != null ? String(body.summary) : "",
      ...(resolved.action === "set"
        ? { symptomIds: resolved.symptomIds, symptomSource: resolved.source }
        : {}),
      ...(productFields.action === "set" ? productFields.patch : {}),
    };
    return c.json({ segment: toSegmentWire(videoService.createSegment(input)) }, 201);
  });

  app.patch("/video-segments/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const existing = db.select().from(videoSegments).where(eq(videoSegments.id, id)).get();
    if (!existing) return c.json({ error: "segment not found" }, 404);

    const patch: SegmentPatchInput = {};
    // Bounds are validated on the EFFECTIVE values (existing merged with the
    // patch) so a lone startS cannot cross the stored endS.
    const startS = body.startS != null ? Number(body.startS) : existing.startS;
    const endS = body.endS != null ? Number(body.endS) : existing.endS;
    if (!Number.isInteger(startS) || !Number.isInteger(endS) || startS < 0 || endS <= startS) {
      return c.json({ error: "bounds must satisfy 0 <= startS < endS" }, 400);
    }
    if (body.startS != null) patch.startS = startS;
    if (body.endS != null) patch.endS = endS;

    if (body.title != null) {
      const title = String(body.title).trim();
      if (!title) return c.json({ error: "title cannot be empty" }, 400);
      patch.title = title;
    }
    if (body.summary != null) patch.summary = String(body.summary);

    const resolved = resolveSegmentSymptoms(db, body);
    if (resolved.action === "error") return c.json({ error: resolved.error }, 400);
    if (resolved.action === "set") {
      patch.symptomIds = resolved.symptomIds;
      patch.symptomSource = resolved.source;
    }

    if (body.enabled != null) {
      const enabled = Number(body.enabled);
      if (enabled !== 0 && enabled !== 1) {
        return c.json({ error: "enabled must be 0 or 1" }, 400);
      }
      patch.enabled = enabled;
    }
    // clipYoutubeId: any value (including explicit null) is honored — a null
    // clears the clip link (e.g. permission revoked, back to the deep link).
    if (body.clipYoutubeId !== undefined) {
      patch.clipYoutubeId = body.clipYoutubeId == null ? null : String(body.clipYoutubeId);
    }

    // T5: product mentions + catalog refs (arrays or JSON strings; refs
    // validated against the catalog — unknown ones are dropped).
    const productFields = resolveSegmentProductPatch(catalog, body);
    if (productFields.action === "error") {
      return c.json({ error: productFields.error }, 400);
    }
    if (productFields.action === "set") Object.assign(patch, productFields.patch);

    if (Object.keys(patch).length === 0) return c.json({ error: "nothing to update" }, 400);
    const segment = videoService.updateSegment(id, patch);
    if (!segment) return c.json({ error: "segment not found" }, 404);
    return c.json({ segment: toSegmentWire(segment) });
  });

  app.delete("/video-segments/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const removed = videoService.removeSegment(id);
    if (!removed) return c.json({ error: "segment not found" }, 404);
    return c.body(null, 204);
  });

  /** CRM bulk delete (UX: checkbox selection → one request). Deletes only the
   * ids that still exist — stale ids from a stale UI count 0, never 404 — and
   * reports the actual row count. Empty/absent/non-integer payload → 400.
   * Ids must be positive and the array is capped: SQLite's bind-parameter
   * limit (~32k) would otherwise turn a huge inArray into an unhandled 500. */
  app.post("/video-segments/bulk-delete", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const ids = body.ids;
    const valid =
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= BULK_DELETE_MAX_IDS &&
      ids.every((v) => Number.isInteger(v) && v > 0);
    if (!valid) {
      return c.json(
        { error: `ids must be a non-empty array of positive integers (max ${BULK_DELETE_MAX_IDS})` },
        400,
      );
    }
    const deleted = videoService.removeSegments(ids as number[]);
    return c.json({ deleted });
  });

}
