import type {
  BodyMetricContext,
  CatalogContext,
  ChatMessage,
  GuidanceContext,
  ProfileContext,
  PurchaseContext,
  VideoSegmentsContext,
} from "./types.js";
import { GUIDED_FLOW, HARD_LIMIT, PERSONA } from "./constants.js";
import { catalogBlock, guidanceBlock, purchasesBlock } from "./blocks/catalog.js";
import { bodyMetricsBlock } from "./blocks/bodyMetrics.js";
import { memoryBlock, profileBlock } from "./blocks/profile.js";
import { videoSegmentsBlock } from "./blocks/video.js";

/**
 * Prompt assembly. Block ORDER is part of the contract: the legal HARD_LIMIT
 * first, then personality, then the guided flow, then per-customer context in
 * a fixed sequence. Empty blocks are filtered out so no stale headers leak
 * into the prompt.
 */

/**
 * Builds the full system prompt, injecting only valid catalog rows, the
 * user's purchase history, the doctor's guidance and the enabled video
 * segments (server-side injection — never tool-calling).
 */
export function buildSystemPrompt(
  ctx: CatalogContext,
  purchases: PurchaseContext | null,
  guidance: GuidanceContext,
  video: VideoSegmentsContext,
  // T2 chat-intake: optional (backwards-compatible) so existing 4-arg calls
  // keep working; null/undefined ⇒ no profile block injected.
  profile?: ProfileContext | null,
  // agent-persona-memory T2: optional (backwards-compatible) long-term
  // memory summary; null/undefined/blank ⇒ no memory block injected.
  memory?: string | null,
  // tamizaje-images T2 (S1): optional (backwards-compatible) latest
  // body-metrics record; null/undefined ⇒ no body-composition block injected.
  bodyMetrics?: BodyMetricContext | null,
): string {
  const blocks = [
    HARD_LIMIT,
    PERSONA,
    GUIDED_FLOW,
    "",
    "CONTEXTO DE ESTA CONVERSACIÓN:",
    profileBlock(profile ?? null),
    memoryBlock(memory ?? null),
    // tamizaje-images T2: injected right after memoryBlock (ODD Diseño).
    bodyMetricsBlock(bodyMetrics ?? null),
    purchasesBlock(purchases),
    "",
    catalogBlock(ctx),
    guidanceBlock(guidance),
    videoSegmentsBlock(video),
  ].filter((block) => block.length > 0);
  return blocks.join("\n");
}

/**
 * Builds the concatenated chat history to send to Gemini so the model keeps
 * continuity across turns. The most recent user message is appended last.
 */
export function buildHistoryMessages(history: ChatMessage[], userMessage: string): ChatMessage[] {
  const tail = history.slice(-10);
  return [...tail, { role: "user", content: userMessage }];
}
