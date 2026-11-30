import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { summarizeConversation, MEMORY_SUMMARIZE_EVERY } from "../agent/memory.js";
import { buildSystemPrompt, buildHistoryMessages, extractProductRefs, extractVideoRefs, pairSegmentProducts } from "../agent/prompt.js";
import { guardReply } from "../agent/guard.js";
import { getCurrentConsent } from "../config/consent.js";
import { parseSegmentProductList } from "../services/videoService.js";
import type { GeminiClient } from "../agent/gemini.js";
import type { Product } from "../db/schema.js";
import { createAssistantServices } from "./assistantServices.js";
import { registerAssistantPublicRoutes } from "./assistantPublic.js";
import { registerAssistantConversationRoutes } from "./assistantConversations.js";
import { registerAssistantProfileRoutes } from "./assistantProfile.js";

/**
 * Assistant routes: consent, ask (chat), history, public videos.
 *
 * - GET  /assistant/consent → {version, text} (rendered by the chat UI).
 * - POST /assistant/ask     → consent version-gated; server-side purchase
 *   injection; Gemini → deterministic guard → append-only audit log.
 * - GET  /assistant/history → prior messages for memory.
 * - GET  /assistant/conversations?customer_id=N → multi-conversation T1 (S1):
 *   the customer's conversations, newest activity first →
 *   {conversations: [{id, customer_id, title, updated_at, created_at,
 *   snippet}]}. `title` is null until the first user message derives it;
 *   `snippet` is the last message (truncated) or null when empty. Customer
 *   checks match /history: 400 invalid/missing customer_id, 404 unknown.
 * - POST /assistant/conversations {customer_id} → creates an EMPTY
 *   conversation for the customer → {conversation_id}; same 400/404 checks.
 *   (No consent gate: it only creates a container — consent still gates
 *   /ask recommendations.)
 * - GET  /assistant/videos  → enabled segment cards with resolved URLs
 *   (public, no auth — the widget fetches them at boot to render the
 *   `[VIDEO:id]` markers the agent cites; same surface as /assistant/consent).
 * - GET  /assistant/products → public catalog map (all products-table rows,
 *   public card fields only — the widget boot-fetches it to resolve the
 *   `[REF]` citations the agent writes, extract convention \[\d{4,6}\],
 *   same as extractProductRefs; T6).
 * - POST /assistant/profile → 5-step chat intake upsert (T1 chat-intake):
 *   {customer_id, sex?, age?, goal?, diet?, activity?, sleep?, stress?,
 *   open_note?} → {ok:true}; one row per customer (re-submits update).
 * - GET  /assistant/profile?customer_id=N → {profile: null | {...}} — the
 *   widget boot check that skips the intake when a profile already exists.
 * - POST /assistant/attribution → last-touch attribution for the ALWAYS
 *   requested access code (access-code-always): {customer_id, referrer_id}
 *   → {ok:true}; updates ONLY `referrer_id` (name/email/phone/registeredAt
 *   and consent untouched). Same customer checks as /profile and /ask: 400
 *   invalid customer_id or referrer_id (an unknown referrer_id is 400 — an
 *   invalid input value — not a 404), 404 unknown customer, 401 stale consent
 *   (CONSENT_REQUIRED + consent, same shape as /ask).
 *
 * Product not-found is internal, never a 404 to the client: only valid catalog
 * refs are injected, so the agent never invents details.
 */
/**
 * Optional injection seam mirroring `createAdminRouter`'s: tests can pass a
 * fake `geminiClient` so integration tests stay deterministic (no network,
 * no key, no free-tier quota burn). Production callers pass nothing and get
 * the real client.
 */
export interface AssistantRouterDeps {
  geminiClient?: GeminiClient;
}

