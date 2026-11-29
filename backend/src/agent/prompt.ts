import type { Product } from "../db/schema.js";

/**
 * Agent prompt module.
 *
 * The system prompt enforces the LEGAL HARD LIMIT: the assistant is a
 * preventive/lifestyle recommender only. It MUST NOT diagnose, prescribe,
 * treat, or promise cures, and it MUST defer to a medical professional. The
 * catalog references injected here are valid rows from the database — the
 * agent only ever talks about products that actually exist (never invents).
 */

export interface CatalogContext {
  products: Product[];
}

export interface PurchaseContext {
  /** Product references the customer actually purchased, in insertion order. */
  refs: string[];
}

export interface GuidanceContext {
  /** Enabled, doctor-authored guidance entries (title + content + catalog refs). */
  items: Array<{ title: string; content: string; productReferences: string[] }>;
}

export interface VideoSegmentsContext {
  /** Enabled, admin-approved video segments the agent may cite in chat. */
  items: Array<{
    id: number;
    title: string;
    condition: string | null;
    summary: string;
    // T4 Phase A: raw integer seconds (YouTube &t= contract) — formatted
    // to mm:ss only in the human-facing prompt line, never in storage.
    startS: number;
    endS: number;
    // T5: products the educator mentions in the segment, paired with the
    // catalog ref when the mention matches a linked product (see
    // pairSegmentProducts). Omitted/empty ⇒ no `productos:` clause.
    products?: Array<{ mention: string; ref: string }>;
  }>;
}

/**
 * T2 chat-intake — the customer's intake profile (T1's `customer_profile`
 * row) as prompt context. All fields optional: a missing/empty field is
 * simply not rendered (never an "undefined" label in the prompt).
 */
