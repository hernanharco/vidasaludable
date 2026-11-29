import { Hono } from "hono";
import type { Context } from "hono";
import type { Db } from "../db/client.js";
import { createCatalogService } from "../services/catalogService.js";
import type { CatalogService } from "../services/catalogService.js";
import { createGuidanceService } from "../services/guidanceService.js";
import { createVideoService, parseSegmentProductList } from "../services/videoService.js";
import type { SegmentCreateInput, SegmentPatchInput, SegmentSymptomSource } from "../services/videoService.js";
import { createAnalysisRunner } from "../services/analysisRunner.js";
import type { AnalysisAnalyzeFn } from "../services/analysisRunner.js";
import { AnalysisPreflightError, createAnalysisPreflight } from "../services/analysisPreflight.js";
import type { AnalysisPreflight } from "../services/analysisPreflight.js";
import { matchSymptom } from "../services/symptomMatcher.js";
import type { SymptomCandidate } from "../services/symptomMatcher.js";
import { parseVideoId, parsePanelTranscript } from "../tools/parsers.js";
import { createRecommendationService } from "../services/recommendationService.js";
import { createConversationService } from "../services/conversationService.js";
import { createCustomerService } from "../services/customerService.js";
import { createCloudinaryClient } from "../services/cloudinaryService.js";
import type { CloudinaryClient } from "../services/cloudinaryService.js";
// tamizaje-images T1→T2: shared ingest/upsert used by the admin AND the
// customer surfaces, so the two image/metrics endpoints cannot drift.
import { createImageService } from "../services/imageService.js";
import { createBodyMetricService } from "../services/bodyMetricService.js";
import {
  createSummaryService,
  CustomerNotFoundError,
  SummaryGenerationError,
} from "../services/summaryService.js";
import type { GeminiClient } from "../agent/gemini.js";
import { customers, conversations, messages, products, purchases, videos, videoSegments, recommendations as recommendationsTable, bodyMetrics, customerImages, appointmentRequests } from "../db/schema.js";
import { assessmentSymptoms } from "../db/assessmentSchema.js";
import type { NewGuidance, NewVideo, NewAppointmentRequest } from "../db/schema.js";
import { eq, count, inArray } from "drizzle-orm";

/** Allowed `appointment_requests.status` values (CRM state machine). */
const APPOINTMENT_STATUSES = ["pendiente", "contactada", "agendada", "cancelada"] as const;
// tamizaje-images: IMAGE_KINDS / MAX_IMAGE_BYTES / BODY_METRIC_FIELDS /
// BODY_METRIC_COLUMNS moved VERBATIM to services/imageService.ts and
// services/bodyMetricService.ts (shared with the customer T2 surface);
// the admin routes import and use them from there.

/** Allowed `videos.status` values — the pipeline lifecycle state machine. */
const VIDEO_STATUSES = ["draft", "analyzed", "cut", "published"] as const;

/** Cap for POST /admin/video-segments/bulk-delete. Far above any real segment
 * count (a long conference yields ~20) and below SQLite's bind-parameter
 * limit, so an oversized inArray can never surface as an unhandled 500. */
const BULK_DELETE_MAX_IDS = 500;
type VideoStatus = (typeof VIDEO_STATUSES)[number];

