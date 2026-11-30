import type { Hono } from "hono";
import { getCurrentConsent } from "../config/consent.js";
import type { AssistantServices } from "./assistantServices.js";

/**
 * Profile routes: the 5-step chat-intake upsert (T1), last-touch attribution
 * (access-code-always) and the profile boot-check read, plus their numeric
 * field helpers.
 */
export function registerAssistantProfileRoutes(app: Hono, services: AssistantServices): void {
  const { customers, profiles } = services;

  // T1 chat-intake — per-customer intake profile (the 5-step questionnaire).
  // Customer-scoped with the same checks as /history and /ask: 400 on an
  // invalid customer_id, 404 when the customer does not exist. The write is a
  // deterministic UPSERT (no LLM): exactly one row per customer.
  app.post("/profile", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    profiles.upsert(customerId, {
      sex: typeof body.sex === "string" ? body.sex : undefined,
      age: readAge(body.age),
      goal: typeof body.goal === "string" ? body.goal : undefined,
      diet: typeof body.diet === "string" ? body.diet : undefined,
      activity: typeof body.activity === "string" ? body.activity : undefined,
      sleep: typeof body.sleep === "string" ? body.sleep : undefined,
      stress: typeof body.stress === "string" ? body.stress : undefined,
      openNote: typeof body.open_note === "string" ? body.open_note : undefined,
      weight: readOptionalNumber(body.weight),
      height: readOptionalNumber(body.height),
      conditions: typeof body.conditions === "string" ? body.conditions : undefined,
      allergies: typeof body.allergies === "string" ? body.allergies : undefined,
    });
    return c.json({ ok: true });
  });

  // T1 access-code-always — last-touch attribution for a returning visitor.
  // The code is requested on EVERY visit, so this endpoint only swaps
  // `referrer_id`; it deliberately does NOT re-consent (consent must already
  // be current) and never touches identity/registration columns. Mirrors the
  // customer checks of /profile (400/404) and /ask (401 CONSENT_REQUIRED).
  app.post("/attribution", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }

    const customerId = Number(body.customer_id);
    const referrerId = Number(body.referrer_id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!Number.isInteger(referrerId) || referrerId <= 0) {
      return c.json({ error: "referrer_id inválido" }, 400);
    }

    const result = customers.attribution({ customerId, referrerId });
    switch (result.status) {
      case "ok":
        return c.json({ ok: true });
      case "not_found":
        return c.json({ error: "customer no encontrado" }, 404);
      case "consent_required":
        return c.json({ error: "CONSENT_REQUIRED", consent: getCurrentConsent() }, 401);
      case "invalid":
        // Unknown referrer_id (the id format was validated above).
        return c.json({ error: result.reason }, 400);
    }
  });

  app.get("/profile", (c) => {
    const customerId = Number(c.req.query("customer_id"));
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return c.json({ error: "customer_id inválido" }, 400);
    }
    if (!customers.getById(customerId)) {
      return c.json({ error: "customer no encontrado" }, 404);
    }

    const profile = profiles.getByCustomer(customerId);
    return c.json({
      profile: profile
        ? {
            customer_id: profile.customerId,
            sex: profile.sex,
            age: profile.age,
            goal: profile.goal,
            diet: profile.diet,
            activity: profile.activity,
            sleep: profile.sleep,
            stress: profile.stress,
            open_note: profile.openNote,
            weight: profile.weight,
            height: profile.height,
            conditions: profile.conditions,
            allergies: profile.allergies,
            updated_at: profile.updatedAt,
          }
        : null,
    });
  });
}

/**
 * Coerces the intake `age` field to a finite number. Missing or non-numeric
 * input is dropped (undefined) so the INTEGER column never stores garbage —
 * no hard validation beyond that (frontend sends chips values).
 */
function readAge(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * intake-health-data — optional numeric field (weight kg / height meters).
 * Same convention as readAge: absent/empty → undefined (keeps previous
 * value on upsert), non-finite → undefined (never persisted as garbage).
 */
function readOptionalNumber(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

