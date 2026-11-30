import type { Context, Hono } from "hono";
import type { Db } from "../../db/client.js";
import { eq } from "drizzle-orm";
import { bodyMetrics, customerImages, customers } from "../../db/schema.js";
import type { AdminServices } from "./services.js";

export function registerCustomerRoutes(
  app: Hono,
  db: Db,
  { customersService, images, bodyMetricsService }: AdminServices,
): void {
  // --- Customers: list + delete. ---
  app.get("/customers", (c) =>
    c.json({ customers: db.select().from(customers).all() }),
  );
  app.delete("/customers/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    // Routed through the service, which removes the dependent rows first:
    // `customer_profile`, `conversations`, `messages`, `recommendations` and
    // `purchases` reference `customers` with no ON DELETE CASCADE, so a bare
    // `db.delete(customers)` here threw FOREIGN KEY constraint failed for any
    // customer with history and the admin "Eliminar" button failed silently.
    const deleted = customersService.delete(id);
    if (!deleted) return c.json({ error: "customer not found" }, 404);
    return c.body(null, 204);
  });

  /**
   * Resolves the `:id` of a customer-scoped route: malformed id → 400
   * `{error:"invalid id"}`, unknown customer → 404 `{error:"customer not found"}`
   * (the existing admin conventions), otherwise the numeric id.
   */
  const resolveCustomerId = (c: Context): number | Response => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const customer = db.select().from(customers).where(eq(customers.id, id)).get();
    if (!customer) return c.json({ error: "customer not found" }, 404);
    return id;
  };

  // --- Tamizaje: image history (S2, Cloudinary refs only — no binaries) ---
  app.get("/customers/:id/images", (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;
    return c.json({
      images: db.select().from(customerImages).where(eq(customerImages.customerId, customerId)).all(),
    });
  });

  /**
   * Server-side upload proxy: the admin sends base64 in JSON (the gate is the
   * route itself), this endpoint signs and forwards it to Cloudinary and
   * stores ONLY `public_id`/`secure_url` with `uploaded_by='admin'`.
   *
   * 201 {image} on success · 400 invalid body/kind/data · 413 over the 8MB
   * decoded cap · 404 unknown customer · 500 cloudinary not configured
   * (boot-safe: the client fails at call time, not at startup) · 502 upload
   * failure (Cloudinary/network).
   */
  app.post("/customers/:id/images", async (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    // tamizaje-images T1→T2: kind/data/8MB validation, the Cloudinary upload
    // and its 500/502 mapping moved verbatim into imageService (shared with
    // POST /assistant/images). Contracts unchanged (tamizaje-admin tests).
    const result = await images.ingest({ customerId, uploadedBy: "admin", body });
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ image: result.image }, 201);
  });

  // --- Métricas corporales (S1: optional, never-blocking record) ---
  app.get("/customers/:id/body-metrics", (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;
    return c.json({
      bodyMetrics: db.select().from(bodyMetrics).where(eq(bodyMetrics.customerId, customerId)).all(),
    });
  });

  /**
   * Creates or UPSERTs the record for `measured_at` (one row per customer
   * + date, enforced by body_metrics_customer_measured_unique). Absent
   * fields KEEP their stored value on update — partial records are valid by
   * design, so a one-field correction cannot wipe a full RENPHO import.
   * 201 on create, 200 on upsert.
   *
   * tamizaje-images T1→T2: the wire validation + upsert moved verbatim into
   * bodyMetricService (shared with POST /assistant/body-metrics). Contracts
   * unchanged (tamizaje-admin tests).
   */
  app.post("/customers/:id/body-metrics", async (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const result = bodyMetricsService.upsertFromWire(customerId, body);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ bodyMetric: result.bodyMetric }, result.status);
  });

}
