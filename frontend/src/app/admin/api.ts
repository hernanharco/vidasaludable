// Dev-only CRM client for the /admin pages.
//
// Every request goes through the Vite dev proxy (`/api/*` → backend, prefix
// stripped). The backend returns 401/403 outside NODE_ENV=development — the
// admin UI surfaces that guard as a friendly message rather than assuming
// access. In production the authCore JWT rides along as `Authorization:
// Bearer` (the Vercel rewrite is same-origin, so the cookie would too — the
// explicit header keeps the dev proxy honest).

import { getToken, clearToken } from "../lib/auth";

export interface Product {
  reference: string;
  name: string;
  category: string;
  size: string;
  price: number;
  benefits: string;
  dosage: string;
  ingredients: string;
  disclaimer: string;
}

export type ProductInput = Omit<Product, "reference"> & { reference: string };

export interface Customer {
  id: number;
  name: string;
  email: string;
  phone: string;
  referrerPhone: string | null;
  referrerId: number | null;
  referrerName?: string | null;
  consentVersion: number;
  consentTimestamp: string;
  registeredAt: string;
  createdAt: string;
}

export interface Conversation {
  id: number;
  customerId: number;
  createdAt: string;
}

// T3 (advisor-summary) — one AI executive summary per customer, generated
// on demand by the advisor. `content` is Spanish plain text with "## "
// section headings (rendered as text, no markdown dependency).
export interface CustomerSummary {
  customerId: number;
  content: string;
  model: string;
  generatedAt: string;
}

