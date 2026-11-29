import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { assessmentSymptoms } from "./assessmentSchema.js";

/**
 * Portable Drizzle schema (SQLite dialect). The relational model maps 1:1 to
 * Postgres (drizzle-orm/pg-core) if the backend migrates off SQLite; column
 * names and keys are kept dialect-neutral so only the table builders change.
 *
 * Append-only: `recommendations` is an audit log. No UPDATE/DELETE is exposed
 * by the service or API layers (see recommendationService + admin routes).
 */

/** Versioned informed-consent metadata lives on the customer row. */
export const customers = sqliteTable(
  "customers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    referrerPhone: text("referrer_phone"),
    referrerId: integer("referrer_id").references(() => referrers.id),
    consentVersion: integer("consent_version").notNull(),
    consentTimestamp: text("consent_timestamp").notNull(),
    registeredAt: text("registered_at").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("customers_email_unique").on(t.email),
    uniqueIndex("customers_phone_unique").on(t.phone),
    index("customers_referrer_phone_idx").on(t.referrerPhone),
  ],
);

/**
 * Per-customer intake profile (T1 of chat-intake): the short 5-step chat
 * questionnaire (age/sex, goal, habits, sleep/stress, open note), 1:1 with
 * `customers` — `customerId` is the PRIMARY KEY, so a customer has at most
 * one row. Consumed later by the assistant prompt (`profileBlock`) and by the
 * widget boot check (GET /assistant/profile decides whether to show intake).
 * `sex` is 'M' | 'F' | '' (empty until answered); no other hard validation —
 * the frontend sends chips values.
 */