function isVideoStatus(value: string): value is VideoStatus {
  return (VIDEO_STATUSES as readonly string[]).includes(value);
}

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

  // --- Catalog (products): list, create, edit. No destructive delete. ---
  app.get("/catalog", (c) => c.json({ products: catalog.listAll() }));

  app.post("/catalog", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const required = [
      "reference",
      "name",
      "category",
      "size",
      "benefits",
      "dosage",
      "ingredients",
      "disclaimer",
    ];
    for (const field of required) {
      if (body[field] == null || String(body[field]).trim() === "") {
        return c.json({ error: `missing field: ${field}` }, 400);
      }
    }
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) {
      return c.json({ error: "price must be a non-negative number" }, 400);
    }
    const reference = String(body.reference).trim();
    if (catalog.lookup(reference).found) {
      return c.json({ error: "reference already exists" }, 409);
    }
    const product = catalog.create({
      reference,
      name: String(body.name),
      category: String(body.category),
      size: String(body.size),
      price,
      benefits: String(body.benefits),
      dosage: String(body.dosage),
      ingredients: String(body.ingredients),
      disclaimer: String(body.disclaimer),
    });
    return c.json({ product }, 201);
  });

  app.put("/catalog/:reference", async (c) => {
    const reference = c.req.param("reference");
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Record<string, string | number> = {};
    const stringFields = [
      "name",
      "category",
      "size",
      "benefits",
      "dosage",
      "ingredients",
      "disclaimer",
    ] as const;
    for (const field of stringFields) {
      if (body[field] != null) patch[field] = String(body[field]);
    }
    if (body.price != null) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) {
        return c.json({ error: "price must be a non-negative number" }, 400);
      }
      patch.price = price;
    }
    if (Object.keys(patch).length === 0) {
      return c.json({ error: "nothing to update" }, 400);
    }

    const product = catalog.update(reference, patch);
    if (!product) return c.json({ error: "reference not found" }, 404);
    return c.json({ product });
  });

  app.delete("/catalog/:reference", (c) => {
    const reference = c.req.param("reference");
    const [row] = db
      .select({ cnt: count() })
      .from(purchases)
      .where(eq(purchases.productReference, reference))
      .all();
    if (row && row.cnt > 0) {
      return c.json({ error: "reference in use", count: row.cnt }, 409);
    }
    const deleted = db.delete(products).where(eq(products.reference, reference)).returning().get();
    if (!deleted) return c.json({ error: "reference not found" }, 404);
    return c.body(null, 204);
  });

  // --- Customers: list + delete. ---
  app.get("/customers", (c) =>
    c.json({ customers: db.select().from(customers).all() }),
  );
  app.delete("/customers/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    // Routed through the service, which removes the dependent rows first:
    // `customer_profile`, `conversations`, `messages`, `recommendations` and
    // `purchases` reference `customers` with no ON DELETE CASCADE, so a bare
    // `db.delete(customers)` here threw FOREIGN KEY constraint failed for any
    // customer with history and the admin "Eliminar" button failed silently.
    const deleted = customersService.delete(id);
    if (!deleted) return c.json({ error: "customer not found" }, 404);
    return c.body(null, 204);
  });

  /**
   * Resolves the `:id` of a customer-scoped route: malformed id → 400
   * `{error:"invalid id"}`, unknown customer → 404 `{error:"customer not found"}`
   * (the existing admin conventions), otherwise the numeric id.
   */
  const resolveCustomerId = (c: Context): number | Response => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const customer = db.select().from(customers).where(eq(customers.id, id)).get();
    if (!customer) return c.json({ error: "customer not found" }, 404);
    return id;
  };

  // --- Tamizaje: image history (S2, Cloudinary refs only — no binaries) ---
  app.get("/customers/:id/images", (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;
    return c.json({
      images: db.select().from(customerImages).where(eq(customerImages.customerId, customerId)).all(),
    });
  });

  /**
   * Server-side upload proxy: the admin sends base64 in JSON (the gate is the
   * route itself), this endpoint signs and forwards it to Cloudinary and
   * stores ONLY `public_id`/`secure_url` with `uploaded_by='admin'`.
   *
   * 201 {image} on success · 400 invalid body/kind/data · 413 over the 8MB
   * decoded cap · 404 unknown customer · 500 cloudinary not configured
   * (boot-safe: the client fails at call time, not at startup) · 502 upload
   * failure (Cloudinary/network).
   */
  app.post("/customers/:id/images", async (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    // tamizaje-images T1→T2: kind/data/8MB validation, the Cloudinary upload
    // and its 500/502 mapping moved verbatim into imageService (shared with
    // POST /assistant/images). Contracts unchanged (tamizaje-admin tests).
    const result = await images.ingest({ customerId, uploadedBy: "admin", body });
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ image: result.image }, 201);
  });

  // --- Métricas corporales (S1: optional, never-blocking record) ---
  app.get("/customers/:id/body-metrics", (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;
    return c.json({
      bodyMetrics: db.select().from(bodyMetrics).where(eq(bodyMetrics.customerId, customerId)).all(),
    });
  });

  /**
   * Creates or UPSERTs the record for `measured_at` (one row per customer
   * + date, enforced by body_metrics_customer_measured_unique). Absent
   * fields KEEP their stored value on update — partial records are valid by
   * design, so a one-field correction cannot wipe a full RENPHO import.
   * 201 on create, 200 on upsert.
   *
   * tamizaje-images T1→T2: the wire validation + upsert moved verbatim into
   * bodyMetricService (shared with POST /assistant/body-metrics). Contracts
   * unchanged (tamizaje-admin tests).
   */
  app.post("/customers/:id/body-metrics", async (c) => {
    const customerId = resolveCustomerId(c);
    if (typeof customerId !== "number") return customerId;

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const result = bodyMetricsService.upsertFromWire(customerId, body);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ bodyMetric: result.bodyMetric }, result.status);
  });

  // --- Solicitud de cita (S3: landing + CRM + chat) — CRM list + updates. ---
  // Includes the public landing rows (customer_id NULL): this is the CRM
  // view of appointment_requests.
  app.get("/appointments", (c) => {
    const rows = db.select().from(appointmentRequests).all();
    // Enrich chat-created rows (they carry customerId but no name/phone/
    // email on the wire) with the linked customer's contact data, so the
    // CRM global list identifies WHO asked. Flat shape preserved — the
    // enrichment fields are additive.
    const ids = [
      ...new Set(rows.map((r) => r.customerId).filter((v): v is number => v != null)),
    ];
    const byId = new Map<number, { name: string | null; phone: string | null; email: string | null }>();
    if (ids.length > 0) {
      for (const cu of db
        .select({ id: customers.id, name: customers.name, phone: customers.phone, email: customers.email })
        .from(customers)
        .where(inArray(customers.id, ids))
        .all()) {
        byId.set(cu.id, { name: cu.name, phone: cu.phone, email: cu.email });
      }
    }
    return c.json({
      appointments: rows.map((r) => {
        const cu = r.customerId != null ? byId.get(r.customerId) : undefined;
        return {
          ...r,
          customerName: cu?.name ?? null,
          customerPhone: cu?.phone ?? null,
          customerEmail: cu?.email ?? null,
        };
      }),
    });
  });

  /**
   * PATCH /admin/appointments/:id — the CRM status machine
   * (pendiente → contactada → agendada | cancelada) plus admin follow-up
   * notes. Every change bumps `updated_at`.
   * 200 {appointment} · 400 invalid id/body/status/nothing-to-update ·
   * 404 appointment not found.
   */
  app.patch("/appointments/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const existing = db
      .select()
      .from(appointmentRequests)
      .where(eq(appointmentRequests.id, id))
      .get();
    if (!existing) return c.json({ error: "appointment not found" }, 404);

    const patch: Partial<NewAppointmentRequest> = {};
    if (body.status != null) {
      const status = String(body.status);
      if (!(APPOINTMENT_STATUSES as readonly string[]).includes(status)) {
        return c.json({ error: "status must be pendiente, contactada, agendada o cancelada" }, 400);
      }
      patch.status = status;
    }
    if (body.notes != null) patch.notes = String(body.notes);
    if (Object.keys(patch).length === 0) return c.json({ error: "nothing to update" }, 400);

    const updated = db
      .update(appointmentRequests)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(appointmentRequests.id, id))
      .returning()
      .get();
    return c.json({ appointment: updated });
  });

  // --- Advisor executive summary (advisor-summary T2): GET reads the stored
  // row (possibly null — no auto-generation, the advisor spends Gemini quota
  // on demand, S3); POST generates or regenerates it from the customer's full
  // history and REPLACES the previous summary (1:1 table). No auth of its own:
  // the central /admin JWT guard in index.ts covers these routes (S2). ---
  app.get("/customers/:id/summary", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    return c.json({ summary: summaries.getSummary(id) });
  });

  app.post("/customers/:id/summary", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    try {
      return c.json({ summary: await summaries.generateSummary(id) });
    } catch (err) {
      if (err instanceof CustomerNotFoundError) {
        return c.json({ error: "customer not found" }, 404);
      }
      if (err instanceof SummaryGenerationError) {
        // Same error shape as the assistant route's Gemini failure.
        return c.json(
          { error: "GEMINI_UNAVAILABLE", message: "Motor de recomendación no disponible" },
          502,
        );
      }
      throw err;
    }
  });

  // --- Conversations: list + view messages + delete. ---
  app.get("/conversations", (c) =>
    c.json({ conversations: db.select().from(conversations).all() }),
  );
  app.delete("/conversations/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const existing = db.select().from(conversations).where(eq(conversations.id, id)).get();
    if (!existing) return c.json({ error: "conversation not found" }, 404);
    // `messages` AND `recommendations` reference `conversations.id`, neither
    // with ON DELETE CASCADE. Deleting only messages and then the conversation
    // threw FOREIGN KEY constraint failed as soon as the conversation had
    // produced a recommendation, surfacing as a bare HTTP 500 on the admin
    // Conversaciones page. Remove every dependent first, atomically.
    db.transaction((tx) => {
      tx.delete(recommendationsTable).where(eq(recommendationsTable.conversationId, id)).run();
      tx.delete(messages).where(eq(messages.conversationId, id)).run();
      tx.delete(conversations).where(eq(conversations.id, id)).run();
    });
    return c.body(null, 204);
  });
  app.get("/conversations/:id/messages", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    return c.json({ messages: conversationsService.loadMessages(id) });
  });

  // --- Purchases: list + create a demo purchase. ---
  app.get("/purchases", (c) =>
    c.json({ purchases: db.select().from(purchases).all() }),
  );
  app.post("/purchases", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const customerId = Number(body.customerId);
    const productReference = String(body.productReference ?? "").trim();
    const qty = Number(body.qty ?? 1);
    if (!Number.isInteger(customerId)) return c.json({ error: "invalid customerId" }, 400);
    if (!productReference) return c.json({ error: "missing productReference" }, 400);
    if (!Number.isInteger(qty) || qty < 1) return c.json({ error: "qty must be a positive integer" }, 400);

    const customer = db.select().from(customers).where(eq(customers.id, customerId)).get();
    if (!customer) return c.json({ error: "customer not found" }, 404);
    if (!catalog.lookup(productReference).found) {
      return c.json({ error: "product not found" }, 404);
    }
    const purchasedAt = body.purchasedAt
      ? String(body.purchasedAt)
      : new Date().toISOString();
    const purchase = db
      .insert(purchases)
      .values({ customerId, productReference, qty, purchasedAt })
      .returning()
      .get();
    return c.json({ purchase }, 201);
  });

  // --- Recommendations: GET-only (append-only audit log). No POST/PUT/DELETE. ---
  app.get("/recommendations", (c) =>
    c.json({ recommendations: recommendations.listAll() }),
  );

  // --- Guidance: doctor-authored knowledge. Editable CRUD (unlike the audit
  // log, guidance is meant to be curated over time). ---
  app.get("/guidance", (c) => c.json({ guidance: guidanceService.list() }));

  app.post("/guidance", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const title = String(body.title ?? "").trim();
    const content = String(body.content ?? "").trim();
    if (!title) return c.json({ error: "missing field: title" }, 400);
    if (!content) return c.json({ error: "missing field: content" }, 400);
    const refs = parseProductRefs(body.product_references);
    if (refs === null) {
      return c.json(
        { error: "product_references must be an array of catalog references" },
        400,
      );
    }
    const row = guidanceService.create({
      title,
      content,
      productReferences: JSON.stringify(refs),
    });
    return c.json({ guidance: row }, 201);
  });

  app.put("/guidance/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Partial<NewGuidance> = {};
    if (body.title != null) {
      const title = String(body.title).trim();
      if (!title) return c.json({ error: "title cannot be empty" }, 400);
      patch.title = title;
    }
    if (body.content != null) {
      const content = String(body.content).trim();
      if (!content) return c.json({ error: "content cannot be empty" }, 400);
      patch.content = content;
    }
    if (body.product_references != null) {
      const refs = parseProductRefs(body.product_references);
      if (refs === null) {
        return c.json(
          { error: "product_references must be an array of catalog references" },
          400,
        );
      }
      patch.productReferences = JSON.stringify(refs);
    }
    if (body.enabled != null) {
      const enabled = Number(body.enabled);
      if (enabled !== 0 && enabled !== 1) {
        return c.json({ error: "enabled must be 0 or 1" }, 400);
      }
      patch.enabled = enabled;
    }
    if (Object.keys(patch).length === 0) {
      return c.json({ error: "nothing to update" }, 400);
    }

    const row = guidanceService.update(id, patch);
    if (!row) return c.json({ error: "guidance not found" }, 404);
    return c.json({ guidance: row });
  });

  app.delete("/guidance/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const removed = guidanceService.remove(id);
    if (!removed) return c.json({ error: "guidance not found" }, 404);
    return c.body(null, 204);
  });

  // --- Videos (educational video library): list, create, edit. Delete is
  // FK-guarded — see DELETE /videos/:id below. ---
  app.get("/videos", (c) => c.json({ videos: videoService.listVideos() }));

  app.post("/videos", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const speaker = String(body.speaker ?? "").trim();
    const title = String(body.title ?? "").trim();
    const url = String(body.url ?? "").trim();
    if (!speaker) return c.json({ error: "missing field: speaker" }, 400);
    if (!title) return c.json({ error: "missing field: title" }, 400);
    if (!url) return c.json({ error: "missing field: url" }, 400);
    // `url` is the admin input; the youtubeId is DERIVED via parseVideoId.
    const youtubeId = parseVideoId(url);
    if (!youtubeId) {
      return c.json(
        {
          error:
            "url de YouTube no reconocida: usá youtube.com/watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID, /live/ID o el ID solo",
        },
        400,
      );
    }
    if (videoService.getVideoByYoutubeId(youtubeId)) {
      return c.json({ error: "youtubeId already exists" }, 409);
    }
    const input: NewVideo = { speaker, title, url, youtubeId };
    if (body.durationS != null) {
      const durationS = Number(body.durationS);
      if (!Number.isInteger(durationS) || durationS < 0) {
        return c.json({ error: "durationS must be a non-negative integer" }, 400);
      }
      input.durationS = durationS;
    }
    if (body.status != null) {
      const status = String(body.status);
      if (!isVideoStatus(status)) {
        return c.json({ error: "status must be draft, analyzed, cut or published" }, 400);
      }
      input.status = status;
    }
    // Carrera TOCTOU: el pre-check de arriba es el camino rápido y amable,
    // pero entre el check y el insert puede insertarse otro video con el mismo
    // youtubeId (p. ej. dos requests concurrentes). SQLite lo resuelve con la
    // UNIQUE (solo una fila sobrevive); aquí solo se mapea el error del driver
    // al mismo 409 del pre-check en vez de dejar un 500. Cualquier otro error
    // se propaga igual que antes.
    try {
      return c.json({ video: videoService.createVideo(input) }, 201);
    } catch (err) {
      const e = err as { message?: string; code?: string };
      const uniqueViolation =
        (typeof e?.message === "string" && e.message.includes("UNIQUE constraint failed")) ||
        (typeof e?.code === "string" && e.code.startsWith("SQLITE_CONSTRAINT"));
      if (uniqueViolation) {
        return c.json({ error: "youtubeId already exists" }, 409);
      }
      throw err;
    }
  });

  app.patch("/videos/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const patch: Partial<NewVideo> = {};
    if (body.title != null) {
      const title = String(body.title).trim();
      if (!title) return c.json({ error: "title cannot be empty" }, 400);
      patch.title = title;
    }
    if (body.speaker != null) {
      const speaker = String(body.speaker).trim();
      if (!speaker) return c.json({ error: "speaker cannot be empty" }, 400);
      patch.speaker = speaker;
    }
    if (body.status != null) {
      const status = String(body.status);
      if (!isVideoStatus(status)) {
        return c.json({ error: "status must be draft, analyzed, cut or published" }, 400);
      }
      patch.status = status;
    }
    if (body.licenseNote != null) patch.licenseNote = String(body.licenseNote);
    if (body.durationS != null) {
      const durationS = Number(body.durationS);
      if (!Number.isInteger(durationS) || durationS < 0) {
        return c.json({ error: "durationS must be a non-negative integer" }, 400);
      }
      patch.durationS = durationS;
    }
    if (Object.keys(patch).length === 0) return c.json({ error: "nothing to update" }, 400);

    const video = videoService.updateVideo(id, patch);
    if (!video) return c.json({ error: "video not found" }, 404);
    return c.json({ video });
  });

  /**
   * admin-video-analyze S1/S2 — fire-and-forget server-side pipeline.
   * 202: claimed and fired in the background (the CRM polls GET /videos for
   * analysis_state); 409: another analysis is in flight (single-flight);
   * 503 `code` — configuration refused before the slot is claimed:
   * `youtube_cookies_unavailable` (server-side acquisition only),
   * `gemini_not_configured` (both modes), `ytdlp_unavailable` (server-side
   * acquisition only). Prod incident 2026-11-22: these used to answer 202 and
   * store an identical analysis_error on every retry;
   * 404/400: absent video / bad id / bad transcript. Status/segments update
   * happens inside analyzeVideo only on success — failures land in
   * analysis_error (S3).
   *
   * Optional body — TWO mutually exclusive input forms:
   * - `{ transcript: <json3> }`: the operator acquired the artifact
   *   elsewhere (the server IP is bot-checked, prod incident 2026-11-22), so
   *   the pipeline never invokes yt-dlp.
   * - `{ transcriptText: <string> }`: the human-readable text copied from
   *   YouTube's "Transcripción" panel; converted to json3 via
   *   `parsePanelTranscript` and injected exactly like the artifact above
   *   (same escape hatch: no yt-dlp). Supplying both fields, a non-string
   *   `transcriptText`, or text that yields no cues answers 400 with a
   *   Spanish message BEFORE the single-flight claim.
   * Absent body → the original server-side acquisition, unchanged.
   */
  app.post("/videos/:id/analyze", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);

    const body = (await c.req.json().catch(() => null)) as {
      transcript?: unknown;
      transcriptText?: unknown;
    } | null;
    let transcript: unknown;
    if (body != null && body.transcript !== undefined && body.transcriptText !== undefined) {
      return c.json(
        {
          error:
            "invalid body: envía 'transcript' (json3) o 'transcriptText' (texto del panel), no ambos",
        },
        400,
      );
    }
    if (body != null && body.transcript !== undefined) {
      const candidate = body.transcript;
      const events = (candidate as { events?: unknown } | null)?.events;
      // Reject BEFORE the claim: a bad artifact must not take the
      // single-flight slot nor mark the row running.
      if (typeof candidate !== "object" || candidate === null || !Array.isArray(events)) {
        return c.json({ error: "invalid transcript: se espera un objeto json3 con 'events'" }, 400);
      }
      transcript = candidate;
    } else if (body != null && body.transcriptText !== undefined) {
      if (typeof body.transcriptText !== "string") {
        return c.json(
          { error: "invalid transcriptText: se espera un string con el texto del panel" },
          400,
        );
      }
      // A parse failure (zero cues) is a 400 carrying the thrown message —
      // also BEFORE the claim, same rule as the json3 branch above.
      try {
        transcript = parsePanelTranscript(body.transcriptText);
      } catch (err) {
        const message = err instanceof Error ? err.message : "transcriptText inválido";
        return c.json({ error: message }, 400);
      }
    }

    const video = videoService.getVideo(id);
    if (!video) return c.json({ error: "video not found" }, 404);
    // Environment preflight BEFORE the single-flight slot: a broken cookie
    // master, a missing GEMINI_API_KEY or a missing yt-dlp binary are
    // configuration errors, not runtime failures. Without this, prod (incident
    // 2026-11-22) replied 202 and stored an identical analysis_error on every
    // retry. 503 rather than 409: 409 already means "analysis already running"
    // in this route's contract. Each cause carries its own `code`.
    try {
      await analysisPreflight({ acquire: transcript === undefined });
    } catch (err) {
      if (err instanceof AnalysisPreflightError) {
        return c.json({ error: err.message, code: err.code }, 503);
      }
      throw err;
    }
    if (!analysisRunner.claim(id)) {
      return c.json({ error: "analysis already running" }, 409);
    }
    analysisRunner.start(video, transcript);
    // Fresh row: analysis_state now 'running' — the 202 body drives polling.
    return c.json({ video: videoService.getVideo(id) }, 202);
  });

  /**
   * DELETE /admin/videos/:id — FK decision (T7, documented rule): **409 when
   * the video still has segments** (`{ error: "video has segments", count }`),
   * mirroring catalog's "reference in use" 409. The route NEVER cascades:
   * enabled segments are live chat knowledge (injected into the assistant and
   * rendered by the widget), so removal is explicit — the admin deletes (or
   * first disables) the segments, then the video. With no segments left →
   * 204 like every other admin delete; absent id → 404.
   */
  app.delete("/videos/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const [row] = db
      .select({ cnt: count() })
      .from(videoSegments)
      .where(eq(videoSegments.videoId, id))
      .all();
    if (row && row.cnt > 0) {
      return c.json({ error: "video has segments", count: row.cnt }, 409);
    }
    let removed: boolean;
    try {
      removed = videoService.removeVideo(id);
    } catch (err) {
      // Carrera FK: un segmento insertado entre el conteo y el delete haría
      // fallar el DELETE (foreign_keys está ON) con un 500. Se devuelve el
      // mismo 409 del pre-check, re-contando para `count` (consulta puntual
      // sobre el índice por video_id). Cualquier otro error se propaga.
      const e = err as { message?: string };
      if (typeof e?.message === "string" && e.message.includes("FOREIGN KEY constraint failed")) {
        const [again] = db
          .select({ cnt: count() })
          .from(videoSegments)
          .where(eq(videoSegments.videoId, id))
          .all();
        return c.json({ error: "video has segments", count: again?.cnt ?? 0 }, 409);
      }
      throw err;
    }
    if (!removed) return c.json({ error: "video not found" }, 404);
    return c.body(null, 204);
  });

  // --- Video segments: timestamped excerpts per condition. All rows (enabled
  // and not) are listed; approval is PATCH enabled=1. Product fields (T5) are
  // delivered as PARSED arrays — see toSegmentWire. ---
  app.get("/video-segments", (c) => {
    const videoIdRaw = c.req.query("video_id");
    if (videoIdRaw != null && videoIdRaw !== "") {
      const videoId = Number(videoIdRaw);
      if (!Number.isInteger(videoId)) return c.json({ error: "invalid video_id" }, 400);
      return c.json({
        segments: videoService.listSegments(videoId).map(toSegmentWire),
      });
    }
    return c.json({ segments: videoService.listSegments().map(toSegmentWire) });
  });

  app.post("/video-segments", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const videoId = Number(body.videoId);
    if (!Number.isInteger(videoId)) return c.json({ error: "videoId must be an integer" }, 400);
    const video = db.select().from(videos).where(eq(videos.id, videoId)).get();
    if (!video) return c.json({ error: "video not found" }, 404);

    const startS = Number(body.startS);
    const endS = Number(body.endS);
    if (!Number.isInteger(startS) || !Number.isInteger(endS)) {
      return c.json({ error: "startS and endS must be integers" }, 400);
    }
    if (startS < 0 || endS <= startS) {
      return c.json({ error: "bounds must satisfy 0 <= startS < endS" }, 400);
    }
    const title = String(body.title ?? "").trim();
    if (!title) return c.json({ error: "missing field: title" }, 400);

    // Condition normalization (segment-multi-symptom T3): `symptomIds` is the
    // multi-symptom wire (the sent set REPLACES the previous one with
    // source='manual'); the legacy `symptomId`/free-text `condition` path
    // resolves at most one symptom with source='pipeline'. Neither path ever
    // writes the deprecated columns.
    const resolved = resolveSegmentSymptoms(db, body);
    if (resolved.action === "error") return c.json({ error: resolved.error }, 400);

    // T5: product mentions + catalog refs (arrays or JSON strings; refs
    // validated against the catalog, invalid ones dropped — never invented).
    const productFields = resolveSegmentProductPatch(catalog, body);
    if (productFields.action === "error") {
      return c.json({ error: productFields.error }, 400);
    }

    const input: SegmentCreateInput = {
      videoId,
      startS,
      endS,
      title,
      summary: body.summary != null ? String(body.summary) : "",
      ...(resolved.action === "set"
        ? { symptomIds: resolved.symptomIds, symptomSource: resolved.source }
        : {}),
      ...(productFields.action === "set" ? productFields.patch : {}),
    };
    return c.json({ segment: toSegmentWire(videoService.createSegment(input)) }, 201);
  });

  app.patch("/video-segments/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);

    const existing = db.select().from(videoSegments).where(eq(videoSegments.id, id)).get();
    if (!existing) return c.json({ error: "segment not found" }, 404);

    const patch: SegmentPatchInput = {};
    // Bounds are validated on the EFFECTIVE values (existing merged with the
    // patch) so a lone startS cannot cross the stored endS.
    const startS = body.startS != null ? Number(body.startS) : existing.startS;
    const endS = body.endS != null ? Number(body.endS) : existing.endS;
    if (!Number.isInteger(startS) || !Number.isInteger(endS) || startS < 0 || endS <= startS) {
      return c.json({ error: "bounds must satisfy 0 <= startS < endS" }, 400);
    }
    if (body.startS != null) patch.startS = startS;
    if (body.endS != null) patch.endS = endS;

    if (body.title != null) {
      const title = String(body.title).trim();
      if (!title) return c.json({ error: "title cannot be empty" }, 400);
      patch.title = title;
    }
    if (body.summary != null) patch.summary = String(body.summary);

    const resolved = resolveSegmentSymptoms(db, body);
    if (resolved.action === "error") return c.json({ error: resolved.error }, 400);
    if (resolved.action === "set") {
      patch.symptomIds = resolved.symptomIds;
      patch.symptomSource = resolved.source;
    }

    if (body.enabled != null) {
      const enabled = Number(body.enabled);
      if (enabled !== 0 && enabled !== 1) {
        return c.json({ error: "enabled must be 0 or 1" }, 400);
      }
      patch.enabled = enabled;
    }
    // clipYoutubeId: any value (including explicit null) is honored — a null
    // clears the clip link (e.g. permission revoked, back to the deep link).
    if (body.clipYoutubeId !== undefined) {
      patch.clipYoutubeId = body.clipYoutubeId == null ? null : String(body.clipYoutubeId);
    }

    // T5: product mentions + catalog refs (arrays or JSON strings; refs
    // validated against the catalog — unknown ones are dropped).
    const productFields = resolveSegmentProductPatch(catalog, body);
    if (productFields.action === "error") {
      return c.json({ error: productFields.error }, 400);
    }
    if (productFields.action === "set") Object.assign(patch, productFields.patch);

    if (Object.keys(patch).length === 0) return c.json({ error: "nothing to update" }, 400);
    const segment = videoService.updateSegment(id, patch);
    if (!segment) return c.json({ error: "segment not found" }, 404);
    return c.json({ segment: toSegmentWire(segment) });
  });

  app.delete("/video-segments/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "invalid id" }, 400);
    const removed = videoService.removeSegment(id);
    if (!removed) return c.json({ error: "segment not found" }, 404);
    return c.body(null, 204);
  });

  /** CRM bulk delete (UX: checkbox selection → one request). Deletes only the
   * ids that still exist — stale ids from a stale UI count 0, never 404 — and
   * reports the actual row count. Empty/absent/non-integer payload → 400.
   * Ids must be positive and the array is capped: SQLite's bind-parameter
   * limit (~32k) would otherwise turn a huge inArray into an unhandled 500. */
  app.post("/video-segments/bulk-delete", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid body" }, 400);
    const ids = body.ids;
    const valid =
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= BULK_DELETE_MAX_IDS &&
      ids.every((v) => Number.isInteger(v) && v > 0);
    if (!valid) {
      return c.json(
        { error: `ids must be a non-empty array of positive integers (max ${BULK_DELETE_MAX_IDS})` },
        400,
      );
    }
    const deleted = videoService.removeSegments(ids as number[]);
    return c.json({ deleted });
  });

  return app;
}

