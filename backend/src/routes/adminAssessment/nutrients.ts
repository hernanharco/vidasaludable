import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import {
  assessmentNutrients,
  assessmentSymptomNutrients,
  assessmentResults,
} from "../../db/assessmentSchema.js";
import { eq, sql } from "drizzle-orm";

export function registerNutrientRoutes(app: Hono, db: Db): void {
  // ─── Nutrients ─────────────────────────────────────────────────────

  app.get("/nutrients", (c) => {
    const all = db.select().from(assessmentNutrients).all();
    return c.json({ nutrients: all });
  });

  app.post("/nutrients", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const id = String(body.id ?? "").trim();
    const name = String(body.name ?? "").trim();
    const type = String(body.type ?? "").trim();
    if (!id) return c.json({ error: "missing field: id" }, 400);
    if (!name) return c.json({ error: "missing field: name" }, 400);
    if (!type) return c.json({ error: "missing field: type" }, 400);

    const validTypes = ["vitamin", "mineral", "fatty_acid", "supplement"];
    if (!validTypes.includes(type)) {
      return c.json(
        { error: `type must be one of: ${validTypes.join(", ")}` },
        400,
      );
    }

    const existing = db
      .select()
      .from(assessmentNutrients)
      .where(eq(assessmentNutrients.id, id))
      .get();
    if (existing) {
      return c.json({ error: "nutrient id already exists" }, 409);
    }

    const nutrient = db
      .insert(assessmentNutrients)
      .values({ id, name, type })
      .returning()
      .get();

    return c.json({ nutrient }, 201);
  });

  app.put("/nutrients/:id", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Record<string, string> = {};
    if (body.name != null) {
      const name = String(body.name).trim();
      if (!name) return c.json({ error: "name cannot be empty" }, 400);
      patch.name = name;
    }
    if (body.type != null) {
      const type = String(body.type).trim();
      const validTypes = ["vitamin", "mineral", "fatty_acid", "supplement"];
      if (!validTypes.includes(type)) {
        return c.json(
          { error: `type must be one of: ${validTypes.join(", ")}` },
          400,
        );
      }
      patch.type = type;
    }

    if (Object.keys(patch).length === 0) {
      return c.json({ error: "nothing to update" }, 400);
    }

    const updated = db
      .update(assessmentNutrients)
      .set(patch)
      .where(eq(assessmentNutrients.id, id))
      .returning()
      .get();

    if (!updated) return c.json({ error: "nutrient not found" }, 404);
    return c.json({ nutrient: updated });
  });

  app.delete("/nutrients/:id", (c) => {
    const id = c.req.param("id");

    // Check assessment results referencing this nutrient
    const resCount = db
      .select({ count: sql<number>`count(*)` })
      .from(assessmentResults)
      .where(eq(assessmentResults.nutrientId, id))
      .get();
    if (resCount && resCount.count > 0) {
      return c.json(
        { error: `nutrient is referenced by ${resCount.count} assessment results` },
        409,
      );
    }

    // Check mappings referencing this nutrient
    const mapCount = db
      .select({ count: sql<number>`count(*)` })
      .from(assessmentSymptomNutrients)
      .where(eq(assessmentSymptomNutrients.nutrientId, id))
      .get();
    if (mapCount && mapCount.count > 0) {
      return c.json(
        { error: `nutrient is referenced by ${mapCount.count} symptom mappings` },
        409,
      );
    }

    const deleted = db
      .delete(assessmentNutrients)
      .where(eq(assessmentNutrients.id, id))
      .returning()
      .get();

    if (!deleted) return c.json({ error: "nutrient not found" }, 404);
    return c.body(null, 204);
  });
}
