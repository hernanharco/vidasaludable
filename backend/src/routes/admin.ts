import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { GeminiClient } from "../agent/gemini.js";
import type { AnalysisAnalyzeFn } from "../services/analysisRunner.js";
import type { AnalysisPreflight } from "../services/analysisPreflight.js";
import type { CloudinaryClient } from "../services/cloudinaryService.js";
import { createAdminServices } from "./admin/services.js";
import { registerCatalogRoutes } from "./admin/catalog.js";
import { registerCustomerRoutes } from "./admin/customers.js";
import { registerAppointmentRoutes } from "./admin/appointments.js";
import { registerCrmRoutes } from "./admin/crm.js";
import { registerGuidanceRoutes } from "./admin/guidance.js";
import { registerVideoRoutes } from "./admin/videos.js";
import { registerVideoSegmentRoutes } from "./admin/videoSegments.js";

/**
 * Optional router dependencies (tests only): inject a fake Gemini client for
 * the advisor summary without stubbing globals or needing an API key.
 */
export interface AdminRouterDeps {
  geminiClient?: GeminiClient;
  /** admin-video-analyze: injectable analyzer (tests run the real route +
   * runner without network/subprocesses; production uses the default). */
  analysisAnalyze?: AnalysisAnalyzeFn;
  /** admin-video-analyze: injectable preflight (cookies, Gemini key, yt-dlp
   * binary). Tests inject the real factory with a fake yt-dlp runner. */
  analysisPreflight?: AnalysisPreflight;
  /** tamizaje-images T1: injectable Cloudinary client (tests use a fake — no
   * network, no credentials; production resolves CLOUDINARY_* env). */
  cloudinaryClient?: CloudinaryClient;
}

/**
 * CRM routes under /admin.
 *
 * - Access control: handled by the ONE central guard in src/index.ts
 *   (app.use("/admin/*")) — authCore JWT (Bearer or cookie), role
 *   ADMIN/SUPERADMIN, dev open / prod fail-closed. This router has no guard
 *   of its own.
 * - `recommendations` is GET-only: the audit log is append-only, so no
 *   POST/PUT/DELETE is exposed here or anywhere (see design ADR + audit spec).
 * - Catalog edits never DELETE: products referenced by purchases or past
 *   recommendations must not be destructively removed (referential integrity).
 * - Videos delete is FK-guarded (409 when segments exist) — see the DELETE
 *   /videos/:id doc comment for the deliberate decision; it never cascades.
 */
export function createAdminRouter(db: Db, deps: AdminRouterDeps = {}): Hono {
  const app = new Hono();
  const services = createAdminServices(db, deps);

  registerCatalogRoutes(app, db, services);
  registerCustomerRoutes(app, db, services);
  registerAppointmentRoutes(app, db);
  registerCrmRoutes(app, db, services);
  registerGuidanceRoutes(app, services);
  registerVideoRoutes(app, db, services);
  registerVideoSegmentRoutes(app, db, services);

  return app;
}
