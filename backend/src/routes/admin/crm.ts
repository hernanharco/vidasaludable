import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { eq } from "drizzle-orm";
import {
  conversations,
  customers,
  messages,
  purchases,
  recommendations as recommendationsTable,
} from "../../db/schema.js";
import { CustomerNotFoundError, SummaryGenerationError } from "../../services/summaryService.js";
import type { AdminServices } from "./services.js";

export function registerCrmRoutes(
  app: Hono,
  db: Db,
  { summaries, conversationsService, recommendations, catalog }: AdminServices,
): void {
  // --- Advisor executive summary (advisor-summary T2): GET reads the stored
  // row (possibly null — no auto-generation, the advisor spends Gemini quota
  // on demand, S3); POST generates or regenerates it from the customer's full
  // history and REPLACES the previous summary (1:1 table). No auth of its own:
  // the central /admin JWT guard in index.ts covers these routes (S2). ---
  app.get("/customers/:id/summary", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    return c.json({ summary: summaries.getSummary(id) });
  });

  app.post("/customers/:id/summary", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    try {
      return c.json({ summary: await summaries.generateSummary(id) });
    } catch (err) {
      if (err instanceof CustomerNotFoundError) {
        return c.json({ error: "customer not found" }, 404);
      }
      if (err instanceof SummaryGenerationError) {
        // Same error shape as the assistant route's Gemini failure.
        return c.json(
          { error: "GEMINI_UNAVAILABLE", message: "Motor de recomendación no disponible" },
          502,
        );
      }
      throw err;
    }
  });

  // --- Conversations: list + view messages + delete. ---
  app.get("/conversations", (c) =>
    c.json({ conversations: db.select().from(conversations).all() }),
  );
  app.delete("/conversations/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const existing = db.select().from(conversations).where(eq(conversations.id, id)).get();
    if (!existing) return c.json({ error: "conversation not found" }, 404);
    // `messages` AND `recommendations` reference `conversations.id`, neither
    // with ON DELETE CASCADE. Deleting only messages and then the conversation
    // threw FOREIGN KEY constraint failed as soon as the conversation had
    // produced a recommendation, surfacing as a bare HTTP 500 on the admin
    // Conversaciones page. Remove every dependent first, atomically.
    db.transaction((tx) => {
      tx.delete(recommendationsTable).where(eq(recommendationsTable.conversationId, id)).run();
      tx.delete(messages).where(eq(messages.conversationId, id)).run();
      tx.delete(conversations).where(eq(conversations.id, id)).run();
    });
    return c.body(null, 204);
  });
  app.get("/conversations/:id/messages", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    return c.json({ messages: conversationsService.loadMessages(id) });
  });

  // --- Purchases: list + create a demo purchase. ---
  app.get("/purchases", (c) =>
    c.json({ purchases: db.select().from(purchases).all() }),
  );
  app.post("/purchases", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const customerId = Number(body.customerId);
    const productReference = String(body.productReference ?? "").trim();
    const qty = Number(body.qty ?? 1);
    if (!Number.isInteger(customerId)) return c.json({ error: "invalid customerId" }, 400);
    if (!productReference) return c.json({ error: "missing productReference" }, 400);
    if (!Number.isInteger(qty) || qty < 1) return c.json({ error: "qty must be a positive integer" }, 400);

    const customer = db.select().from(customers).where(eq(customers.id, customerId)).get();
    if (!customer) return c.json({ error: "customer not found" }, 404);
    if (!catalog.lookup(productReference).found) {
      return c.json({ error: "product not found" }, 404);
    }
    const purchasedAt = body.purchasedAt
      ? String(body.purchasedAt)
      : new Date().toISOString();
    const purchase = db
      .insert(purchases)
      .values({ customerId, productReference, qty, purchasedAt })
      .returning()
      .get();
    return c.json({ purchase }, 201);
  });

  // --- Recommendations: GET-only (append-only audit log). No POST/PUT/DELETE. ---
  app.get("/recommendations", (c) =>
    c.json({ recommendations: recommendations.listAll() }),
  );

}
