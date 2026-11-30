import { eq } from "drizzle-orm";

import type { Db } from "../db/client.js";
import { videos } from "../db/schema.js";
import type { NewVideo, Video } from "../db/schema.js";

/**
 * Video rows and the analysis lifecycle (admin-video-analyze).
 *
 * This half touches ONLY the `videos` table: no segment helper, no join table.
 * That is the seam that justifies splitting it off the segment service.
 */
export interface VideoRowService {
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

export function createVideoRowService(db: Db): VideoRowService {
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
