// Dev-only CRM client for the /admin pages.
//
// Every request goes through the Vite dev proxy (`/api/*` → backend, prefix
// stripped). The backend returns 401/403 outside NODE_ENV=development — the
// admin UI surfaces that guard as a friendly message rather than assuming
// access. In production the authCore JWT rides along as `Authorization:
// Bearer` (the Vercel rewrite is same-origin, so the cookie would too — the
// explicit header keeps the dev proxy honest).

import { getToken, clearToken } from "../lib/auth";

import type {
  Product,
  ProductInput,
  Customer,
  Conversation,
  CustomerSummary,
  Message,
  Purchase,
  PurchaseInput,
  Recommendation,
  Guidance,
  Referrer,
  ReferrerWithStats,
  GuidanceInput,
  GuidancePatch,
  AssessmentSymptom,
  AssessmentNutrient,
  AssessmentMapping,
  AssessmentResult,
  Video,
  VideoInput,
  VideoPatch,
  VideoSegment,
  SegmentInput,
  SegmentPatch,
  CustomerImage,
  CustomerImageInput,
  BodyMetric,
  BodyMetricInput,
  Appointment,
  AppointmentPatch,
} from "./apiTypes";
export type * from "./apiTypes";
export { BODY_METRIC_FIELDS } from "./apiTypes";

export class AdminError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AdminError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/admin${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...init,
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (
      res.status === 401 &&
      (body.error === "token_requerido" || body.error === "token_invalido")
    ) {
      // Session expired or token rejected: drop the cookie and return to the
      // login screen. 403 (role) is left to the caller — never a redirect loop.
      clearToken();
      window.location.assign("/admin/login");
    }
    throw new AdminError(res.status, body.error ?? `HTTP ${res.status}`);
  }
  return body as unknown as T;
}

