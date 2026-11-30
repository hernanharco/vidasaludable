import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { registerSymptomRoutes } from "./adminAssessment/symptoms.js";
import { registerNutrientRoutes } from "./adminAssessment/nutrients.js";
import { registerMappingRoutes } from "./adminAssessment/mappings.js";
import { registerResultRoutes } from "./adminAssessment/results.js";

/**
 * Admin assessment management routes.
 *
 * - Access control: handled by the ONE central guard in src/index.ts
 *   (app.use("/admin/*")) — authCore JWT (Bearer or cookie), role
 *   ADMIN/SUPERADMIN, dev open / prod fail-closed. This router has no guard
 *   of its own.
 * - Symptoms:    CRUD with referential check before delete.
 * - Nutrients:   CRUD with referential check before delete.
 * - Mappings:    CRUD on the composite key (symptomId + nutrientId).
 * - Results:     Read-only list of completed assessments with patient info.
 */
export function createAdminAssessmentRouter(db: Db): Hono {
  const app = new Hono();

  registerSymptomRoutes(app, db);
  registerNutrientRoutes(app, db);
  registerMappingRoutes(app, db);
  registerResultRoutes(app, db);

  return app;
}
