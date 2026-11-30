import type { Hono } from "hono";
import type { AssistantServices } from "./assistantServices.js";

/**
 * Conversation routes: message history (S1) and the multi-conversation list
 * / creation endpoints (multi-conversation T1).
 */
export function registerAssistantConversationRoutes(app: Hono, services: AssistantServices): void {
  const { customers, conversations } = services;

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
}
