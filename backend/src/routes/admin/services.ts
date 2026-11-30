import type { Db } from "../../db/client.js";
import { createCatalogService } from "../../services/catalogService.js";
import { createGuidanceService } from "../../services/guidanceService.js";
import { createVideoService } from "../../services/videoService.js";
import { createAnalysisRunner } from "../../services/analysisRunner.js";
import { createAnalysisPreflight } from "../../services/analysisPreflight.js";
import { createRecommendationService } from "../../services/recommendationService.js";
import { createConversationService } from "../../services/conversationService.js";
import { createCustomerService } from "../../services/customerService.js";
import { createCloudinaryClient } from "../../services/cloudinaryService.js";
// tamizaje-images: IMAGE_KINDS / MAX_IMAGE_BYTES / BODY_METRIC_FIELDS /
// BODY_METRIC_COLUMNS moved VERBATIM to services/imageService.ts and
// services/bodyMetricService.ts (shared with the customer T2 surface);
// the admin routes import and use them from there.
import { createImageService } from "../../services/imageService.js";
import { createBodyMetricService } from "../../services/bodyMetricService.js";
import { createSummaryService } from "../../services/summaryService.js";
// Type-only cycle (documented, like assistantServices.ts): AdminRouterDeps
// stays in routes/admin.ts (public surface); `import type` is erased at
// runtime, so the value dependency stays one-way (admin.js → admin/services.js).
import type { AdminRouterDeps } from "../admin.js";

/**
 * Service bundle shared by every admin route module. Built exactly ONCE per
 * router (`createAdminRouter` calls `createAdminServices` a single time):
 * the Cloudinary client keeps the same injection seam as before
 * (`deps.cloudinaryClient ?? createCloudinaryClient()`), which tests rely on
 * when they inject a fake.
 */
export interface AdminServices {
  catalog: ReturnType<typeof createCatalogService>;
  recommendations: ReturnType<typeof createRecommendationService>;
  conversationsService: ReturnType<typeof createConversationService>;
  cloudinary: ReturnType<typeof createCloudinaryClient>;
  customersService: ReturnType<typeof createCustomerService>;
  images: ReturnType<typeof createImageService>;
  bodyMetricsService: ReturnType<typeof createBodyMetricService>;
  guidanceService: ReturnType<typeof createGuidanceService>;
  videoService: ReturnType<typeof createVideoService>;
  analysisRunner: ReturnType<typeof createAnalysisRunner>;
  analysisPreflight: ReturnType<typeof createAnalysisPreflight>;
  summaries: ReturnType<typeof createSummaryService>;
}

export function createAdminServices(db: Db, deps: AdminRouterDeps): AdminServices {
  const catalog = createCatalogService(db);
  const recommendations = createRecommendationService(db);
  const conversationsService = createConversationService(db);
  // Default reads CLOUDINARY_* env lazily at call time — constructing it here
  // never throws, so an unconfigured server boots and only the upload call
  // fails (clear 500, see POST /customers/:id/images).
  const cloudinary = deps.cloudinaryClient ?? createCloudinaryClient();
  const customersService = createCustomerService(db, { cloudinary });
  // Shared tamizaje ingest/upsert (default client constructed lazily above —
  // boot stays safe; failures surface per call, see the routes).
  const images = createImageService(db, { cloudinary });
  const bodyMetricsService = createBodyMetricService(db);
  const guidanceService = createGuidanceService(db);
  const videoService = createVideoService(db);
  const analysisRunner = createAnalysisRunner(db, deps.analysisAnalyze);
  const analysisPreflight = deps.analysisPreflight ?? createAnalysisPreflight();
  const summaries = createSummaryService(db, deps.geminiClient);
  return {
    catalog,
    recommendations,
    conversationsService,
    cloudinary,
    customersService,
    images,
    bodyMetricsService,
    guidanceService,
    videoService,
    analysisRunner,
    analysisPreflight,
    summaries,
  };
}
