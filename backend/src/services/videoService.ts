import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { videos, videoSegments, videoSegmentSymptoms } from "../db/schema.js";
import type { Video, NewVideo, VideoSegment, NewVideoSegment } from "../db/schema.js";
import { assessmentSymptoms } from "../db/assessmentSchema.js";

/**
 * Video-segments service — CRUD over `video_segments` + the
 * `video_segment_symptoms` join table (segment-multi-symptom).
 *
 * Mirrors guidanceService: synchronous better-sqlite3 reads/writes, ISO-8601
 * `createdAt`/`updatedAt` text written by the service (not the SQL default),
 * and `update*` refreshing `updatedAt`.
 *
 * `videos` holds the analyzed originals; `video_segments` holds the timestamped
 * excerpts. `enabled` gates chat injection, and a segment's SYMPTOM SET (the
 * join rows — see `SegmentRow.symptomIds`) is what lets the assistant cite it
 * for a user's symptoms — see matchSymptom in symptomMatcher.ts. The legacy
 * `video_segments.condition`/`symptom_id` columns are deprecated: nothing here
 * reads or writes them (the wire exposes the derived `condition` string plus
 * `symptomIds`).
 *
 * FK note: `foreign_keys` is ON, so `removeVideo` fails on a video that still
 * has segments. Delete the segments first (or the future admin routes should
 * expose that ordering deliberately).
 */

/**
 * segment-multi-symptom (S2/S3): who assigned a segment's symptoms.
 * `manual` (admin form) rows survive a re-analysis; `pipeline` (analyzer)
 * rows are only added to a segment that ends up with no manual symptom.
 */
export type SegmentSymptomSource = "manual" | "pipeline";

/**
 * Segment row as the service exposes it: every raw column EXCEPT the
 * deprecated `symptomId`, plus the join-table state — `symptomIds` in
 * insertion order (the order the human chose: each write replaces the whole
 * set) and `condition` derived from the join = symptom names joined with
 * " / " (null when empty).
 */
export type SegmentRow = Omit<VideoSegment, "symptomId"> & {
  symptomIds: number[];
};
/**
 * Shape of an enabled segment joined with its video row — the consumer card
 * for `GET /assistant/videos`. The widget resolves `[VIDEO:<id>]` markers
 * against these cards; `id` is the SEGMENT id (the agent cites segments).
 * Product lists arrive PARSED (the raw columns are JSON strings; see
 * parseSegmentProductList) so consumers never touch the wire format.
 */
export interface VideoSegmentCard {
  id: number;
  videoId: number;
  title: string; // segment title (the card headline)
  condition: string | null; // DERIVED: symptom names joined with " / ", null when empty
  symptomIds: number[]; // ordered join-table state (the order the human chose)
  summary: string;
  startS: number;
  endS: number;
  speaker: string; // from the joined videos row
  youtubeId: string; // ORIGINAL video id (fallback deep-link target)
  clipYoutubeId: string | null; // owner-channel clip, null until uploaded
  mentionedProducts: string[]; // T5: raw mentions the educator said in the segment
  productReferences: string[]; // T5: valid catalog refs linked to the segment
}

/**
 * T5 — product fields on segment writes: the persisted JSON string, or the
 * array the service stringifies on write (same guidance convention: the
 * COLUMN is a JSON string, the wire/service API deals in arrays).
 */
export type SegmentProductFields = {
  mentionedProducts?: string[] | string | null;
  productReferences?: string[] | string | null;
};

export type SegmentCreateInput = Omit<
  NewVideoSegment,
  "mentionedProducts" | "productReferences" | "condition" | "symptomId"
> &
  SegmentProductFields & {
    /** Ordered symptom ids written to `video_segment_symptoms` (deduped,
     * first occurrence wins). Absent → the new segment has no condition. */
    symptomIds?: number[];
    /** Source for those rows; defaults to 'manual' (the admin form). */
    symptomSource?: SegmentSymptomSource;
  };

export type SegmentPatchInput = Partial<
  Omit<NewVideoSegment, "mentionedProducts" | "productReferences" | "condition" | "symptomId">
> &
  SegmentProductFields & {
    /** Present (even `[]`) → REPLACES the whole symptom set with `symptomSource`
     * (default 'manual'). Absent → the set is left untouched. */
    symptomIds?: number[];
    symptomSource?: SegmentSymptomSource;
  };

