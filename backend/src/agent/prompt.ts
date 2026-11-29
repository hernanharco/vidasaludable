/**
 * Agent prompt module — public surface.
 *
 * The system prompt enforces the LEGAL HARD LIMIT: the assistant is a
 * preventive/lifestyle recommender only. It MUST NOT diagnose, prescribe,
 * treat, or promise cures, and it MUST defer to a medical professional. The
 * catalog references injected here are valid rows from the database — the
 * agent only ever talks about products that actually exist (never invents).
 *
 * This file stays a barrel on purpose: every consumer imports
 * `agent/prompt.js`, so the implementation lives in `agent/prompt/` and the
 * import paths never change. Re-exports below are the exact prior surface —
 * not `export *` — so an internal helper cannot leak by accident.
 */

export type {
  BodyMetricContext,
  CatalogContext,
  ChatMessage,
  GuidanceContext,
  ProfileContext,
  PurchaseContext,
  VideoSegmentsContext,
} from "./prompt/types.js";

export { buildHistoryMessages, buildSystemPrompt } from "./prompt/build.js";
export { bodyMetricsBlock } from "./prompt/blocks/bodyMetrics.js";
export { memoryBlock, profileBlock } from "./prompt/blocks/profile.js";
export { pairSegmentProducts, videoSegmentsBlock } from "./prompt/blocks/video.js";
export { extractProductRefs, extractVideoRefs } from "./prompt/refs.js";