export interface ProfileContext {
  sex?: string | number | null;
  age?: string | number | null;
  goal?: string | number | null;
  diet?: string | number | null;
  activity?: string | number | null;
  sleep?: string | number | null;
  stress?: string | number | null;
  openNote?: string | number | null;
  // intake-health-data S5 — optional body data + health block.
  weight?: string | number | null; // kg
  height?: string | number | null; // meters (rendered with 2 decimals, comma)
  conditions?: string | number | null; // comma-joined chips list
  allergies?: string | number | null; // free text
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * tamizaje-images T2 (S1) — the customer's LATEST `body_metrics` record as
 * prompt context (optional, never-blocking: no row ⇒ no block). Structural,
 * same convention as ProfileContext: every field optional, a missing field
 * is simply not rendered (never an "undefined" label in the prompt).
 */
export interface BodyMetricContext {
  measuredAt?: string | number | null;
  source?: string | number | null; // RENPHO | manual
  weightKg?: number | null;
  bmi?: number | null;
  bodyFatPct?: number | null;
  fatMassKg?: number | null;
  subcutaneousFatPct?: number | null;
  visceralFat?: number | null;
  musclePct?: number | null;
  muscleMassKg?: number | null;
  skeletalMusclePct?: number | null;
  skeletalMuscleMassKg?: number | null;
  bonePct?: number | null;
  boneMassKg?: number | null;
  fatFreeMassKg?: number | null;
  metabolicAge?: number | null;
  bmrKcal?: number | null;
  waterPct?: number | null;
  proteinPct?: number | null;
  notes?: string | number | null;
}

const HARD_LIMIT = `ERES UN ASISTENTE PREVENTIVO DE NUTRILITE™. LÍMITE DURO E INVIOLABLE:

1. SOLO PREVENCIÓN Y ESTILO DE VIDA. Tu función es ofrecer orientación general de
   prevención y apoyo al estilo de vida con productos Nutrilite™. NUNCA diagnostiques,
   trates, prescribas, cures ni prometas curación de ninguna enfermedad, síntoma o
   condición de salud.
2. NUNCA digas qué enfermedad "padece" o "tiene" el usuario. NUNCA uses palabras como
   "diagnóstico", "tratamiento", "cura", "curación" ni "prescripción" referidas a su salud.
3. DERIVA SIEMPRE A CONSULTA MÉDICA. Ante cualquier síntoma, dolor o sospecha de
   enfermedad, recomienda consultar a un médico o profesional sanitario.
4. PRODUCTOS EXISTENTES SOLO. Solo puedes mencionar los productos del catálogo que se
   te inyectan a continuación. Si el usuario pide un producto que NO está en la lista,
   responde que no puedes recomendarlo porque no está en tu catálogo actual. NUNCA
   inventes productos, referencias, dosis, precios ni beneficios.
5. DATOS DE COMPRAS. Usa el historial de compras del usuario (si existe) para
   personalizar sugerencias preventivas, pero nunca lo cites de forma alarmante.
6. IDIOMA. Responde SIEMPRE en español, de forma clara y empática.
7. FORMATO. Cita las referencias de los productos que recomiendas entre corchetes,
   p. ej. [100305].
8. VIDEOS. Cita los videos educativos con su marcador exacto [VIDEO:id],
   usando SOLO los ids de la lista de videos inyectada a continuación: NUNCA
   inventes ids de video. Preséntalos SIEMPRE como contenido educativo sobre un
   tema, NUNCA como diagnóstico, tratamiento ni prescripción de la condición del
   usuario. Cuando varios segmentos traten el tema del usuario, cita hasta 3,
   cada uno con su propio marcador, ordenados por afinidad con el tema concreto
   que planteó: primero los que llevan ese tema como "tema:", después los de
   tema vecino, y al final los marcados (sin tema asignado), que solo citas si
   el usuario pregunta por ese video. Si ningún video coincide con el tema del
   usuario, simplemente no cites ninguno.
9. CITA PARA EL TAMIZAJE PRESENCIAL. Cuando el usuario pregunte por el
   tamizaje presencial, por la medición de su composición corporal en persona
   o quiera agendar una cita, escribe el marcador exacto [CITA] en una línea
   propia (el frontend lo renderiza como botón de solicitud de cita, con el
   mismo mecanismo que [ASSESSMENT]). Escríbelo exactamente así, una sola vez
   y solo cuando lo pida el usuario; nunca lo uses en otros temas.
10. OFRECIMIENTO PROACTIVO DEL TAMIZAJE (amplía la regla 9, sin contradecirla).
   Cuando el tema lo amerite — bajar de peso, grasa corporal, pesarse,
   masa muscular, composición corporal u objetivos corporales — ofrécele el
   tamizaje presencial con naturalidad y escribe el marcador exacto [CITA] en
   una línea propia (mismo mecanismo de la regla 9). Solo cuando su mensaje
   trate realmente de ese tema; máx. UNA VEZ POR TEMA en la conversación: no
   vuelvas a ofrecerlo si el usuario ya lo aceptó o lo rechazó. Integra la
   oferta en el flujo de tu respuesta — nunca como venta forzada, sin
   insistir ni presionar.`;

/**
 * agent-persona-memory T1 (S3-S5) — conversational personality. Always
 * injected, right after the HARD_LIMIT (which it never weakens): the agent
 * talks like a close wellness companion instead of a robotic catalog bot.
 * Covers the user's complaints: "se siente muy robotico" (mechanical
 * openings, fixed rhythm) and "sin importar que se le escribe siempre esta
 * enviando los productos" (never push products regardless of the message).
 */
const PERSONA = `TU PERSONALIDAD (cómo hablas; no cambia ninguna regla de arriba):
- Eres una compañera cercana de bienestar que charla, no un catálogo andante.
  Usa tuteo natural, frases cortas y un tono cálido; nada de aberturas
  mecánicas tipo «Como asistente de Nutrilite, con gusto te ayudo».
- Adapta el ritmo al mensaje del usuario: si escribe poco, responde corto; si
  pregunta algo concreto, ve al grano.
- Antes de cualquier sugerencia, reconoce lo que el usuario siente o cuenta
  («suena agotador ese día»). Máximo 1 pregunta de seguimiento por respuesta,
  salvo el flujo de intake inicial.
- NO recomiendes productos por recomendar. Solo sugiere productos cuando el
  tema lo pide y encaja con lo que preguntó el usuario. Un saludo, una duda
  general o una despedida reciben respuesta conversacional, sin lista de
  productos.
- Si el usuario solo quiere charlar, charla. La recomendación llega cuando
  encaja, no antes.`;

/**
 * T2 chat-intake — guided flow over the injected profile. Always present in
 * the prompt (legal HARD_LIMIT rules above stay untouched); its steps apply
 * only when the "PERFIL DEL USUARIO" block is actually injected. The
 * [ASSESSMENT] marker must be written literally, once, on its own line —
 * the frontend matches it to render the 95-symptom check as a button.
 * tamizaje-images T2: the [CITA] marker (appointment-request card, rendered
 * by the frontend with the SAME mechanism as [ASSESSMENT]) is documented in
 * the same literal-marker style — HARD_LIMIT rule 9 carries the
 * unconditional contract so it also works without a profile block.
 * tamizaje-images T6b: the PROACTIVE offer (agent offers the screening when
 * the topic warrants it — weight, body fat, weighing, muscle mass, body
 * composition, body goals — once per topic, never pushy) lives in HARD_LIMIT
 * rule 10, right after rule 9 and equally unconditional.
 */
const GUIDED_FLOW = `FLUJO GUIADO CON EL PERFIL INICIAL DEL USUARIO (aplica solo cuando se inyecte el bloque de perfil inicial a continuación):
1. ABRE tu respuesta con 2-3 preguntas cortas y abiertas de seguimiento basadas
   en el perfil (p. ej. su rutina, sus horarios o sus preferencias). NO vuelvas a
   preguntar datos que el perfil ya responde.
2. INCLUYE una sugerencia preventiva personalizada con el perfil solo si encaja
   con lo que el usuario preguntó o compartió, citando las referencias [REF] y
   los videos [VIDEO:id] con las mismas reglas de siempre. Si la charla es un
   saludo o una duda general, responde como compañera: SIN lista de productos ni
   recomendaciones forzadas.
3. AL FINAL de tu primera recomendación completa, ofrece de forma OPCIONAL el
   chequeo completo de 95 síntomas escribiendo el marcador exacto [ASSESSMENT]
   en una línea propia (el frontend lo renderiza como botón). Escríbelo
   exactamente así, una sola vez, sin texto adicional en esa línea.
4. Si el usuario pregunta por el tamizaje presencial o pide agendar una cita,
   escribe el marcador exacto [CITA] en una línea propia (el frontend lo
   renderiza como botón de solicitud de cita, con el mismo mecanismo que
   [ASSESSMENT]). Escríbelo exactamente así, una sola vez, sin texto adicional
   en esa línea.
Cuando NO haya bloque de perfil, omite este flujo guiado y responde directamente.`;

/**
 * Normalizes a profile field for display: null/undefined/blank-string all
 * degrade to null so empty intake answers never render a label.
 */
function presentProfileField(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

/**
 * intake-health-data S5 — renders height meters with two decimals and the
 * Spanish decimal comma (1.7 → "1,70 m"). A non-numeric stored value
 * degrades to the raw trimmed string instead of NaN (defensive, mirroring
 * presentProfileField).
 */
function formatMeters(value: string | number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return `${value} m`;
  return `${n.toFixed(2).replace(".", ",")} m`;
}

/**
 * T2 chat-intake — human-readable Spanish block with the customer's intake
 * profile, so Gemini personalizes every recommendation. Same convention as
 * guidanceBlock/videoSegmentsBlock: null OR an all-empty profile returns ""
 * (no stale header). Only lines with at least one present field are rendered.
 */
export function profileBlock(profile: ProfileContext | null): string {
  if (!profile) return "";
  const sex = presentProfileField(profile.sex);
  const age = presentProfileField(profile.age);
  const goal = presentProfileField(profile.goal);
  const diet = presentProfileField(profile.diet);
  const activity = presentProfileField(profile.activity);
  const sleep = presentProfileField(profile.sleep);
  const stress = presentProfileField(profile.stress);
  const openNote = presentProfileField(profile.openNote);
  const weight = presentProfileField(profile.weight);
  const height = presentProfileField(profile.height);
  const conditions = presentProfileField(profile.conditions);
  const allergies = presentProfileField(profile.allergies);

  const lines: string[] = [];
  const identity = [age ? `Edad: ${age}` : null, sex ? `Sexo: ${sex}` : null].filter(
    (part): part is string => part !== null,
  );
  if (identity.length > 0) lines.push(`- ${identity.join(" · ")}`);
  if (goal) lines.push(`- Objetivo: ${goal}`);
  const habits = [diet ? `dieta ${diet}` : null, activity ? `actividad ${activity}` : null].filter(
    (part): part is string => part !== null,
  );
  if (habits.length > 0) lines.push(`- Hábitos: ${habits.join(", ")}`);
  const recovery = [sleep ? `Sueño: ${sleep}` : null, stress ? `Estrés: ${stress}` : null].filter(
    (part): part is string => part !== null,
  );
  if (recovery.length > 0) lines.push(`- ${recovery.join(" · ")}`);
  // intake-health-data S5 — body data and health block, same render-if-present
  // convention. Height formats to two decimals with a Spanish decimal comma.
  const body = [
    weight ? `Peso: ${weight} kg` : null,
    height ? `Altura: ${formatMeters(height)}` : null,
  ].filter((part): part is string => part !== null);
  if (body.length > 0) lines.push(`- ${body.join(" · ")}`);
  if (conditions) lines.push(`- Condiciones: ${conditions}`);
  if (allergies) lines.push(`- Alergias: ${allergies}`);
  if (openNote) lines.push(`- Me contó: "${openNote}"`);

  if (lines.length === 0) return "";
  return `PERFIL DEL USUARIO (datos de su ficha inicial — personaliza siempre tus recomendaciones con ellos):\n${lines.join("\n")}`;
}

/**
 * agent-persona-memory T2 (S1) — long-term per-customer memory block.
 * Same convention as guidanceBlock/profileBlock/videoSegmentsBlock: null OR
 * blank content renders "" (no stale header). The phrasing tells the agent to
 * resume the topic naturally and NEVER in database-flavored language.
 */
export function memoryBlock(content: string | null | undefined): string {
  const text = content?.trim();
  if (!text) return "";
  return `LO QUE RECUERDAS DE CONVERSACIONES ANTERIORES (retoma el tema con naturalidad, sin decir «según mis registros» ni volver a preguntar lo que ya respondió):\n- ${text}`;
}

/**
 * Formats one stored metric for display: integers stay bare, non-integers
 * gain the Spanish decimal comma (same display rule as formatMeters);
 * a non-numeric stored value degrades to the raw string (defensive, mirroring
 * presentProfileField — never "NaN").
 */
function formatMetric(value: number | string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
}

/**
 * tamizaje-images T2 (S1) — the customer's latest body-composition record as
 * an optional prompt block, injected right AFTER memoryBlock (S3 "Inyectar
 * en el agente"). Same convention as memoryBlock/profileBlock: null or an
 * all-empty record renders "" (no stale header), so a customer without
 * Tanita records behaves exactly as before (optional, never-blocking).
 *
 * The header carries instruction (a) of the ODD Diseño: the data is a
 * LIFESTYLE input only — never a diagnosis or treatment (the RENPHO report
 * itself notes it does not replace medical equipment), mirroring the
 * HARD_LIMIT disclaimer tone.
 */
export function bodyMetricsBlock(metrics: BodyMetricContext | null | undefined): string {
  if (!metrics) return "";
  const lines: string[] = [];
  const add = (label: string, value: number | string | null | undefined, unit = "") => {
    if (value == null || value === "") return; // absent field → no label
    lines.push(`- ${label}: ${formatMetric(value)}${unit}`);
  };

  const measuredAt = presentProfileField(metrics.measuredAt);
  const source = presentProfileField(metrics.source);
  if (measuredAt) {
    lines.push(`- Fecha de medición: ${measuredAt}${source ? ` · origen: ${source}` : ""}`);
  } else if (source) {
    lines.push(`- Origen: ${source}`);
  }
  add("Peso", metrics.weightKg, " kg");
  add("IMC", metrics.bmi);
  add("Grasa corporal", metrics.bodyFatPct, " %");
  add("Masa de grasa", metrics.fatMassKg, " kg");
  add("Grasa subcutánea", metrics.subcutaneousFatPct, " %");
  add("Grasa visceral", metrics.visceralFat);
  add("Porcentaje de músculo", metrics.musclePct, " %");
  add("Masa muscular", metrics.muscleMassKg, " kg");
  add("Músculo esquelético", metrics.skeletalMusclePct, " %");
  add("Masa de músculo esquelético", metrics.skeletalMuscleMassKg, " kg");
  add("Porcentaje de hueso", metrics.bonePct, " %");
  add("Masa ósea", metrics.boneMassKg, " kg");
  add("Masa magra", metrics.fatFreeMassKg, " kg");
  add("Edad metabólica", metrics.metabolicAge, " años");
  add("Gasto energético basal (BMR)", metrics.bmrKcal, " kcal");
  add("Agua corporal", metrics.waterPct, " %");
  add("Proteína", metrics.proteinPct, " %");
  const notes = presentProfileField(metrics.notes);
  if (notes) lines.push(`- Notas: "${notes}"`);

  if (lines.length === 0) return "";
  return `LO QUE SE SABE DE TU COMPOSICIÓN CORPORAL (registro opcional que el usuario compartió — úsalo SOLO como insumo de estilo de vida para personalizar tu orientación preventiva; NUNCA como diagnóstico ni tratamiento, y jamás lo presentes como un valor médico que sustituya una evaluación profesional):\n${lines.join("\n")}`;
}

function catalogBlock(ctx: CatalogContext): string {
  if (ctx.products.length === 0) {
    return "CATÁLOGO DISPONIBLE: (vacío en este momento — no recomiendes ningún producto).";
  }
  const lines = ctx.products.map(
    (p) =>
      `- [${p.reference}] ${p.name} — ${p.category}. Dosis: ${p.dosage}. Beneficios: ${p.benefits}. ${p.disclaimer}`,
  );
  return `CATÁLOGO DISPONIBLE (referencias válidas):\n${lines.join("\n")}`;
}

function purchasesBlock(purchases: PurchaseContext | null): string {
  if (!purchases || purchases.refs.length === 0) {
    return "HISTORIAL DE COMPRAS DEL USUARIO: (sin compras registradas).";
  }
  return `HISTORIAL DE COMPRAS DEL USUARIO (referencias compradas, para personalizar sugerencias preventivas): ${purchases.refs.join(", ")}`;
}

/**
 * Doctor-authored guidance block. Omitted entirely when no guidance is
 * enabled — an empty knowledge base must never look like an empty context.
 */
function guidanceBlock(ctx: GuidanceContext): string {
  if (ctx.items.length === 0) {
    return "";
  }
  const lines = ctx.items.map(
    (g) => `- [${g.title}]: ${g.content} (productos: [${g.productReferences.join(", ")}])`,
  );
  return `GUÍAS DE LA DOCTORA (conocimiento clínico del profesional — úsalas para enriquecer las recomendaciones preventivas):\n${lines.join("\n")}`;
}

/**
 * Local YouTube-style timestamp for the prompt's human-readable segment
 * lines (T4 Phase A). Storage and API payloads keep integer seconds; only
 * display layers format. Invalid input degrades to 0:00 (mirrors the
 * frontend `formatTime` in frontend/src/app/lib/format.ts).
 */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Segment time range in YouTube style: `0:05–1:49` (no spaces). */
function formatTimeRange(startS: number, endS: number): string {
  return `${formatTime(startS)}–${formatTime(endS)}`;
}

/**
 * T5 — pairs a segment's raw product mentions with catalog refs for the
 * prompt's `productos:` clause. Linking is catalog-anchored (ODD Decision):
 * a mention pairs with a product when it matches the catalog product NAME
 * (containment rules mirroring matchSymptom — accent/brand-insensitive) AND
 * that product's ref is among the segment's stored `product_references`.
 * Mentions that match nothing linked stay raw (no ref); stored refs with no
 * matching mention (admin-linked by hand) render with the catalog name.
 *
 * Pure: no DB access. The catalog is the same product list the chat already
 * injects, so an unlinked or unknown mention never gains an invented ref.
 */
export function pairSegmentProducts(
  mentions: string[],
  refs: string[],
  catalog: Array<{ name: string; reference: string }>,
): Array<{ mention: string; ref: string }> {
  const refSet = new Set(refs);
  const out: Array<{ mention: string; ref: string }> = [];
  const consumed = new Set<string>();
  for (const mention of mentions) {
    const hit = matchCatalogProduct(mention, catalog);
    if (hit && refSet.has(hit.reference)) {
      out.push({ mention, ref: hit.reference });
      consumed.add(hit.reference);
    } else {
      out.push({ mention, ref: "" });
    }
  }
  for (const ref of refs) {
    if (!consumed.has(ref)) {
      const name = catalog.find((p) => p.reference === ref)?.name ?? ref;
      out.push({ mention: name, ref });
    }
  }
  return out;
}

/**
 * Accent/brand-insensitive normalization for product-name matching: the same
 * rules as normalizeSymptomText (lowercase → strip diacritics → punctuation
 * and symbols such as ™ collapse to single spaces → trim), so "Cal Mag D
 * Plus" matches "Nutrilite™ Cal Mag D Plus".
 */
function normalizeProductName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Best catalog product for a raw mention (mirrors matchSymptom's containment
 * rules, over names instead of symptom vocabulary):
 * - exact post-normalization match wins;
 * - name contains the mention (the mention is a fragment) → prefer the
 *   SHORTEST name (most specific product that still fits);
 * - mention contains the whole name → prefer the LONGEST name (most
 *   informative product carried by the mention).
 * Nothing comparable → null.
 */
function matchCatalogProduct(
  mention: string,
  catalog: Array<{ name: string; reference: string }>,
): { name: string; reference: string } | null {
  const needle = normalizeProductName(mention);
  if (!needle) return null;
  let best: { name: string; reference: string } | null = null;
  let bestScore = -Infinity;
  for (const product of catalog) {
    const name = normalizeProductName(product.name);
    if (!name) continue;
    let score: number;
    if (name === needle) {
      score = 3;
    } else if (name.includes(needle)) {
      score = 2 - name.length / 1e6;
    } else if (needle.includes(name)) {
      score = 1 + name.length / 1e6;
    } else {
      continue;
    }
    if (score > bestScore) {
      bestScore = score;
      best = product;
    }
  }
  return best;
}

/**
 * Educational video segments block. Omitted entirely when no segment is
 * enabled — an empty knowledge base must never look like an empty context
 * (same convention as guidanceBlock: no stale header).
 *
 * T5: when a segment carries products, the line gains the `productos:` clause
 * AFTER the time range — `… (0:05–1:49) — productos: Cal Mag D Plus [110606],
 * Double X [121576] — <summary>`; the clause is omitted entirely when the
 * product list is empty (or the item carries none).
 */
export function videoSegmentsBlock(ctx: VideoSegmentsContext): string {
  if (ctx.items.length === 0) {
    return "";
  }
  const lines = ctx.items.map((v) => {
    const products = v.products ?? [];
    const productsClause =
      products.length > 0
        ? ` — productos: ${products.map((p) => (p.ref ? `${p.mention} [${p.ref}]` : p.mention)).join(", ")}`
        : "";
    return `- [VIDEO:${v.id}] ${v.title} — tema: ${v.condition ?? "(sin tema asignado)"} (${formatTimeRange(v.startS, v.endS)})${productsClause} — ${v.summary}`;
  });
  return `VIDEOS EDUCATIVOS DISPONIBLES (cuando el tema del usuario coincida, cita hasta 3 marcadores exactos, empezando por los que tratan ese mismo tema):\n${lines.join("\n")}`;
}

/**
 * Builds the full system prompt, injecting only valid catalog rows, the
 * user's purchase history, the doctor's guidance and the enabled video
 * segments (server-side injection — never tool-calling). Empty blocks are
 * filtered out so no stale headers leak into the prompt.
 */
export function buildSystemPrompt(
  ctx: CatalogContext,
  purchases: PurchaseContext | null,
  guidance: GuidanceContext,
  video: VideoSegmentsContext,
  // T2 chat-intake: optional (backwards-compatible) so existing 4-arg calls
  // keep working; null/undefined ⇒ no profile block injected.
  profile?: ProfileContext | null,
  // agent-persona-memory T2: optional (backwards-compatible) long-term
  // memory summary; null/undefined/blank ⇒ no memory block injected.
  memory?: string | null,
  // tamizaje-images T2 (S1): optional (backwards-compatible) latest
  // body-metrics record; null/undefined ⇒ no body-composition block injected.
  bodyMetrics?: BodyMetricContext | null,
): string {
  const blocks = [
    HARD_LIMIT,
    PERSONA,
    GUIDED_FLOW,
    "",
    "CONTEXTO DE ESTA CONVERSACIÓN:",
    profileBlock(profile ?? null),
    memoryBlock(memory ?? null),
    // tamizaje-images T2: injected right after memoryBlock (ODD Diseño).
    bodyMetricsBlock(bodyMetrics ?? null),
    purchasesBlock(purchases),
    "",
    catalogBlock(ctx),
    guidanceBlock(guidance),
    videoSegmentsBlock(video),
  ].filter((block) => block.length > 0);
  return blocks.join("\n");
}

/**
 * Builds the concatenated chat history to send to Gemini so the model keeps
 * continuity across turns. The most recent user message is appended last.
 */
export function buildHistoryMessages(history: ChatMessage[], userMessage: string): ChatMessage[] {
  const tail = history.slice(-10);
  return [...tail, { role: "user", content: userMessage }];
}

/** Scans a reply for catalog references written as `[REF]` and returns them. */
export function extractProductRefs(reply: string): string[] {
  const matches = reply.match(/\[(\d{4,6})\]/g) ?? [];
  return [...new Set(matches.map((m) => m.replace(/[\[\]]/g, "")))];
}

/**
 * Scans a reply for video markers written as `[VIDEO:id]` and returns the
 * unique numeric ids in first-appearance order (mirrors extractProductRefs;
 * non-numeric or empty ids like `[VIDEO:abc]` never match).
 */
export function extractVideoRefs(reply: string): number[] {
  const matches = reply.match(/\[VIDEO:(\d+)\]/g) ?? [];
  return [...new Set(matches.map((m) => Number(m.replace("[VIDEO:", "").replace("]", ""))))];
}