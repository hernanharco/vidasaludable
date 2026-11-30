// Type layer of the admin CRM client (T9 split): every interface, type alias
// and the BODY_METRIC_FIELDS const moved here verbatim from api.ts, which
// re-exports them so external imports keep resolving unchanged.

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
  /** Ids of the assessment symptoms assigned to this segment, in the stable
   *  order the human chose them (segment-multi-symptom T5). Flat list = the
   *  condition: ANY of them cites the segment in the chat (S2); `[]` → the
   *  segment has no condition. Supersedes the deprecated singular `symptomId`. */
  symptomIds: number[];
  /** Derived server-side: symptom names joined with " / "; null when the
   *  symptom set is empty (sin condición). Never written by the UI. */
  condition: string | null;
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
  /** Replaces the previous set server-side (backend T3): every id must exist
   *  in the assessment vocabulary (unknown → 400) and `[]` explicitly clears
   *  the condition. Always sent by the UI, empty set included. */
  symptomIds: number[];
}

export type SegmentPatch = Partial<Omit<SegmentInput, "videoId">> & {
  enabled?: number;
  clipYoutubeId?: string | null; // null clears the clip (falls back to the deep link)
};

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
