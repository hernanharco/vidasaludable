import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import {
  assessmentSymptoms,
  assessmentNutrients,
  assessmentSymptomNutrients,
} from "../../db/assessmentSchema.js";
import { eq, and } from "drizzle-orm";

export function registerMappingRoutes(app: Hono, db: Db): void {
  // ─── Mappings (symptom ↔ nutrient) ─────────────────────────────────

  app.get("/mappings", (c) => {
    const all = db
      .select({
        symptomId: assessmentSymptomNutrients.symptomId,
        nutrientId: assessmentSymptomNutrients.nutrientId,
        weight: assessmentSymptomNutrients.weight,
        symptomName: assessmentSymptoms.nameEs,
        nutrientName: assessmentNutrients.name,
      })
      .from(assessmentSymptomNutrients)
      .innerJoin(
        assessmentSymptoms,
        eq(assessmentSymptomNutrients.symptomId, assessmentSymptoms.id),
      )
      .innerJoin(
        assessmentNutrients,
        eq(assessmentSymptomNutrients.nutrientId, assessmentNutrients.id),
      )
      .all();

    return c.json({ mappings: all });
  });

  app.post("/mappings", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const symptomId = Number(body.symptomId);
    const nutrientId = String(body.nutrientId ?? "").trim();
    const weight = Number(body.weight ?? 1);

    if (!Number.isInteger(symptomId)) {
      return c.json({ error: "symptomId must be an integer" }, 400);
    }
    if (!nutrientId) {
      return c.json({ error: "missing field: nutrientId" }, 400);
    }
    if (!Number.isInteger(weight) || weight < 1 || weight > 2) {
      return c.json({ error: "weight must be 1 or 2" }, 400);
    }

    // Verify symptom exists
    const symptom = db
      .select()
      .from(assessmentSymptoms)
      .where(eq(assessmentSymptoms.id, symptomId))
      .get();
    if (!symptom) return c.json({ error: "symptom not found" }, 404);

    // Verify nutrient exists
    const nutrient = db
      .select()
      .from(assessmentNutrients)
      .where(eq(assessmentNutrients.id, nutrientId))
      .get();
    if (!nutrient) return c.json({ error: "nutrient not found" }, 404);

    // Check for duplicate composite key
    const existing = db
      .select()
      .from(assessmentSymptomNutrients)
      .where(
        and(
          eq(assessmentSymptomNutrients.symptomId, symptomId),
          eq(assessmentSymptomNutrients.nutrientId, nutrientId),
        ),
      )
      .get();
    if (existing) {
      return c.json({ error: "mapping already exists for this symptom+nutrient" }, 409);
    }

    const mapping = db
      .insert(assessmentSymptomNutrients)
      .values({ symptomId, nutrientId, weight })
      .returning()
      .get();

    return c.json({ mapping }, 201);
  });

  app.put("/mappings", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const symptomId = Number(body.symptomId);
    const nutrientId = String(body.nutrientId ?? "").trim();
    const weight = Number(body.weight);

    if (!Number.isInteger(symptomId)) {
      return c.json({ error: "symptomId must be an integer" }, 400);
    }
    if (!nutrientId) {
      return c.json({ error: "missing field: nutrientId" }, 400);
    }
    if (!Number.isInteger(weight) || weight < 1 || weight > 2) {
      return c.json({ error: "weight must be 1 or 2" }, 400);
    }

    const updated = db
      .update(assessmentSymptomNutrients)
      .set({ weight })
      .where(
        and(
          eq(assessmentSymptomNutrients.symptomId, symptomId),
          eq(assessmentSymptomNutrients.nutrientId, nutrientId),
        ),
      )
      .returning()
      .get();

    if (!updated) return c.json({ error: "mapping not found" }, 404);
    return c.json({ mapping: updated });
  });

  app.delete("/mappings", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const symptomId = Number(body.symptomId);
    const nutrientId = String(body.nutrientId ?? "").trim();

    if (!Number.isInteger(symptomId)) {
      return c.json({ error: "symptomId must be an integer" }, 400);
    }
    if (!nutrientId) {
      return c.json({ error: "missing field: nutrientId" }, 400);
    }

    const deleted = db
      .delete(assessmentSymptomNutrients)
      .where(
        and(
          eq(assessmentSymptomNutrients.symptomId, symptomId),
          eq(assessmentSymptomNutrients.nutrientId, nutrientId),
        ),
      )
      .returning()
      .get();

    if (!deleted) return c.json({ error: "mapping not found" }, 404);
    return c.body(null, 204);
  });
}
