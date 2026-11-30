import type { Db } from "../db/client.js";
import { createCustomerService } from "../services/customerService.js";
import { createConversationService } from "../services/conversationService.js";
import { createRecommendationService } from "../services/recommendationService.js";
import { createCatalogService } from "../services/catalogService.js";
import { createGuidanceService } from "../services/guidanceService.js";
import { createVideoService } from "../services/videoService.js";
import { createProfileService } from "../services/profileService.js";
import { createMemoryService } from "../services/memoryService.js";
import { createBodyMetricService } from "../services/bodyMetricService.js";
import { createGeminiClient, type GeminiClient } from "../agent/gemini.js";
import type { AssistantRouterDeps } from "./assistant.js";

/**
 * Service bundle shared by every assistant route module. Built exactly ONCE
 * per router (`createAssistantRouter` calls `createAssistantServices` a single
 * time): the Gemini client keeps the same injection seam as before
 * (`deps.geminiClient ?? createGeminiClient()`), which tests rely on when
 * they stub `fetch`.
 */
export interface AssistantServices {
  customers: ReturnType<typeof createCustomerService>;
  conversations: ReturnType<typeof createConversationService>;
  recommendations: ReturnType<typeof createRecommendationService>;
  catalog: ReturnType<typeof createCatalogService>;
  guidance: ReturnType<typeof createGuidanceService>;
  videos: ReturnType<typeof createVideoService>;
  profiles: ReturnType<typeof createProfileService>;
  memories: ReturnType<typeof createMemoryService>;
  bodyMetrics: ReturnType<typeof createBodyMetricService>;
  gemini: GeminiClient;
}

export function createAssistantServices(db: Db, deps: AssistantRouterDeps): AssistantServices {
  const customers = createCustomerService(db);
  const conversations = createConversationService(db);
  const recommendations = createRecommendationService(db);
  const catalog = createCatalogService(db);
  const guidance = createGuidanceService(db);
  const videos = createVideoService(db);
  const profiles = createProfileService(db);
  const memories = createMemoryService(db);
  // tamizaje-images T2 (S1): reads the latest body-composition record for
  // the optional bodyMetricsBlock (same service the customer endpoints use).
  const bodyMetrics = createBodyMetricService(db);
  const gemini = deps.geminiClient ?? createGeminiClient();

  return {
    customers,
    conversations,
    recommendations,
    catalog,
    guidance,
    videos,
    profiles,
    memories,
    bodyMetrics,
    gemini,
  };
}