export const customerProfile = sqliteTable(
  "customer_profile",
  {
    customerId: integer("customer_id")
      .primaryKey()
      .references(() => customers.id),
    sex: text("sex"), // 'M' | 'F' | ''
    age: integer("age"),
    goal: text("goal"),
    diet: text("diet"),
    activity: text("activity"),
    sleep: text("sleep"),
    stress: text("stress"),
    openNote: text("open_note"), // free-text answer (step 5)
    // intake-health-data: optional body data (REAL kg / meters) and the
    // health block — conditions is a comma-joined multi-select ("Ninguna"
    // excluded when others are selected), allergies is free text revealed by
    // the "Alergias" chip (S4: "¿Alergia a qué?" required in that case).
    weight: real("weight"), // kg, 30–300 (frontend-validated)
    height: real("height"), // meters, 1.00–2.30 (frontend-validated)
    conditions: text("conditions"), // comma-joined chips list
    allergies: text("allergies"), // free text
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
);

export type CustomerProfile = typeof customerProfile.$inferSelect;
export type NewCustomerProfile = typeof customerProfile.$inferInsert;

/**
 * AI executive summary per customer (advisor-summary): generated ON DEMAND by
 * the advisor from the customer's full history (intake profile + all chat
 * messages + recommendations log + purchases), 1:1 with `customers` —
 * `customerId` is the PRIMARY KEY, and a regeneration REPLACES the previous
 * content. `model` records the Gemini model that produced the text;
 * `generatedAt` is what the admin UI shows as "generado el ...".
 */
export const customerSummaries = sqliteTable("customer_summaries", {
  customerId: integer("customer_id")
    .primaryKey()
    .references(() => customers.id),
  content: text("content").notNull(),
  model: text("model").notNull(),
  generatedAt: text("generated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export type CustomerSummary = typeof customerSummaries.$inferSelect;
export type NewCustomerSummary = typeof customerSummaries.$inferInsert;

/** Structured Nutrilite catalog — single source of truth for product data. */
export const products = sqliteTable(
  "products",
  {
    reference: text("reference").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    size: text("size").notNull(),
    price: real("price").notNull(),
    benefits: text("benefits").notNull(),
    dosage: text("dosage").notNull(),
    ingredients: text("ingredients").notNull(),
    disclaimer: text("disclaimer").notNull(),
  },
  (t) => [index("products_category_idx").on(t.category)],
);

/** Purchase history, injected server-side into the agent context. */
export const purchases = sqliteTable(
  "purchases",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    productReference: text("product_reference")
      .notNull()
      .references(() => products.reference),
    qty: integer("qty").notNull().default(1),
    purchasedAt: text("purchased_at").notNull(),
  },
  (t) => [index("purchases_customer_id_idx").on(t.customerId)],
);

export const conversations = sqliteTable(
  "conversations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    // multi-conversation T1 (S1): sidebar title, derived from the FIRST user
    // message while the conversation is still untitled. NULL = untitled.
    title: text("title"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    // Activity stamp refreshed on every /ask turn; drives the sidebar's
    // newest-first ordering. Services write ISO-8601; the DDL default covers
    // raw inserts (see migrate.ts for the pre-T1 ALTER + backfill).
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("conversations_customer_id_idx").on(t.customerId)],
);

/**
 * agent-persona-memory T2 (S1): long-term per-customer chat memory. One row
 * per customer (customer_id PRIMARY KEY, UPSERT-replaced on every summary):
 * the current summary, the conversation it was built from and the message
 * count cursor (`upToCount`) that drives the every-N-messages trigger. A new
 * conversation restarts the counter (sourceConversationId differs) and the
 * previous summary is part of the next summarizer input, so continuity is
 * preserved. Injected into the prompt via `memoryBlock`; failures are
 * best-effort (never block the chat reply).
 */
export const customerMemories = sqliteTable(
  "customer_memories",
  {
    customerId: integer("customer_id")
      .primaryKey()
      .references(() => customers.id),
    content: text("content").notNull(),
    sourceConversationId: integer("source_conversation_id").references(
      () => conversations.id,
    ),
    upToCount: integer("up_to_count").notNull().default(0),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
);

export type CustomerMemory = typeof customerMemories.$inferSelect;
export type NewCustomerMemory = typeof customerMemories.$inferInsert;

export const messages = sqliteTable(
  "messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => conversations.id),
    role: text("role").notNull(), // 'user' | 'assistant'
    content: text("content").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("messages_conversation_id_idx").on(t.conversationId)],
);

/**
 * Append-only recommendation audit log. Each entry records timestamp,
 * referenced products, the rationale that produced it, the consent version at
 * the time, and whether the deterministic guard blocked/rewrote the reply.
 */
export const recommendations = sqliteTable(
  "recommendations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => conversations.id),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    symptom: text("symptom").notNull(),
    productReferences: text("product_references").notNull(), // JSON array of valid refs
    rationale: text("rationale").notNull(),
    consentVersion: integer("consent_version").notNull(),
    guardBlocked: integer("guard_blocked", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("recommendations_customer_id_idx").on(t.customerId),
    index("recommendations_created_at_idx").on(t.createdAt),
  ],
);

/**
 * Doctor-authored knowledge/guidance, injected server-side into the agent
 * context (alongside catalog + purchase history) to enrich preventive
 * recommendations. Editable knowledge — unlike `recommendations` (append-only
 * audit log), UPDATE/DELETE are exposed by the service and admin routes.
 */
export const guidance = sqliteTable(
  "guidance",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    productReferences: text("product_references").notNull(), // JSON array of catalog refs
    enabled: integer("enabled").notNull().default(1), // 0 | 1
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("guidance_enabled_idx").on(t.enabled)],
);

export type Customer = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type Purchase = typeof purchases.$inferSelect;
export type NewPurchase = typeof purchases.$inferInsert;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Recommendation = typeof recommendations.$inferSelect;
export type NewRecommendation = typeof recommendations.$inferInsert;
export type Guidance = typeof guidance.$inferSelect;
export type NewGuidance = typeof guidance.$inferInsert;

/** Referrer codes for tracking who invited each customer. */
export const referrers = sqliteTable(
  "referrers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    active: integer("active").notNull().default(1),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("referrers_code_unique").on(t.code),
    index("referrers_active_idx").on(t.active),
  ],
);

export type Referrer = typeof referrers.$inferSelect;
export type NewReferrer = typeof referrers.$inferInsert;

/**
 * Educational videos analyzed by the pipeline (speaker, YouTube original URL).
 *
 * `status` is a small state machine over the pipeline lifecycle: a freshly
 * ingested row is `draft`; analysis promotes it to `analyzed`; the ffmpeg cut
 * step to `cut`; the owner's channel upload to `published`.
 */
export const videos = sqliteTable(
  "videos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    speaker: text("speaker").notNull(), // e.g. "Luis Collantes"
    youtubeId: text("youtube_id").notNull(), // ORIGINAL video id
    url: text("url").notNull(),
    title: text("title").notNull(),
    durationS: integer("duration_s"), // null while unknown
    status: text("status").notNull().default("draft"), // 'draft' | 'analyzed' | 'cut' | 'published'
    licenseNote: text("license_note"), // written owner permission, gate for clip re-upload
    // admin-video-analyze: analysis lifecycle OUTSIDE the status enum.
    // 'running' while a server-side analyze job is in flight (single-flight
    // flag + CRM polling); NULL when idle. analysis_error holds the last
    // failure message for the CRM row (NULL while healthy).
    analysisState: text("analysis_state"),
    analysisError: text("analysis_error"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("videos_youtube_id_unique").on(t.youtubeId)],
);

/**
 * Timestamped educational segments extracted from a video, one row per
 * condition excerpt. `enabled` gates injection into the chat assistant.
 *
 * Condition (segment-multi-symptom): a segment may be conditioned on N
 * assessment symptoms, stored in `videoSegmentSymptoms` — that join table is
 * the single source of truth and replaces `condition`/`symptomId` below.
 *
 * DEPRECATED — `condition` and `symptomId` are legacy single-symptom columns.
 * The DDL keeps them because dropping a column in SQLite means rebuilding the
 * table; no code path writes or reads them any more (the wire exposes the
 * derived `condition` string plus `symptomIds`).
 *
 * URL resolution (see assistant.ts): `clipYoutubeId` present → the owner's
 * channel clip; otherwise a deep link into the ORIGINAL video
 * (`watch?v=<youtube_id>&t=<start_s>`), which works with no clip uploaded.
 */
export const videoSegments = sqliteTable(
  "video_segments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    videoId: integer("video_id")
      .notNull()
      .references(() => videos.id),
    condition: text("condition"), // DEPRECATED — see videoSegmentSymptoms
    symptomId: integer("symptom_id").references(() => assessmentSymptoms.id), // DEPRECATED
    startS: integer("start_s").notNull(), // seconds into the original video
    endS: integer("end_s").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    clipYoutubeId: text("clip_youtube_id"), // owner-channel clip, null until uploaded
    // T5: products the educator MENTIONS inside the segment. Both columns
    // store JSON string arrays, same convention as guidance.product_references:
    // `mentionedProducts` keeps the RAW mentions (catalog-anchored later),
    // `productReferences` holds only VALID catalog refs. Nullable: pre-T5 rows
    // and segments without product mentions stay NULL.
    mentionedProducts: text("mentioned_products"), // JSON array of raw mentions
    productReferences: text("product_references"), // JSON array of valid catalog refs
    enabled: integer("enabled").notNull().default(0), // 0 | 1 — approved for chat injection
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("video_segments_enabled_idx").on(t.enabled),
    index("video_segments_condition_idx").on(t.condition),
  ],
);