export interface Message {
  id: number;
  conversationId: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface Purchase {
  id: number;
  customerId: number;
  productReference: string;
  qty: number;
  purchasedAt: string;
}

export interface PurchaseInput {
  customerId: number;
  productReference: string;
  qty: number;
}

export interface Recommendation {
  id: number;
  conversationId: number;
  customerId: number;
  symptom: string;
  productReferences: string; // JSON array of valid catalog refs
  rationale: string;
  consentVersion: number;
  guardBlocked: boolean;
  createdAt: string;
}

export interface Guidance {
  id: number;
  title: string;
  content: string;
  productReferences: string; // JSON array of catalog refs
  enabled: number; // 0 | 1
  createdAt: string;
  updatedAt: string;
}

export interface Referrer {
  id: number;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  active: number; // 0 | 1
  createdAt: string;
}

export interface ReferrerWithStats extends Referrer {
  customerCount: number;
  customers: Array<{ id: number; name: string; email: string; phone: string; registeredAt: string }>;
}

export interface GuidanceInput {
  title: string;
  content: string;
  product_references: string[];
}

export type GuidancePatch = Partial<GuidanceInput> & { enabled?: number };

// ─── Assessment types ──────────────────────────────────────────────

export interface AssessmentSymptom {
  id: number;
  nameEs: string;
}

export interface AssessmentNutrient {
  id: string;
  name: string;
  type: string;
}

export interface AssessmentMapping {
  symptomId: number;
  nutrientId: string;
  weight: number;
  symptomName: string;
  nutrientName: string;
}

export interface AssessmentResult {
  id: string;
  patientName: string;
  patientSex: string;
  patientAge: number;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

// ─── Educational videos + segments (T9 admin CRM) ──────────────────

export type VideoStatus = "draft" | "analyzed" | "cut" | "published";

export interface Video {
  id: number;
  speaker: string;
  youtubeId: string;
  url: string;
  title: string;
  durationS: number | null;
  status: VideoStatus;
  licenseNote: string | null;
  /** admin-video-analyze: 'running' while a server-side job is in flight. */
  analysisState: string | null;
  /** admin-video-analyze: last failure message (null = healthy). */
  analysisError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideoInput {
  speaker: string;
  url: string;
  title: string;
  durationS?: number;
  status?: VideoStatus;
}

export type VideoPatch = Partial<Pick<VideoInput, "title" | "speaker" | "status" | "durationS">> & {
  licenseNote?: string | null;
};

export interface VideoSegment {
  id: number;
  videoId: number;
  condition: string | null; // normalized symptom text; null → needs assignment
  symptomId: number | null;
  startS: number;
  endS: number;
  title: string;
  summary: string;
  clipYoutubeId: string | null; // null → deep link into the original video
  enabled: number; // 0 | 1 — approved for chat injection
  createdAt: string;
  updatedAt: string;
}

export interface SegmentInput {
  videoId: number;
  startS: number;
  endS: number;
  title: string;
  summary?: string;
  condition?: string | null;
  symptomId?: number | null;
}

export type SegmentPatch = Partial<Omit<SegmentInput, "videoId">> & {
  enabled?: number;
  clipYoutubeId?: string | null; // null clears the clip (falls back to the deep link)
};

/** Read-only preview of the segment condition normalization (T7): what a save
 * would store for the current form state. `matched=false` means the free text
 * is not part of the assessment vocabulary and the segment would be saved as
 * «sin condición» (it cannot be approved until a symptom is assigned). */
export interface ConditionPreview {
  matched: boolean;
  symptomId: number | null;
  condition: string | null;
}

// ─── Tamizaje: imágenes Cloudinary + métricas corporales + citas ──
// (tamizaje-images T3 — wire shapes mirror backend T1/T2 contracts: the
// drizzle rows serialize camelCase, the POST bodies are snake_case.)

export type ImageKind = "tamizaje" | "evolucion" | "otro";

export interface CustomerImage {
  id: number;
  customerId: number;
  kind: ImageKind;
  cloudinaryPublicId: string;
  cloudinarySecureUrl: string; // the only URL the UI ever renders
  takenAt: string | null; // fecha del reporte (opcional)
  uploadedBy: "customer" | "admin";
  notes: string | null;
  createdAt: string;
}

export interface CustomerImageInput {
  /** base64 puro o data URI — el backend proxy acepta ambos (máx. 8 MB). */
  data: string;
  kind: ImageKind;
  taken_at?: string;
  notes?: string;
}

/** Los 17 campos numéricos aceptados por POST .../body-metrics (snake_case). */
export const BODY_METRIC_FIELDS = [
  "weight_kg",
  "bmi",
  "body_fat_pct",
  "fat_mass_kg",
  "subcutaneous_fat_pct",
  "visceral_fat",
  "muscle_pct",
  "muscle_mass_kg",
  "skeletal_muscle_pct",
  "skeletal_muscle_mass_kg",
  "bone_pct",
  "bone_mass_kg",
  "fat_free_mass_kg",
  "metabolic_age",
  "bmr_kcal",
  "water_pct",
  "protein_pct",
] as const;

export type BodyMetricField = (typeof BODY_METRIC_FIELDS)[number];

export interface BodyMetric {
  id: number;
  customerId: number;
  measuredAt: string; // clave por fecha (upsert: un registro por customer+fecha)
  weightKg: number | null;
  bmi: number | null;
  bodyFatPct: number | null;
  fatMassKg: number | null;
  subcutaneousFatPct: number | null;
  visceralFat: number | null;
  musclePct: number | null;
  muscleMassKg: number | null;
  skeletalMusclePct: number | null;
  skeletalMuscleMassKg: number | null;
  bonePct: number | null;
  boneMassKg: number | null;
  fatFreeMassKg: number | null;
  metabolicAge: number | null;
  bmrKcal: number | null;
  waterPct: number | null;
  proteinPct: number | null;
  source: "RENPHO" | "manual";
  notes: string | null;
  createdAt: string;
}

/** Registro parcial válido: measured_at obligatorio, el resto opcional. */
export type BodyMetricInput = {
  measured_at: string;
  source?: "RENPHO" | "manual";
  notes?: string;
} & Partial<Record<BodyMetricField, number>>;

export type AppointmentStatus =
  | "pendiente"
  | "contactada"
  | "agendada"
  | "cancelada";

export interface Appointment {
  id: number;
  /** NULL = solicitud pública del landing (Booking). */
  customerId: number | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  reason: string;
  status: AppointmentStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  /** Enrichment de GET /admin/appointments: contacto del cliente vinculado
   *  (filas creadas desde el chat vienen sin name/phone/email propios). */
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
}

export type AppointmentPatch = Partial<{
  status: AppointmentStatus;
  notes: string;
}>;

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
  /** Condition normalization preview (read-only): tells the form which symptom
   * the current text resolves to — or that it would be saved «sin condición» —
   * before saving. `symptomId` wins over `condition`, exactly like the save. */
  previewVideoSegmentCondition: (input: { condition?: string; symptomId?: number }) =>
    request<ConditionPreview>("/video-segments/condition-preview", {
      method: "POST",
      body: JSON.stringify(input),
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