/**
 * Condition resolution for segment create/patch (segment-multi-symptom T3):
 * - `symptomIds` present → validated `number[]` (shape/non-integer → error,
 *   strict `Number.isInteger`: no coercion of "29"/3.5), DEDUPLICATED (first
 *   occurrence wins), every id must exist in `assessment_symptoms` (unknown →
 *   error "symptom not found"). The sent set REPLACES the previous one with
 *   source='manual'; `symptomIds: []` clears the condition. Wins over the
 *   legacy fields when both are sent.
 * - else legacy `symptomId`/free-text `condition` → resolveConditionPatch
 *   (at most one symptom, source='pipeline' — kept for the analyzer and
 *   older clients; it never writes the deprecated columns).
 * - neither present → `none` (caller leaves the symptom set untouched).
 *
 * Pure decision logic over the already-parsed body; DB lookups happen here
 * because the assessment vocabulary is the normalization source of truth.
 */
type SegmentSymptomResolution =
  | { action: "none" }
  | { action: "set"; symptomIds: number[]; source: SegmentSymptomSource }
  | { action: "error"; error: string };

function resolveSegmentSymptoms(
  db: Db,
  body: Record<string, unknown>,
): SegmentSymptomResolution {
  if (body.symptomIds !== undefined) {
    if (!Array.isArray(body.symptomIds)) {
      return { action: "error", error: "symptomIds must be an array of integers" };
    }
    const ids: number[] = [];
    for (const raw of body.symptomIds) {
      if (!Number.isInteger(raw)) {
        return { action: "error", error: "symptomIds must be an array of integers" };
      }
      ids.push(raw as number);
    }
    const unique = [...new Set(ids)]; // duplicates deduped, order kept
    const found =
      unique.length === 0
        ? []
        : db
            .select({ id: assessmentSymptoms.id })
            .from(assessmentSymptoms)
            .where(inArray(assessmentSymptoms.id, unique))
            .all();
    if (found.length !== unique.length) {
      return { action: "error", error: "symptom not found" };
    }
    return { action: "set", symptomIds: unique, source: "manual" };
  }

  const legacy = resolveConditionPatch(db, body);
  if (legacy.action === "error") return legacy;
  if (legacy.action === "none") return { action: "none" };
  // Legacy path: at most one symptom, stored as source='pipeline' — exactly
  // the source replaceSegments knows how to skip on a manual-bearing segment.
  return {
    action: "set",
    symptomIds: legacy.symptomId != null ? [legacy.symptomId] : [],
    source: "pipeline",
  };
}

