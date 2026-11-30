import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import {
  assessmentSymptoms,
  assessmentSymptomNutrients,
  assessmentResponses,
} from "../../db/assessmentSchema.js";
import { eq, sql } from "drizzle-orm";

export function registerSymptomRoutes(app: Hono, db: Db): void {
  // ─── Symptoms ──────────────────────────────────────────────────────

  app.get("/symptoms", (c) => {
    const all = db.select().from(assessmentSymptoms).all();
    return c.json({ symptoms: all });
  });

  app.post("/symptoms", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const id = Number(body.id);
    const nameEs = String(body.nameEs ?? "").trim();
    if (!Number.isInteger(id) || id < 1) {
      return c.json({ error: "id must be a positive integer" }, 400);
    }
    if (!nameEs) return c.json({ error: "missing field: nameEs" }, 400);

    const existing = db
      .select()
      .from(assessmentSymptoms)
      .where(eq(assessmentSymptoms.id, id))
      .get();
    if (existing) {
      return c.json({ error: "symptom id already exists" }, 409);
    }

    const symptom = db
      .insert(assessmentSymptoms)
      .values({ id, nameEs })
      .returning()
      .get();

    return c.json({ symptom }, 201);
  });

  app.put("/symptoms/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const nameEs = String(body.nameEs ?? "").trim();
    if (!nameEs) return c.json({ error: "nameEs cannot be empty" }, 400);

    const updated = db
      .update(assessmentSymptoms)
      .set({ nameEs })
      .where(eq(assessmentSymptoms.id, id))
      .returning()
      .get();

    if (!updated) return c.json({ error: "symptom not found" }, 404);
    return c.json({ symptom: updated });
  });

  app.delete("/symptoms/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);

    // Check if any assessment responses reference this symptom
    const refCount = db
      .select({ count: sql<number>`count(*)` })
      .from(assessmentResponses)
      .where(eq(assessmentResponses.symptomId, id))
      .get();
    if (refCount && refCount.count > 0) {
      return c.json(
        { error: `symptom is referenced by ${refCount.count} assessment responses` },
        409,
      );
    }

    // Check if any mappings reference this symptom
    const mapCount = db
      .select({ count: sql<number>`count(*)` })
      .from(assessmentSymptomNutrients)
      .where(eq(assessmentSymptomNutrients.symptomId, id))
      .get();
    if (mapCount && mapCount.count > 0) {
      return c.json(
        { error: `symptom is referenced by ${mapCount.count} nutrient mappings` },
        409,
      );
    }

    const deleted = db
      .delete(assessmentSymptoms)
      .where(eq(assessmentSymptoms.id, id))
      .returning()
      .get();

    if (!deleted) return c.json({ error: "symptom not found" }, 404);
    return c.body(null, 204);
  });
}
