const TOTAL_STEPS = 6;

const AGE_PLACEHOLDER = "Ej: 34";
const WEIGHT_PLACEHOLDER = "Ej: 70";
const HEIGHT_PLACEHOLDER = "Ej: 1,70";
const ALLERGY_PLACEHOLDER = "¿Alergia a qué?";
const OPEN_NOTE_PLACEHOLDER = "¿Hay algo que te preocupe hoy? (opcional)";

const GOALS = ["Energía", "Inmunidad", "Huesos", "Piel y cabello", "Digestión", "Sueño"];
const DIETS = ["Omnívora", "Vegetariana", "Vegana"];
// intake-health-data S2 — the chips read everyday language; the wire VALUE
// stays "Omnívora" (stored rows, prompt and upsert semantics untouched).
const DIET_LABELS: Record<string, string> = {
  Omnívora: "Como de todo (carne, pescado, verduras)",
};
const ACTIVITIES = ["Sedentaria", "Leve", "Moderada", "Intensa"];
const SLEEP_RANGES = ["<5 h", "5-6 h", "7-8 h", "+8 h"];
const STRESS_LEVELS = ["Bajo", "Medio", "Alto"];
// intake-health-data S3 — health conditions (multi-select) + allergies.
// "Ninguna" is exclusive both ways (see handleSelect below).
const CONDITIONS = [
  "Tensión alta",
  "Tiroides",
  "Problemas de colon",
  "Diabetes",
  "Hipoglisemia",
  "Fatiga muscular",
  "Ninguna",
  "Alergias",
];
const NO_CONDITION = "Ninguna";
const ALLERGY_CONDITION = "Alergias";

const inputCls =
  "w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-base md:text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-1 focus:ring-emerald-900 transition-shadow";

/**
 * S4 — the sex chips read "Mujer"/"Hombre" instead of the bare letters, but
 * the option VALUE stays F/M so the `POST /api/assistant/profile` wire
 * contract and every stored row are untouched.
 */
const SEX_CHIP_LABELS: Record<string, string> = { F: "Mujer", M: "Hombre" };

const footerBtnCls =
  "flex-1 py-2.5 text-sm font-medium rounded-full transition-colors flex items-center justify-center gap-1";
const nextBtnCls = `${footerBtnCls} bg-emerald-900 text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-emerald-800`;
const backBtnCls = `${footerBtnCls} border border-stone-300 text-stone-700 hover:bg-stone-100`;

export {
  TOTAL_STEPS,
  AGE_PLACEHOLDER,
  WEIGHT_PLACEHOLDER,
  HEIGHT_PLACEHOLDER,
  ALLERGY_PLACEHOLDER,
  OPEN_NOTE_PLACEHOLDER,
  GOALS,
  DIETS,
  DIET_LABELS,
  ACTIVITIES,
  SLEEP_RANGES,
  STRESS_LEVELS,
  CONDITIONS,
  NO_CONDITION,
  ALLERGY_CONDITION,
  inputCls,
  SEX_CHIP_LABELS,
  footerBtnCls,
  nextBtnCls,
  backBtnCls,
};