/**
 * LEGACY condition normalization for segment create/patch (T7 contract, ODD
 * Decisions) — reached only through resolveSegmentSymptoms when the body has
 * no `symptomIds`:
 * - `symptomId` present → at most one symptom resolved from its id (unknown
 *   id → error, route 400).
 * - else `condition` present → `matchSymptom` resolves the free text against
 *   the assessment vocabulary: a match resolves to that symptom; an unmatched
 *   input resolves to nothing (clears the condition).
 * - neither present → `none` (caller leaves the fields untouched).
 *
 * The resolved id is written as a `video_segment_symptoms` pair with
 * source='pipeline' — never as the deprecated `symptom_id`/`condition`
 * columns.
 */
type ConditionResolution =
  | { action: "none" }
  | { action: "set"; symptomId: number | null; condition: string | null }
  | { action: "error"; error: string };

function resolveConditionPatch(
  db: Db,
  body: Record<string, unknown>,
): ConditionResolution {
  if (body.symptomId != null) {
    const symptomId = Number(body.symptomId);
    if (!Number.isInteger(symptomId)) return { action: "error", error: "symptomId must be an integer" };
    const symptom = db
      .select()
      .from(assessmentSymptoms)
      .where(eq(assessmentSymptoms.id, symptomId))
      .get();
    if (!symptom) return { action: "error", error: "symptom not found" };
    return { action: "set", symptomId: symptom.id, condition: symptom.nameEs };
  }
  if (body.condition != null) {
    const candidates: SymptomCandidate[] = db
      .select()
      .from(assessmentSymptoms)
      .all()
      .map((s) => ({ id: s.id, name_es: s.nameEs }));
    const hit = matchSymptom(String(body.condition), candidates);
    if (hit) return { action: "set", symptomId: hit.id, condition: hit.name_es };
    return { action: "set", symptomId: null, condition: null };
  }
  return { action: "none" };
}

