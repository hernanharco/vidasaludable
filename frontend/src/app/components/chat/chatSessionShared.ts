/**
 * chatSessionShared — module-level constants and PURE helpers moved verbatim
 * out of ChatSession.tsx (T16, odd/tasks/file-size-refactor.md). No props and
 * no React: every export is a plain function or constant used by the
 * orchestrator and by the chat-turn hook.
 */
import { IntakeProfile } from "./types";

const GREETING = "¡Hola! ¿En qué te puedo ayudar hoy con tu bienestar?";

/**
 * S5 (odd/tasks/chat-intake-ux.md) — the first agent message once the
 * questionnaire is finished. A fixed, profile-aware opener written by the
 * frontend (no `/assistant/ask` round-trip, so it cannot fail or stall) that
 * asks which ailments the customer wants to talk about, in a friendly and
 * plain tone.
 */
function buildIntakeGreeting(profile: IntakeProfile): string {
  const facts: string[] = [];
  const age = profile.age.trim();
  if (age !== "") facts.push(`${age} años`);
  const goals = profile.goal.split(",").map((goal) => goal.trim()).filter(Boolean);
  if (goals.length > 0) {
    facts.push(`${goals.length > 1 ? "objetivos" : "objetivo"} ${goals.join(", ")}`);
  }
  const detail = facts.length > 0 ? ` (${facts.join(" · ")})` : "";
  const base = `¡Hola! Ya guardé tu ficha inicial${detail}. `;
  if (profile.openNote.trim() !== "") {
    // With a note the hand-off is conversational: the greeting stays short,
    // the note is appended as the customer's first message and the agent
    // replies through /assistant/ask (see handleIntakeComplete).
    return base + "Gracias por contarme tu preocupación; la tengo en cuenta.";
  }
  return (
    base +
    "¿Qué dolencias o molestias te gustaría conversar conmigo? " +
    "Cuéntamelo con tus palabras y arrancamos."
  );
}

const EMPTY_PROFILE: IntakeProfile = {
  sex: "",
  age: "",
  goal: "",
  diet: "",
  activity: "",
  sleep: "",
  stress: "",
  openNote: "",
  // intake-health-data — optional body data + health block (S1/S3/S4).
  weight: "",
  height: "",
  conditions: "",
  allergies: "",
};

/**
 * Asks the server whether the customer already has an intake profile.
 * Returns `true` (profile exists), `false` (server explicitly answered
 * `{profile: null}`) or `null` when the answer is unknown (network error or
 * unexpected status).
 */
async function fetchProfileExists(customerId: number): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/assistant/profile?customer_id=${customerId}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { profile?: unknown };
    return data.profile != null;
  } catch {
    return null;
  }
}

const STORAGE = {
  customerId: "vr_customer_id",
  conversationId: "vr_conversation_id",
  // Validated access code — written once at gate validation so later visits
  // skip the gate (access-code-once).
  referrerId: "vr_referrer_id",
  referrerName: "vr_referrer_name",
};

function readStoredNumber(key: string): number | null {
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * intake-health-data S1 — the optional weight/height strings become wire
 * numbers ("1,70" → 1.7). Empty or unparseable → null (the backend treats a
 * null as "unanswered" and keeps any previous value on upsert).
 */
function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function readStoredConsentVersion(): number | null {
  const raw = window.localStorage.getItem("vr_consent_version");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

/** T4 tamizaje — today's LOCAL date as YYYY-MM-DD (the `taken_at` wire shape). */
function todayIsoDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The server's `{error}` string from a failed reply, or null when absent. */
async function readServerError(res: Response): Promise<string | null> {
  try {
    const data = (await res.json()) as { error?: unknown };
    return typeof data?.error === "string" && data.error !== "" ? data.error : null;
  } catch {
    return null;
  }
}

/**
 * T4 tamizaje — image upload failure copy. Surfaces the server's OWN message
 * (413 size / 500 not configured / 502 upload failed) inside a Spanish
 * apology — the Booking `submitErrorMessage` precedent (T3).
 */
function uploadErrorMessage(serverError: string | null): string {
  if (serverError) return `No se pudo guardar la imagen. (${serverError})`;
  return "No se pudo guardar la imagen. Inténtalo de nuevo en unos segundos.";
}

/** Transport-failure copy shared by the two T4 chat POSTs. */
const CONNECTION_ERROR =
  "No pudimos conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.";

export {
  GREETING,
  buildIntakeGreeting,
  EMPTY_PROFILE,
  fetchProfileExists,
  STORAGE,
  readStoredNumber,
  parseOptionalNumber,
  readStoredConsentVersion,
  todayIsoDate,
  readServerError,
  uploadErrorMessage,
  CONNECTION_ERROR,
};