export type Video = typeof videos.$inferSelect;
export type NewVideo = typeof videos.$inferInsert;
export type VideoSegment = typeof videoSegments.$inferSelect;
export type NewVideoSegment = typeof videoSegments.$inferInsert;

/**
 * segment-multi-symptom (S2) — the condition of a video segment: N assessment
 * symptoms, all equivalent triggers ("se cita cuando la persona reporta
 * cualquiera de ellos"). Single source of truth for `condition`.
 *
 * `source` says who assigned the pair: `manual` (admin UI) rows survive a
 * re-analysis, `pipeline` (analyzer) rows are only added to a segment that has
 * no manual symptom (S3). The primary key makes a repeated (segment, symptom)
 * pair impossible, so a nutrient's weight can never be double-counted by a
 * duplicate symptom assignment.
 */
export const videoSegmentSymptoms = sqliteTable(
  "video_segment_symptoms",
  {
    segmentId: integer("segment_id")
      .notNull()
      .references(() => videoSegments.id, { onDelete: "cascade" }),
    symptomId: integer("symptom_id")
      .notNull()
      .references(() => assessmentSymptoms.id),
    source: text("source").notNull(), // 'manual' | 'pipeline'
  },
  (t) => [
    primaryKey({ columns: [t.segmentId, t.symptomId] }),
    index("video_segment_symptoms_symptom_idx").on(t.symptomId),
  ],
);