/**
 * Parses the persisted JSON-array of a segment's product lists. Defensive,
 * mirroring parseGuidanceRefs: a corrupted row degrades to an empty list
 * instead of crashing the chat (never throws).
 */
export function parseSegmentProductList(raw: string | null | undefined): string[] {
  if (typeof raw !== "string" || raw === "") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

/**
 * Write-side normalization for product fields: arrays are stringified (the
 * persisted form), strings pass through, `undefined` leaves the column
 * untouched (drizzle skips it), `null` clears it.
 */
function normalizeProductField(
  value: string[] | string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return Array.isArray(value) ? JSON.stringify(value) : value;
}

export interface VideoService {
  /** All videos (admin CRM list). */
  listVideos(): Video[];
  /** Video by its ORIGINAL YouTube id. Returns null when absent. */
  getVideoByYoutubeId(youtubeId: string): Video | null;
  /** Create a video. `status` defaults to 'draft' at the DB. Timestamps ISO-8601 text. */
  createVideo(input: NewVideo): Video;
  /** Partial update by id; refreshes `updatedAt`. Returns null when absent. */
  updateVideo(id: number, patch: Partial<NewVideo>): Video | null;
  /** Delete a video. Returns whether a row was removed. */
  removeVideo(id: number): boolean;
  /** All segments (admin CRM list), enabled or not. `videoId` narrows the
   * list to one video (the admin `?video_id=` filter). Rows carry the
   * join-table state (`symptomIds` + derived `condition`). */
  listSegments(videoId?: number): SegmentRow[];
  /** Only enabled segments — the ones the assistant may cite in chat. */
  listEnabledSegments(): SegmentRow[];
  /** Enabled segments joined with their video row, shaped for `GET /assistant/videos`. */
  listEnabledSegmentCards(): VideoSegmentCard[];
  /** Create a segment. `enabled` defaults to 0, `summary` to '' at the DB;
   * product fields accept arrays (stringified) or JSON strings; `symptomIds`
   * writes the join rows (default source 'manual'). */
  createSegment(input: SegmentCreateInput): SegmentRow;
  /** Partial update by id; refreshes `updatedAt`. Product fields accept arrays
   * or JSON strings. `symptomIds` present → the set is REPLACED (delete +
   * insert, one transaction). Returns null when absent. */
  updateSegment(id: number, patch: SegmentPatchInput): SegmentRow | null;
  /** Delete a segment. Returns whether a row was removed. */
  removeSegment(id: number): boolean;
  /** Atomic segment swap (admin-video-analyze fix M1): deletes every current
   * segment of the video and inserts `rows` in ONE transaction — a mid-swap
   * failure rolls back so the video never loses its segments. Rows omit
   * videoId (the method owns it). Returns the created rows.
   *
   * segment-multi-symptom (S3): BEFORE the swap the existing `manual` pairs
   * are snapshotted with their segment's `[start_s, end_s)` range; after the
   * swap each one is re-attached to the NEW segment with the GREATEST range
   * overlap (no overlap → discarded). A segment that kept at least one manual
   * symptom does NOT receive the row's own (`pipeline`) symptoms; an empty
   * one does (S3 literal). */
  replaceSegments(
    videoId: number,
    rows: Array<Omit<SegmentCreateInput, "videoId">>,
  ): SegmentRow[];
  /** Delete many segments in one statement (CRM bulk delete). Returns the
   * number of rows actually removed (stale ids count as 0, never error). */
  removeSegments(ids: number[]): number;

  // ─── admin-video-analyze: analysis lifecycle ───────────────────────
  /** Video by primary key; null when absent. */
  getVideo(id: number): Video | null;
  /** Set analysis_state='running' and clear any stale analysis_error.
   * Returns false when the video does not exist. */
  markAnalysisRunning(id: number): boolean;
  /** Record a failure: analysis_state=NULL + analysis_error=message.
   * Never touches status or segments (S3). */
  failAnalysis(id: number, message: string): boolean;
  /** Successful completion: analysis_state=NULL + analysis_error=NULL. */
  clearAnalysisState(id: number): boolean;
  /** Boot recovery: reset orphaned 'running' rows (server restarted mid-job)
   * to NULL with an explanatory analysis_error. Returns rows recovered. */
  recoverInterruptedAnalyses(): number;
}

/**
 * Write the join rows for a segment, in order. Duplicates are DEDUPLICATED
 * (first occurrence wins — the PK (segment_id, symptom_id) would otherwise
 * make the driver throw) and `onConflictDoNothing` keeps a re-attach
 * idempotent. Returns the ids actually stored, in order.
 */
function writeSegmentSymptoms(
  db: Db,
  segmentId: number,
  symptomIds: number[],
  source: SegmentSymptomSource,
): number[] {
  const unique = [...new Set(symptomIds)];
  if (unique.length === 0) return unique;
  db.insert(videoSegmentSymptoms)
    .values(unique.map((symptomId) => ({ segmentId, symptomId, source })))
    .onConflictDoNothing()
    .run();
  return unique;
}

/** Derived symptom state of one segment: ordered ids + condition. */
interface SegmentSymptomState {
  symptomIds: number[];
  condition: string | null;
}

/**
 * Load the symptom state of MANY segments with ONE pair query (rowid order =
 * insertion order = the order the human chose; the join table has no order
 * column, so write order is the contract) plus ONE name lookup for the
 * derived `condition` (symptom names joined with " / ", null when empty).
 */
function segmentSymptomState(
  db: Db,
  segmentIds: number[],
): Map<number, SegmentSymptomState> {
  const state = new Map<number, SegmentSymptomState>();
  for (const id of segmentIds) state.set(id, { symptomIds: [], condition: null });
  if (segmentIds.length === 0) return state;

  const pairs = db
    .select({
      segmentId: videoSegmentSymptoms.segmentId,
      symptomId: videoSegmentSymptoms.symptomId,
    })
    .from(videoSegmentSymptoms)
    .where(inArray(videoSegmentSymptoms.segmentId, segmentIds))
    .orderBy(sql`video_segment_symptoms.rowid`)
    .all();

  const wanted = [...new Set(pairs.map((p) => p.symptomId))];
  const names = new Map<number, string>(
    wanted.length === 0
      ? []
      : db
          .select({ id: assessmentSymptoms.id, nameEs: assessmentSymptoms.nameEs })
          .from(assessmentSymptoms)
          .where(inArray(assessmentSymptoms.id, wanted))
          .all()
          .map((r) => [r.id, r.nameEs] as const),
  );

  for (const pair of pairs) {
    state.get(pair.segmentId)?.symptomIds.push(pair.symptomId);
  }
  for (const entry of state.values()) {
    entry.condition =
      entry.symptomIds.length === 0
        ? null
        : entry.symptomIds
            // FK guarantees the row; `#id` is only a defensive fallback.
            .map((id) => names.get(id) ?? `#${id}`)
            .join(" / ");
  }
  return state;
}

/**
 * Overlay the join-table state on raw rows: drop the deprecated
 * `symptomId`/`condition` columns and expose `symptomIds` + the DERIVED
 * `condition` instead (the deprecated column value is never read).
 */
function toSegmentRows(db: Db, rows: VideoSegment[]): SegmentRow[] {
  const state = segmentSymptomState(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const { symptomId: _legacySymptomId, condition: _legacyCondition, ...rest } = row;
    const entry = state.get(row.id) ?? { symptomIds: [], condition: null };
    return { ...rest, symptomIds: entry.symptomIds, condition: entry.condition };
  });
}

