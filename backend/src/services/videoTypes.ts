import type { NewVideoSegment, VideoSegment } from "../db/schema.js";

/**
 * Segment shapes shared by the video row service, the segment service and the
 * composed `videoService` barrel.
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