export type VideoSegmentSymptom = typeof videoSegmentSymptoms.$inferSelect;
export type NewVideoSegmentSymptom = typeof videoSegmentSymptoms.$inferInsert;

/**
 * tamizaje-images T1 (S1) — optional, NEVER-blocking body-metrics record
 * (the Tanita/RENPHO report measured in person). One row per
 * (customer_id, measured_at): POST /admin/customers/:id/body-metrics and the
 * future /assistant twin UPSERT on that pair, so re-posting the same date
 * updates the record instead of duplicating it.
 *
 * Every REAL column is nullable by design — "registro parcial es válido": a
 * record can carry just a date and one metric. `source` distinguishes a
 * RENPHO report import from a manual entry. No binaries here: only numbers.
 */
export const bodyMetrics = sqliteTable(
  "body_metrics",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    measuredAt: text("measured_at").notNull(), // date of the record (opaque ISO key)
    weightKg: real("weight_kg"),
    bmi: real("bmi"),
    bodyFatPct: real("body_fat_pct"),
    fatMassKg: real("fat_mass_kg"),
    subcutaneousFatPct: real("subcutaneous_fat_pct"),
    visceralFat: real("visceral_fat"),
    musclePct: real("muscle_pct"),
    muscleMassKg: real("muscle_mass_kg"),
    skeletalMusclePct: real("skeletal_muscle_pct"),
    skeletalMuscleMassKg: real("skeletal_muscle_mass_kg"),
    bonePct: real("bone_pct"),
    boneMassKg: real("bone_mass_kg"),
    fatFreeMassKg: real("fat_free_mass_kg"),
    metabolicAge: real("metabolic_age"),
    bmrKcal: real("bmr_kcal"),
    waterPct: real("water_pct"),
    proteinPct: real("protein_pct"),
    source: text("source").notNull().default("manual"), // 'RENPHO' | 'manual'
    notes: text("notes"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("body_metrics_customer_id_idx").on(t.customerId),
    // The upsert-by-date key (matches migrate.ts DDL).
    uniqueIndex("body_metrics_customer_measured_unique").on(t.customerId, t.measuredAt),
  ],
);

export type BodyMetric = typeof bodyMetrics.$inferSelect;
export type NewBodyMetric = typeof bodyMetrics.$inferInsert;

/**
 * tamizaje-images T1 (S2) — per-customer image history in Cloudinary. Only
 * the Cloudinary references are stored (`public_id` / `secure_url`); the
 * binaries never touch SQLite (design constraint). `kind` is validated at
 * the route: 'tamizaje' | 'evolucion' | 'otro'; `uploaded_by` records who
 * pushed it: 'customer' | 'admin'.
 */
export const customerImages = sqliteTable(
  "customer_images",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    kind: text("kind").notNull(), // 'tamizaje' | 'evolucion' | 'otro' (route-validated)
    cloudinaryPublicId: text("cloudinary_public_id").notNull(),
    cloudinarySecureUrl: text("cloudinary_secure_url").notNull(),
    takenAt: text("taken_at"), // fecha del reporte — optional
    uploadedBy: text("uploaded_by").notNull(), // 'customer' | 'admin' (route-set)
    notes: text("notes"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("customer_images_customer_id_idx").on(t.customerId)],
);

export type CustomerImage = typeof customerImages.$inferSelect;
export type NewCustomerImage = typeof customerImages.$inferInsert;

/**
 * tamizaje-images T1 (S3 — decided scope: landing + CRM + chat) — appointment
 * requests for a screening session. `customer_id` is NULL for the public
 * landing Booking form (anonymous visitor with name/phone/reason); the chat
 * and CRM paths attach the requesting customer. `status` is the small CRM
 * state machine: pendiente (default) → contactada → agendada | cancelada.
 */
export const appointmentRequests = sqliteTable(
  "appointment_requests",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    customerId: integer("customer_id").references(() => customers.id), // NULL: landing form
    name: text("name"), // landing form contact
    phone: text("phone"),
    email: text("email"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pendiente"), // 'pendiente' | 'contactada' | 'agendada' | 'cancelada'
    notes: text("notes"), // admin follow-up notes
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("appointment_requests_customer_id_idx").on(t.customerId)],
);

export type AppointmentRequest = typeof appointmentRequests.$inferSelect;
export type NewAppointmentRequest = typeof appointmentRequests.$inferInsert;