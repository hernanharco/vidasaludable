import type { Db } from "../db/client.js";
import { createSegmentService } from "./segmentService.js";
import type { SegmentService } from "./segmentService.js";
import { createVideoRowService } from "./videoRowService.js";
import type { VideoRowService } from "./videoRowService.js";

/**
 * Video service — public surface.
 *
 * Composes two cohesive halves behind the same `createVideoService(db)`:
 * - `videoRowService`  — the `videos` table and the analysis lifecycle;
 * - `segmentService`   — segments, the symptom join table and product fields.
 *
 * This file stays a barrel so every `services/videoService.js` import keeps
 * resolving, with the exact prior surface re-exported by name.
 */

export type {
  SegmentCreateInput,
  SegmentPatchInput,
  SegmentProductFields,
  SegmentRow,
  SegmentSymptomSource,
  VideoSegmentCard,
} from "./videoTypes.js";

export { parseSegmentProductList } from "./segmentProductFields.js";
export type { SegmentService } from "./segmentService.js";
export type { VideoRowService } from "./videoRowService.js";

/** Both halves, structurally identical to the former single interface. */
export interface VideoService extends VideoRowService, SegmentService {}

export function createVideoService(db: Db): VideoService {
  return {
    ...createVideoRowService(db),
    ...createSegmentService(db),
  };
}
