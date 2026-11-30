import { and, eq, inArray, sql } from "drizzle-orm";

import type { Db } from "../db/client.js";
import { videos, videoSegments, videoSegmentSymptoms } from "../db/schema.js";
import { assessmentSymptoms } from "../db/assessmentSchema.js";
import type { NewVideoSegment, VideoSegment } from "../db/schema.js";
import { normalizeProductField, parseSegmentProductList } from "./segmentProductFields.js";
import type {
  SegmentCreateInput,
  SegmentPatchInput,
  SegmentRow,
  SegmentSymptomSource,
  VideoSegmentCard,
} from "./videoTypes.js";

/**
 * Video segments: reads, writes, the symptom join table and the derived
 * condition.
 *
 * Kept whole on purpose: segmentSymptomState, toSegmentRows, writeSegmentSymptoms
 * and insertSegmentRow are shared by the read AND the write paths, so splitting
 * reads from writes would only add mutual imports.
 */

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

export interface SegmentService {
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
}

export function createSegmentService(db: Db): SegmentService {
  return {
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

  };
}
