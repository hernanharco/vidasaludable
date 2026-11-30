import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { assessments } from "../../db/assessmentSchema.js";
import { eq } from "drizzle-orm";

export function registerResultRoutes(app: Hono, db: Db): void {
  // ─── Results (read-only) ───────────────────────────────────────────

  app.get("/results", (c) => {
    const all = db
      .select({
        id: assessments.id,
        patientName: assessments.patientName,
        patientSex: assessments.patientSex,
        patientAge: assessments.patientAge,
        status: assessments.status,
        createdAt: assessments.createdAt,
        completedAt: assessments.completedAt,
      })
      .from(assessments)
      .where(eq(assessments.status, "completed"))
      .all();

    return c.json({ assessments: all });
  });
}