export const api = {
  listProducts: () => request<{ products: Product[] }>("/catalog"),
  createProduct: (input: ProductInput) =>
    request<{ product: Product }>("/catalog", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateProduct: (reference: string, patch: Partial<ProductInput>) =>
    request<{ product: Product }>(`/catalog/${encodeURIComponent(reference)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  deleteProduct: (reference: string) =>
    request<null>(`/catalog/${encodeURIComponent(reference)}`, { method: "DELETE" }),
  listCustomers: () => request<{ customers: Customer[] }>("/customers"),
  deleteCustomer: (id: number) => request<null>(`/customers/${id}`, { method: "DELETE" }),
  // GET → { summary: CustomerSummary | null }; POST generates/replaces
  // (takes a few seconds) and 404s for an unknown customer.
  getCustomerSummary: (id: number) =>
    request<{ summary: CustomerSummary | null }>(`/customers/${id}/summary`),
  generateCustomerSummary: (id: number) =>
    request<{ summary: CustomerSummary }>(`/customers/${id}/summary`, {
      method: "POST",
    }),
  listConversations: () =>
    request<{ conversations: Conversation[] }>("/conversations"),
  deleteConversation: (id: number) =>
    request<null>(`/conversations/${id}`, { method: "DELETE" }),
  listMessages: (id: number) =>
    request<{ messages: Message[] }>(`/conversations/${id}/messages`),
  listPurchases: () => request<{ purchases: Purchase[] }>("/purchases"),
  createPurchase: (input: PurchaseInput) =>
    request<{ purchase: Purchase }>("/purchases", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  listRecommendations: () =>
    request<{ recommendations: Recommendation[] }>("/recommendations"),
  listGuidance: () => request<{ guidance: Guidance[] }>("/guidance"),
  createGuidance: (input: GuidanceInput) =>
    request<{ guidance: Guidance }>("/guidance", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateGuidance: (id: number, patch: GuidancePatch) =>
    request<{ guidance: Guidance }>(`/guidance/${id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  toggleGuidance: (id: number, enabled: number) =>
    request<{ guidance: Guidance }>(`/guidance/${id}`, {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
  deleteGuidance: (id: number) =>
    request<null>(`/guidance/${id}`, { method: "DELETE" }),

  // ─── Assessment CRUD ──────────────────────────────────────────
  listAssessmentSymptoms: () =>
    request<{ symptoms: AssessmentSymptom[] }>("/assessment/symptoms"),
  createAssessmentSymptom: (input: { id: number; nameEs: string }) =>
    request<{ symptom: AssessmentSymptom }>("/assessment/symptoms", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateAssessmentSymptom: (id: number, patch: { nameEs: string }) =>
    request<{ symptom: AssessmentSymptom }>(`/assessment/symptoms/${id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  deleteAssessmentSymptom: (id: number) =>
    request<null>(`/assessment/symptoms/${id}`, { method: "DELETE" }),

  listAssessmentNutrients: () =>
    request<{ nutrients: AssessmentNutrient[] }>("/assessment/nutrients"),
  createAssessmentNutrient: (input: { id: string; name: string; type: string }) =>
    request<{ nutrient: AssessmentNutrient }>("/assessment/nutrients", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateAssessmentNutrient: (id: string, patch: { name?: string; type?: string }) =>
    request<{ nutrient: AssessmentNutrient }>(`/assessment/nutrients/${id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  deleteAssessmentNutrient: (id: string) =>
    request<null>(`/assessment/nutrients/${id}`, { method: "DELETE" }),

  listAssessmentMappings: () =>
    request<{ mappings: AssessmentMapping[] }>("/assessment/mappings"),
  createAssessmentMapping: (input: { symptomId: number; nutrientId: string; weight: number }) =>
    request<{ mapping: AssessmentMapping }>("/assessment/mappings", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateAssessmentMapping: (input: { symptomId: number; nutrientId: string; weight: number }) =>
    request<{ mapping: AssessmentMapping }>("/assessment/mappings", {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  deleteAssessmentMapping: (input: { symptomId: number; nutrientId: string }) =>
    request<null>("/assessment/mappings", {
      method: "DELETE",
      body: JSON.stringify(input),
    }),

  listAssessmentResults: () =>
    request<{ assessments: AssessmentResult[] }>("/assessment/results"),

  // Referrers
  listReferrers: () => request<{ referrers: ReferrerWithStats[] }>("/referrers"),
  createReferrer: (input: { code: string; name: string; phone?: string; email?: string }) =>
    request<{ referrer: Referrer }>("/referrers", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateReferrer: (id: number, patch: Partial<{ code: string; name: string; phone: string | null; email: string | null; active: number }>) =>
    request<{ referrer: Referrer }>(`/referrers/${id}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    }),
  deleteReferrer: (id: number) =>
    request<null>(`/referrers/${id}`, { method: "DELETE" }),

  // ─── Educational videos + segments (T9 admin CRM) ──────────────
  listVideos: () => request<{ videos: Video[] }>("/videos"),
  createVideo: (input: VideoInput) =>
    request<{ video: Video }>("/videos", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateVideo: (id: number, patch: VideoPatch) =>
    request<{ video: Video }>(`/videos/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  // 409 { error, count } when segments still reference the video → AdminError
  deleteVideo: (id: number) => request<null>(`/videos/${id}`, { method: "DELETE" }),
  /** admin-video-analyze S1/S2: fire the server-side pipeline.
   * 202 = claimed (analysisState 'running'; the CRM polls GET /videos);
   * 400 = supplied transcript is not a json3 object → AdminError;
   * 409 = another analysis is in flight → AdminError;
   * 503 = the server cannot run the analysis (unreadable YouTube cookie
   * master, gemini_not_configured, …) → AdminError carrying the Spanish
   * cause; nothing was claimed.
   * With `transcript` the body is `{ transcript }` and the backend analyzes
   * it as-is, skipping yt-dlp entirely; omitting it keeps the original
   * body-less request (server-side acquisition). `init.headers` is left
   * alone on purpose: `request` already sends Content-Type: application/json,
   * and an init-level `headers` would replace that object wholesale,
   * dropping the Authorization token. */
  analyzeVideo: (id: number, transcript?: unknown) =>
    request<{ video: Video }>(`/videos/${id}/analyze`, {
      method: "POST",
      ...(transcript !== undefined ? { body: JSON.stringify({ transcript }) } : {}),
    }),
  /** Human-readable variant of the transcript flow: `{ transcriptText }`
   * carries the panel copy pasted from YouTube (header lines plus timestamp
   * lines like `0:18` / `0:01:18`) and the backend extracts the cues
   * server-side — 400 { error } when the text yields no cues. Same endpoint,
   * same error handling as `analyzeVideo`; exactly one of `transcript` /
   * `transcriptText` is ever sent (the backend 400s on both together).
   * `init.headers` stays absent for the same reason as above: an init-level
   * `headers` would replace `request`'s object wholesale and drop the token. */
  analyzeVideoFromText: (id: number, text: string) =>
    request<{ video: Video }>(`/videos/${id}/analyze`, {
      method: "POST",
      body: JSON.stringify({ transcriptText: text }),
    }),
  listVideoSegments: (videoId?: number) =>
    request<{ segments: VideoSegment[] }>(
      videoId == null ? "/video-segments" : `/video-segments?video_id=${videoId}`,
    ),
  createVideoSegment: (input: SegmentInput) =>
    request<{ segment: VideoSegment }>("/video-segments", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateVideoSegment: (id: number, patch: SegmentPatch) =>
    request<{ segment: VideoSegment }>(`/video-segments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteVideoSegment: (id: number) =>
    request<null>(`/video-segments/${id}`, { method: "DELETE" }),
  /** CRM bulk delete: one request for the selected ids; `deleted` counts only
   * rows that actually existed (stale ids from a stale UI count 0). */
  bulkDeleteVideoSegments: (ids: number[]) =>
    request<{ deleted: number }>("/video-segments/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),

  // ─── Tamizaje: imágenes, métricas corporales y citas (T3) ─────
  /** Historial Cloudinary del cliente (refs, nunca binarios). */
  listCustomerImages: (id: number) =>
    request<{ images: CustomerImage[] }>(`/customers/${id}/images`),
  /** Upload proxy: envía base64/data-URI, el backend firma y sube. 201 {image}. */
  uploadCustomerImage: (id: number, input: CustomerImageInput) =>
    request<{ image: CustomerImage }>(`/customers/${id}/images`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  listCustomerBodyMetrics: (id: number) =>
    request<{ bodyMetrics: BodyMetric[] }>(`/customers/${id}/body-metrics`),
  /** Upsert por measured_at: 201 al crear, 200 al actualizar. */
  createCustomerBodyMetric: (id: number, input: BodyMetricInput) =>
    request<{ bodyMetric: BodyMetric }>(`/customers/${id}/body-metrics`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  /** Lista GLOBAL (incluye las filas públicas del landing): filtrar por customerId. */
  listAppointments: () =>
    request<{ appointments: Appointment[] }>("/appointments"),
  updateAppointment: (id: number, patch: AppointmentPatch) =>
    request<{ appointment: Appointment }>(`/appointments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
};