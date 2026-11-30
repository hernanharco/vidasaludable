import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { count, eq } from "drizzle-orm";
import { products, purchases } from "../../db/schema.js";
import type { AdminServices } from "./services.js";

export function registerCatalogRoutes(app: Hono, db: Db, { catalog }: AdminServices): void {
  // --- Catalog (products): list, create, edit. No destructive delete. ---
  app.get("/catalog", (c) => c.json({ products: catalog.listAll() }));

  app.post("/catalog", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const required = [
      "reference",
      "name",
      "category",
      "size",
      "benefits",
      "dosage",
      "ingredients",
      "disclaimer",
    ];
    for (const field of required) {
      if (body[field] == null || String(body[field]).trim() === "") {
        return c.json({ error: `missing field: ${field}` }, 400);
      }
    }
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) {
      return c.json({ error: "price must be a non-negative number" }, 400);
    }
    const reference = String(body.reference).trim();
    if (catalog.lookup(reference).found) {
      return c.json({ error: "reference already exists" }, 409);
    }
    const product = catalog.create({
      reference,
      name: String(body.name),
      category: String(body.category),
      size: String(body.size),
      price,
      benefits: String(body.benefits),
      dosage: String(body.dosage),
      ingredients: String(body.ingredients),
      disclaimer: String(body.disclaimer),
    });
    return c.json({ product }, 201);
  });

  app.put("/catalog/:reference", async (c) => {
    const reference = c.req.param("reference");
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Record<string, string | number> = {};
    const stringFields = [
      "name",
      "category",
      "size",
      "benefits",
      "dosage",
      "ingredients",
      "disclaimer",
    ] as const;
    for (const field of stringFields) {
      if (body[field] != null) patch[field] = String(body[field]);
    }
    if (body.price != null) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) {
        return c.json({ error: "price must be a non-negative number" }, 400);
      }
      patch.price = price;
    }
    if (Object.keys(patch).length === 0) {
      return c.json({ error: "nothing to update" }, 400);
    }

    const product = catalog.update(reference, patch);
    if (!product) return c.json({ error: "reference not found" }, 404);
    return c.json({ product });
  });

  app.delete("/catalog/:reference", (c) => {
    const reference = c.req.param("reference");
    const [row] = db
      .select({ cnt: count() })
      .from(purchases)
      .where(eq(purchases.productReference, reference))
      .all();
    if (row && row.cnt > 0) {
      return c.json({ error: "reference in use", count: row.cnt }, 409);
    }
    const deleted = db.delete(products).where(eq(products.reference, reference)).returning().get();
    if (!deleted) return c.json({ error: "reference not found" }, 404);
    return c.body(null, 204);
  });

}
