/**
 * Access-code-once: keys shared with the chat gate (ChatSession STORAGE).
 * Once a referrer has been validated in this browser, neither widget asks
 * again; the assessment still attaches `referrer_id` to its saves from here.
 */
const REFERRER_STORAGE = { id: "vr_referrer_id", name: "vr_referrer_name" };

/**
 * localStorage may be unavailable (opaque test origins, privacy modes) —
 * never crash the wizard over it: an unreadable store just means "ask the
 * code again" (read) or "the gate stays one-time-less" (write).
 */
function readStoredReferrer(): { id: number; name: string | null } | null {
  try {
    const raw = window.localStorage?.getItem(REFERRER_STORAGE.id);
    if (raw == null) return null;
    const id = Number(raw);
    if (!Number.isFinite(id)) return null;
    return { id, name: window.localStorage?.getItem(REFERRER_STORAGE.name) ?? null };
  } catch {
    return null;
  }
}

function persistReferrer(id: number, name: string): void {
  try {
    window.localStorage?.setItem(REFERRER_STORAGE.id, String(id));
    window.localStorage?.setItem(REFERRER_STORAGE.name, name);
  } catch {
    // Degrades to asking the code again on the next visit — never blocks.
  }
}

/**
 * T6c — stored chat identity for the results CTA. Same read contract as
 * ChatSession's `readStoredNumber` (positive integer): a missing or corrupt
 * `vr_customer_id` degrades to the no-identity branch (link to the landing
 * booking form), never to a broken dialog.
 */
function readStoredCustomerId(): number | null {
  try {
    const raw = window.localStorage?.getItem("vr_customer_id");
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** The server's `{error}` string from a failed reply, or null when absent (ChatSession copy). */
async function readServerError(res: Response): Promise<string | null> {
  try {
    const data = (await res.json()) as { error?: unknown };
    return typeof data?.error === "string" && data.error !== "" ? data.error : null;
  } catch {
    return null;
  }
}

/** Transport-failure copy for the T6c appointment POST (ChatSession copy, identical). */
const CONNECTION_ERROR =
  "No pudimos conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.";

export {
  REFERRER_STORAGE,
  readStoredReferrer,
  persistReferrer,
  readStoredCustomerId,
  readServerError,
  CONNECTION_ERROR,
};