export function createAssistantRouter(db: Db, deps: AssistantRouterDeps = {}): Hono {
  const app = new Hono();
  const services = createAssistantServices(db, deps);
  registerAssistantPublicRoutes(app, services);
  registerAssistantConversationRoutes(app, services);
  registerAssistantProfileRoutes(app, services);
  const {
    customers,
    conversations,
    recommendations,
    catalog,
    guidance,
    videos,
    profiles,
    memories,
    bodyMetrics,
    gemini,
  } = services;

  app.post("/ask", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const suppliedConversationId = body.conversation_id != null ? Number(body.conversation_id) : null;

    if (!Number.isInteger(customerId) || !message) {
      return c.json({ error: "customer_id y message son requeridos" }, 400);
    }
    const customer = customers.getById(customerId);
    if (!customer) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    // Consent is VERSION-GATED: stale consent → re-consent required, no recommendation.
    if (!customers.hasCurrentConsent(customerId)) {
      return c.json(
        { error: "CONSENT_REQUIRED", consent: getCurrentConsent() },
        401,
      );
    }

    // Resolve conversation (create if absent, or validate ownership).
    let conversationId: number;
    if (suppliedConversationId != null) {
      if (!conversations.belongsToCustomer(suppliedConversationId, customerId)) {
        return c.json({ error: "conversación no pertenece al customer" }, 403);
      }
      conversationId = suppliedConversationId;
    } else {
      conversationId = conversations.createConversation(customerId).id;
    }

    // Server-side purchase-context injection (not tool-calling).
    const purchaseRefs = conversations.loadPurchases(customerId);
    // Inject the FULL catalog so the agent can recommend to any user (fixes
    // verify WARNING: new users with no purchases got an empty catalog and no
    // suggestions). Purchases stay as personalization context. Only real refs.
    const catalogProducts = catalog.listAll();

    // Persist user message, build history, run the agent.
    conversations.saveMessage(conversationId, "user", message);
    // multi-conversation T1 (S1): refresh the conversation's activity stamp
    // and, while it is still untitled, derive the title from this first user
    // message. Runs with the message persist so the turn counts even if
    // Gemini is unavailable; consent/ownership checks above already passed,
    // so the row exists and belongs to the customer. Prompt building and the
    // memory summarization flow are untouched.
    conversations.touchConversation(conversationId, message);
    const history = conversations.loadHistory(conversationId);
    const guidanceItems = guidance.listEnabled();
    // Enabled (admin-approved) video segments: injected as context AND used
    // to validate the `[VIDEO:id]` markers the agent cites (defensive filter,
    // same pattern as product refs + catalog.lookup).
    const enabledSegments = videos.listEnabledSegments();
    // T2 chat-intake: the customer's intake profile (T1) personalizes the
    // prompt — absent row or all-empty fields ⇒ no profile block injected.
    const profile = profiles.getByCustomer(customerId) ?? null;
    // agent-persona-memory T2 (S1): the long-term per-customer summary so the
    // bot remembers across conversations. Absent/blank ⇒ no block injected.
    const memory = memories.getByCustomer(customerId) ?? null;
    // tamizaje-images T2 (S1): the customer's LATEST body_metrics row for the
    // optional bodyMetricsBlock. No row ⇒ no block (optional, never-blocking).
    const latestBodyMetrics = bodyMetrics.getLatestByCustomer(customerId) ?? null;
    const systemPrompt = buildSystemPrompt(
      { products: catalogProducts },
      { refs: purchaseRefs },
      {
        items: guidanceItems.map((g) => ({
          title: g.title,
          content: g.content,
          productReferences: parseGuidanceRefs(g.productReferences),
        })),
      },
      {
        items: enabledSegments.map((s) => ({
          id: s.id,
          title: s.title,
          condition: s.condition,
          summary: s.summary,
          // Raw integer seconds — videoSegmentsBlock formats the mm:ss range.
          startS: s.startS,
          endS: s.endS,
          // T5: the segment's product mentions paired with catalog refs
          // (catalog-anchored: a mention gains `[ref]` only when it matches a
          // linked product — see pairSegmentProducts).
          products: pairSegmentProducts(
            parseSegmentProductList(s.mentionedProducts),
            parseSegmentProductList(s.productReferences),
            catalogProducts,
          ),
        })),
      },
      profile,
      memory?.content ?? null,
      latestBodyMetrics,
    );

    let rawReply: string;
    try {
      rawReply = await gemini.generate({
        systemPrompt,
        messages: buildHistoryMessages(history, message),
      });
    } catch (err) {
      return c.json({ error: "GEMINI_UNAVAILABLE", message: "Motor de recomendación no disponible" }, 503);
    }

    // Deterministic legal guard.
    const guarded = guardReply(rawReply);

    // Video refs: only ids of ENABLED segments survive; unknown/invented ids
    // are dropped from `video_refs` (the reply text keeps its markers).
    const enabledSegmentIds = new Set(enabledSegments.map((s) => s.id));
    const videoRefs = extractVideoRefs(guarded.reply).filter((id) => enabledSegmentIds.has(id));

    // Append-only audit log entry.
    const refs = extractProductRefs(guarded.reply).filter((r) => catalog.lookup(r).found);
    recommendations.append({
      conversationId,
      customerId,
      symptom: message,
      productReferences: refs,
      rationale: guarded.reply,
      consentVersion: customer.consentVersion,
      guardBlocked: guarded.guardBlocked,
    });

    conversations.saveMessage(conversationId, "assistant", guarded.reply);

    // agent-persona-memory T2 (S1) — long-term memory, BEST-EFFORT and
    // OFF the request path. Every MEMORY_SUMMARIZE_EVERY messages of THIS
    // conversation the reply is summarized (cheap call) and UPSERTed for the
    // customer; a new conversation restarts the counter. The promise is NOT
    // awaited — the customer's reply above is already final, so a slow
    // summarizer never delays the response — and every failure is swallowed
    // inside the task (memory is an enhancement, never a chat dependency).
    void (async () => {
      try {
        const storedUpTo =
          memory && memory.sourceConversationId === conversationId ? memory.upToCount : 0;
        const messageCount = conversations.loadMessages(conversationId).length;
        if (messageCount - storedUpTo >= MEMORY_SUMMARIZE_EVERY) {
          const summary = await summarizeConversation(
            gemini,
            memory?.content ?? null,
            conversations.loadHistory(conversationId),
          );
          if (summary) {
            memories.upsert(customerId, {
              content: summary,
              sourceConversationId: conversationId,
              upToCount: messageCount,
            });
          }
        }
      } catch {
        // Memory is an enhancement, never a chat dependency.
      }
    })();

    return c.json({
      conversation_id: conversationId,
      reply: guarded.reply,
      guard_blocked: guarded.guardBlocked,
      recommended_product_refs: refs,
      video_refs: videoRefs,
    });
  });

  return app;
}

/**
 * Parses the persisted JSON-array of product refs. Defensive: a corrupted row
 * degrades to an empty list instead of crashing the chat.
 */
function parseGuidanceRefs(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}