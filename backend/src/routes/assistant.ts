import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { createCustomerService } from "../services/customerService.js";
import { createConversationService } from "../services/conversationService.js";
import { createRecommendationService } from "../services/recommendationService.js";
import { createCatalogService } from "../services/catalogService.js";
import { createGuidanceService } from "../services/guidanceService.js";
import { createVideoService, parseSegmentProductList } from "../services/videoService.js";
import { createProfileService } from "../services/profileService.js";
import { createMemoryService } from "../services/memoryService.js";
import { createBodyMetricService } from "../services/bodyMetricService.js";
import { createGeminiClient, type GeminiClient } from "../agent/gemini.js";
import { summarizeConversation, MEMORY_SUMMARIZE_EVERY } from "../agent/memory.js";
import { buildSystemPrompt, buildHistoryMessages, extractProductRefs, extractVideoRefs, pairSegmentProducts } from "../agent/prompt.js";
import { guardReply } from "../agent/guard.js";
import { getCurrentConsent } from "../config/consent.js";
import type { Product } from "../db/schema.js";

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
  const customers = createCustomerService(db);
  const conversations = createConversationService(db);
  const recommendations = createRecommendationService(db);
  const catalog = createCatalogService(db);
  const guidance = createGuidanceService(db);
  const videos = createVideoService(db);
  const profiles = createProfileService(db);
  const memories = createMemoryService(db);
  // tamizaje-images T2 (S1): reads the latest body-composition record for
  // the optional bodyMetricsBlock (same service the customer endpoints use).
  const bodyMetrics = createBodyMetricService(db);
  const gemini = deps.geminiClient ?? createGeminiClient();

  app.get("/consent", (c) => {
    return c.json(getCurrentConsent());
  });

  // Public segment map for the chat widget: ENABLED segments only, each with
  // its resolved YouTube URL (clip wins, original deep-link fallback).
  app.get("/videos", (c) => {
    const cards = videos.listEnabledSegmentCards();
    return c.json({
      videos: cards.map((card) => ({
        id: card.id, // SEGMENT id — the `[VIDEO:id]` marker the agent cites
        title: card.title,
        // segment-multi-symptom wire: the ordered symptom set + the DERIVED
        // condition (symptom names joined with " / ", null when empty).
        symptomIds: card.symptomIds,
        condition: card.condition,
        summary: card.summary,
        url: resolveSegmentUrl(card),
        speaker: card.speaker,
        // T4 Phase A: raw integer seconds — the frontend formats to mm:ss.
        startS: card.startS,
        endS: card.endS,
        // T5: valid catalog refs linked to the segment (parsed by the service),
        // for the frontend product cards that pair with `[VIDEO:id]` cites.
        productReferences: card.productReferences,
      })),
    });
  });

  // T6 — public product catalog for the chat widget's `[REF]` citations.
  // Same public surface as /assistant/videos (no auth): all products-table
  // rows, mapped to the exact ProductCard fields the frontend renders. The
  // payload deliberately exposes only the public card shape — size, dosage
  // and ingredients stay server-side.
  app.get("/products", (c) => {
    const rows = catalog.listAll();
    return c.json({
      products: rows.map((p) => ({
        reference: p.reference, // the `[ref]` citation token the agent writes
        name: p.name,
        price: p.price, // number on the wire; the card formats to es-ES currency
        category: p.category,
        benefits: p.benefits,
        disclaimer: p.disclaimer,
      })),
    });
  });

  app.get("/history", (c) => {
    const conversationId = Number(c.req.query("conversation_id"));
    const customerId = Number(c.req.query("customer_id"));
    if (!Number.isInteger(conversationId) || !Number.isInteger(customerId)) {
      return c.json({ error: "conversation_id y customer_id son requeridos" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }
    if (!conversations.belongsToCustomer(conversationId, customerId)) {
      return c.json({ error: "conversación no pertenece al customer" }, 403);
    }
    return c.json({ messages: conversations.loadHistory(conversationId) });
  });

  // multi-conversation T1 (S1) — the customer's conversation list for the
  // sidebar: newest activity (`updated_at`) first, customer-scoped with the
  // same checks as /profile and /history (400 invalid customer_id, 404
  // unknown customer). Never leaks another customer's conversations.
  app.get("/conversations", (c) => {
    const customerId = Number(c.req.query("customer_id"));
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }
    return c.json({
      conversations: conversations.listByCustomer(customerId).map((item) => ({
        id: item.id,
        customer_id: item.customerId,
        title: item.title,
        updated_at: item.updatedAt,
        created_at: item.createdAt,
        snippet: item.snippet,
      })),
    });
  });

  // multi-conversation T1 (S1) — "Nueva conversación": an EMPTY conversation
  // for the customer (no messages, no title). Same 400/404 customer checks
  // as /profile. The frontend swaps its conversation_id and loads history.
  app.post("/conversations", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    const conversation = conversations.createConversation(customerId);
    return c.json({ conversation_id: conversation.id });
  });

  // T1 chat-intake — per-customer intake profile (the 5-step questionnaire).
  // Customer-scoped with the same checks as /history and /ask: 400 on an
  // invalid customer_id, 404 when the customer does not exist. The write is a
  // deterministic UPSERT (no LLM): exactly one row per customer.
  app.post("/profile", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    profiles.upsert(customerId, {
      sex: typeof body.sex === "string" ? body.sex : undefined,
      age: readAge(body.age),
      goal: typeof body.goal === "string" ? body.goal : undefined,
      diet: typeof body.diet === "string" ? body.diet : undefined,
      activity: typeof body.activity === "string" ? body.activity : undefined,
      sleep: typeof body.sleep === "string" ? body.sleep : undefined,
      stress: typeof body.stress === "string" ? body.stress : undefined,
      openNote: typeof body.open_note === "string" ? body.open_note : undefined,
      weight: readOptionalNumber(body.weight),
      height: readOptionalNumber(body.height),
      conditions: typeof body.conditions === "string" ? body.conditions : undefined,
      allergies: typeof body.allergies === "string" ? body.allergies : undefined,
    });
    return c.json({ ok: true });
  });

  // T1 access-code-always — last-touch attribution for a returning visitor.
  // The code is requested on EVERY visit, so this endpoint only swaps
  // `referrer_id`; it deliberately does NOT re-consent (consent must already
  // be current) and never touches identity/registration columns. Mirrors the
  // customer checks of /profile (400/404) and /ask (401 CONSENT_REQUIRED).
  app.post("/attribution", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    const referrerId = Number(body.referrer_id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!Number.isInteger(referrerId) || referrerId <= 0) {
      return c.json({ error: "referrer_id inválido" }, 400);
    }

    const result = customers.attribution({ customerId, referrerId });
    switch (result.status) {
      case "ok":
        return c.json({ ok: true });
      case "not_found":
        return c.json({ error: "customer no encontrado" }, 404);
      case "consent_required":
        return c.json({ error: "CONSENT_REQUIRED", consent: getCurrentConsent() }, 401);
      case "invalid":
        // Unknown referrer_id (the id format was validated above).
        return c.json({ error: result.reason }, 400);
    }
  });

  app.get("/profile", (c) => {
    const customerId = Number(c.req.query("customer_id"));
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    const profile = profiles.getByCustomer(customerId);
    return c.json({
      profile: profile
        ? {
            customer_id: profile.customerId,
            sex: profile.sex,
            age: profile.age,
            goal: profile.goal,
            diet: profile.diet,
            activity: profile.activity,
            sleep: profile.sleep,
            stress: profile.stress,
            open_note: profile.openNote,
            weight: profile.weight,
            height: profile.height,
            conditions: profile.conditions,
            allergies: profile.allergies,
            updated_at: profile.updatedAt,
          }
        : null,
    });
  });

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
 * URL resolution (ODD contract, exact rule): a physical clip on the owner's
 * channel wins — `watch?v=<clip>`; otherwise a deep link into the ORIGINAL
 * video at the segment start: `watch?v=<original>&t=<startS>` with INTEGER
 * seconds and no `s` suffix. The fallback is the pre-permission deep link
 * (docs/video-permissions.md) — the chat never depends on a clip existing.
 */
function resolveSegmentUrl(card: {
  clipYoutubeId: string | null;
  youtubeId: string;
  startS: number;
}): string {
  if (card.clipYoutubeId) {
    return `https://www.youtube.com/watch?v=${card.clipYoutubeId}`;
  }
  return `https://www.youtube.com/watch?v=${card.youtubeId}&t=${card.startS}`;
}

/**
 * Coerces the intake `age` field to a finite number. Missing or non-numeric
 * input is dropped (undefined) so the INTEGER column never stores garbage —
 * no hard validation beyond that (frontend sends chips values).
 */
function readAge(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * intake-health-data — optional numeric field (weight kg / height meters).
 * Same convention as readAge: absent/empty → undefined (keeps previous
 * value on upsert), non-finite → undefined (never persisted as garbage).
 */
function readOptionalNumber(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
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