/** Single-row variant of toSegmentRows. */
function toSegmentRow(db: Db, row: VideoSegment): SegmentRow {
  return toSegmentRows(db, [row])[0]!;
}

/**
 * Defensive strip of the deprecated single-symptom inputs: the legacy
 * `video_segments.condition`/`symptom_id` columns must never be written, even
 * when a caller smuggles those fields in through a loosely-typed variable
 * (object literals are already rejected by SegmentCreateInput/SegmentPatchInput).
 */
function stripLegacySymptomFields<T>(input: T): Omit<T, "condition" | "symptomId"> {
  const copy = { ...input } as Record<string, unknown>;
  delete copy.condition;
  delete copy.symptomId;
  return copy as Omit<T, "condition" | "symptomId">;
}

/** Shared segment INSERT (used by createSegment and the transactional
 * replaceSegments — one implementation, one field-normalization path).
 *
 * The deprecated `condition`/`symptomId` inputs are DROPPED (see
 * stripLegacySymptomFields) and the symptom set travels through the join
 * table. Returns the RAW inserted row — callers overlay the derived state
 * with toSegmentRow(s). */
function insertSegmentRow(db: Db, input: SegmentCreateInput): VideoSegment {
  const now = new Date().toISOString();
  const {
    mentionedProducts,
    productReferences,
    symptomIds,
    symptomSource,
    ...rest
  } = stripLegacySymptomFields(input);
  const row = db
    .insert(videoSegments)
    .values({
      ...rest,
      mentionedProducts: normalizeProductField(mentionedProducts),
      productReferences: normalizeProductField(productReferences),
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  writeSegmentSymptoms(db, row.id, symptomIds ?? [], symptomSource ?? "manual");
  return row;
}

export function createVideoService(db: Db): VideoService {
  return {
    listVideos(): Video[] {
      return db.select().from(videos).all();
    },

    getVideoByYoutubeId(youtubeId: string): Video | null {
      const row = db.select().from(videos).where(eq(videos.youtubeId, youtubeId)).get();
      return row ?? null;
    },

    createVideo(input: NewVideo): Video {
      const now = new Date().toISOString();
      return db
        .insert(videos)
        .values({ ...input, createdAt: now, updatedAt: now })
        .returning()
        .get();
    },

    updateVideo(id: number, patch: Partial<NewVideo>): Video | null {
      const row = db
        .update(videos)
        .set({ ...patch, updatedAt: new Date().toISOString() })
        .where(eq(videos.id, id))
        .returning()
        .get();
      return row ?? null;
    },

    removeVideo(id: number): boolean {
      const result = db.delete(videos).where(eq(videos.id, id)).run();
      return result.changes > 0;
    },

    listSegments(videoId?: number): SegmentRow[] {
      const rows =
        videoId === undefined
          ? db.select().from(videoSegments).all()
          : db.select().from(videoSegments).where(eq(videoSegments.videoId, videoId)).all();
      return toSegmentRows(db, rows);
    },

    listEnabledSegments(): SegmentRow[] {
      const rows = db.select().from(videoSegments).where(eq(videoSegments.enabled, 1)).all();
      return toSegmentRows(db, rows);
    },

    listEnabledSegmentCards(): VideoSegmentCard[] {
      const rows = db
        .select({
          id: videoSegments.id,
          videoId: videoSegments.videoId,
          title: videoSegments.title,
          summary: videoSegments.summary,
          startS: videoSegments.startS,
          endS: videoSegments.endS,
          speaker: videos.speaker,
          youtubeId: videos.youtubeId,
          clipYoutubeId: videoSegments.clipYoutubeId,
          mentionedProducts: videoSegments.mentionedProducts,
          productReferences: videoSegments.productReferences,
        })
        .from(videoSegments)
        .innerJoin(videos, eq(videoSegments.videoId, videos.id))
        .where(eq(videoSegments.enabled, 1))
        .all();
      // Derived condition + ordered symptomIds from the join table — the
      // deprecated `video_segments.condition` column is never read (T2).
      const state = segmentSymptomState(
        db,
        rows.map((r) => r.id),
      );
      return rows.map((row) => {
        const entry = state.get(row.id)!;
        return {
          ...row,
          symptomIds: entry.symptomIds,
          condition: entry.condition,
          mentionedProducts: parseSegmentProductList(row.mentionedProducts),
          productReferences: parseSegmentProductList(row.productReferences),
        };
      });
    },

    createSegment(input: SegmentCreateInput): SegmentRow {
      // One transaction: the row and its join rows commit together.
      return db.transaction(() => toSegmentRow(db, insertSegmentRow(db, input)));
    },

    replaceSegments(
      videoId: number,
      rows: Array<Omit<SegmentCreateInput, "videoId">>,
    ): SegmentRow[] {
      // better-sqlite3 is synchronous, so the transaction callback covers the
      // snapshot + delete + every insert on the same connection: atomic by
      // construction. The method OWNS the video id — rows are keyed by it,
      // callers can't insert a swap row for the wrong video.
      return db.transaction(() => {
        // S3: snapshot the MANUAL pairs together with their segment's range
        // BEFORE the swap (deleting the segments cascades the join rows away).
        const preserved = db
          .select({
            symptomId: videoSegmentSymptoms.symptomId,
            startS: videoSegments.startS,
            endS: videoSegments.endS,
          })
          .from(videoSegmentSymptoms)
          .innerJoin(videoSegments, eq(videoSegmentSymptoms.segmentId, videoSegments.id))
          .where(
            and(eq(videoSegments.videoId, videoId), eq(videoSegmentSymptoms.source, "manual")),
          )
          .all();

        db.delete(videoSegments).where(eq(videoSegments.videoId, videoId)).run();

        // Insert the new rows WITHOUT their own symptoms: whether the
        // pipeline's symptom lands depends on where the preserved manual
        // pairs end up (decided below).
        const created = rows.map((row) => {
          const { symptomIds, symptomSource, ...rest } = row;
          return {
            row: insertSegmentRow(db, { ...rest, videoId }),
            symptomIds: symptomIds ?? [],
            symptomSource: symptomSource ?? ("manual" as SegmentSymptomSource),
          };
        });

        // Re-attach each manual pair to the NEW segment with the GREATEST
        // range overlap; without overlap anywhere it is discarded.
        const manualBySegment = new Map<number, number[]>();
        for (const pair of preserved) {
          let best: { id: number; overlap: number } | null = null;
          for (const entry of created) {
            const overlap =
              Math.min(entry.row.endS, pair.endS) - Math.max(entry.row.startS, pair.startS);
            // Strict `>`: an exact tie keeps the FIRST new segment (stable).
            if (overlap > 0 && (best === null || overlap > best.overlap)) {
              best = { id: entry.row.id, overlap };
            }
          }
          if (!best) continue; // no overlap → discarded
          const attached = manualBySegment.get(best.id) ?? [];
          attached.push(pair.symptomId);
          manualBySegment.set(best.id, attached);
        }
        for (const [segmentId, symptomIds] of manualBySegment) {
          writeSegmentSymptoms(db, segmentId, symptomIds, "manual");
        }

        // S3 literal: the pipeline contributes only to a segment that ended
        // up WITHOUT a manual symptom (a swap row's own `manual` symptoms are
        // always written — the PK + onConflictDoNothing dedupe a collision).
        for (const entry of created) {
          if (entry.symptomIds.length === 0) continue;
          if (entry.symptomSource === "pipeline" && manualBySegment.has(entry.row.id)) continue;
          writeSegmentSymptoms(db, entry.row.id, entry.symptomIds, entry.symptomSource);
        }

        return toSegmentRows(db, created.map((e) => e.row));
      });
    },

    updateSegment(id: number, patch: SegmentPatchInput): SegmentRow | null {
      const {
        mentionedProducts,
        productReferences,
        symptomIds,
        symptomSource,
        ...rest
      } = stripLegacySymptomFields(patch);
      // One transaction: the row update and the symptom-set replacement
      // commit together (a failed insert can't leave a half-updated segment).
      return db.transaction(() => {
        const row = db
          .update(videoSegments)
          .set({
            ...rest,
            ...(mentionedProducts !== undefined
              ? { mentionedProducts: normalizeProductField(mentionedProducts) }
              : {}),
            ...(productReferences !== undefined
              ? { productReferences: normalizeProductField(productReferences) }
              : {}),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(videoSegments.id, id))
          .returning()
          .get();
        if (!row) return null;
        if (symptomIds !== undefined) {
          // The sent set REPLACES the previous one (whatever the old source).
          db.delete(videoSegmentSymptoms).where(eq(videoSegmentSymptoms.segmentId, id)).run();
          writeSegmentSymptoms(db, id, symptomIds, symptomSource ?? "manual");
        }
        return toSegmentRow(db, row);
      });
    },

    removeSegment(id: number): boolean {
      const result = db.delete(videoSegments).where(eq(videoSegments.id, id)).run();
      return result.changes > 0;
    },

    removeSegments(ids: number[]): number {
      if (ids.length === 0) return 0;
      const result = db.delete(videoSegments).where(inArray(videoSegments.id, ids)).run();
      return result.changes;
    },

    getVideo(id: number): Video | null {
      return db.select().from(videos).where(eq(videos.id, id)).get() ?? null;
    },

    markAnalysisRunning(id: number): boolean {
      const result = db
        .update(videos)
        .set({ analysisState: "running", analysisError: null })
        .where(eq(videos.id, id))
        .run();
      return result.changes > 0;
    },

    failAnalysis(id: number, message: string): boolean {
      const result = db
        .update(videos)
        .set({ analysisState: null, analysisError: message })
        .where(eq(videos.id, id))
        .run();
      return result.changes > 0;
    },

    clearAnalysisState(id: number): boolean {
      const result = db
        .update(videos)
        .set({ analysisState: null, analysisError: null })
        .where(eq(videos.id, id))
        .run();
      return result.changes > 0;
    },

    recoverInterruptedAnalyses(): number {
      const result = db
        .update(videos)
        .set({ analysisState: null, analysisError: "Análisis interrumpido por reinicio" })
        .where(eq(videos.analysisState, "running"))
        .run();
      return result.changes;
    },
  };
}