/**
 * Validates a `product_references` payload: must be an array of non-empty
 * strings. Returns null when invalid (route replies 400). The array is the
 * wire format; the service persists it as a JSON string.
 */
function parseProductRefs(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const refs: string[] = [];
  for (const item of value) {
    const ref = String(item ?? "").trim();
    if (!ref) return null;
    refs.push(ref);
  }
  return refs;
}

/**
 * T5 — product payload parser for segment routes: accepts an array of strings
 * or a JSON string encoding one (guidance-style wire format). Returns null on
 * invalid SHAPE (route replies 400); blank entries are dropped.
 */
function parseStringArrayPayload(value: unknown): string[] | null {
  let arr: unknown = value;
  if (typeof value === "string") {
    try {
      arr = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr)) return null;
  return arr
    .map((item) => String(item ?? "").trim())
    .filter((s) => s !== "");
}

/**
 * T5 — product fields for segment create/patch. Invalid SHAPE → error (route
 * replies 400). `product_references` are validated against the CATALOG:
 * entries that are not real refs are DROPPED (never invented links — the
 * same defensive rule as the analyzer's ref validation). `mentioned_products`
 * stay raw: the mention is the educator's words until an admin links a ref.
 */
function resolveSegmentProductPatch(
  catalog: CatalogService,
  body: Record<string, unknown>,
):
  | { action: "none" }
  | {
      action: "set";
      patch: { mentionedProducts?: string[]; productReferences?: string[] };
    }
  | { action: "error"; error: string } {
  const patch: { mentionedProducts?: string[]; productReferences?: string[] } = {};
  if (body.mentioned_products != null) {
    const arr = parseStringArrayPayload(body.mentioned_products);
    if (arr === null) {
      return { action: "error", error: "mentioned_products must be an array of strings" };
    }
    patch.mentionedProducts = arr;
  }
  if (body.product_references != null) {
    const arr = parseStringArrayPayload(body.product_references);
    if (arr === null) {
      return { action: "error", error: "product_references must be an array of strings" };
    }
    patch.productReferences = arr.filter((ref) => catalog.lookup(ref).found);
  }
  return Object.keys(patch).length > 0 ? { action: "set", patch } : { action: "none" };
}

/**
 * Wire shape for segment responses (GET/POST/PATCH): the JSON product columns
 * are delivered as PARSED arrays (T5) so consumers never touch the storage
 * format; `symptomIds` is the ordered join-table state and `condition` is
 * DERIVED from it (symptom names joined with " / ", null when empty). The
 * singular `symptomId` leaves the wire (segment-multi-symptom T3) — it is
 * dropped here even if a caller hands over a raw legacy row.
 */
function toSegmentWire<
  T extends {
    symptomIds?: number[];
    symptomId?: number | null;
    mentionedProducts?: string | null;
    productReferences?: string | null;
  },
>(
  row: T,
): Omit<T, "mentionedProducts" | "productReferences" | "symptomId"> & {
  mentionedProducts: string[];
  productReferences: string[];
  symptomIds: number[];
} {
  const {
    mentionedProducts,
    productReferences,
    symptomId: _legacySymptomId,
    ...rest
  } = row;
  return {
    ...rest,
    symptomIds: [...(row.symptomIds ?? [])],
    mentionedProducts: parseSegmentProductList(mentionedProducts),
    productReferences: parseSegmentProductList(productReferences),
  };
}