import type { BodyMetricContext } from "../types.js";
import { formatMetric, presentProfileField } from "../format.js";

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
