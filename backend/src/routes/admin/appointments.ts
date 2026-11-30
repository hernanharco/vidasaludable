import type { Hono } from "hono";
import type { Db } from "../../db/client.js";
import { eq, inArray } from "drizzle-orm";
import { appointmentRequests, customers } from "../../db/schema.js";
import type { NewAppointmentRequest } from "../../db/schema.js";

/** Allowed `appointment_requests.status` values (CRM state machine). */
const APPOINTMENT_STATUSES = ["pendiente", "contactada", "agendada", "cancelada"] as const;

export function registerAppointmentRoutes(app: Hono, db: Db): void {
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

}
