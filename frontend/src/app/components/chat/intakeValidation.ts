import type { IntakeProfile } from "./types";
import { ALLERGY_CONDITION } from "./intakeData";

/** Step 1 gate: integer age in the 1-120 range + a sex chip. */
function isValidAge(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return false;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 1 && n <= 120;
}

/**
 * intake-health-data S1 — optional numeric fields. Empty is always valid
 * (they must never block the flow); a filled value must parse (comma or
 * point decimal) and fall inside its range.
 */
function isValidWeight(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === "") return true;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) && n >= 30 && n <= 300;
}

function isValidHeight(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === "") return true;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) && n >= 1 && n <= 2.3;
}

/**
 * What each gated step still needs, phrased for the customer. The disabled
 * `Siguiente` button and the visible nudge both read this list, so they can
 * never disagree (S3 — "no deja avanzar"): the button was grey with no clue
 * about what was missing.
 */
function missingFields(step: number, profile: IntakeProfile): string[] {
  switch (step) {
    case 1: {
      const missing: string[] = [];
      if (!isValidAge(profile.age)) missing.push("tu edad (entre 1 y 120 años)");
      if (profile.sex !== "M" && profile.sex !== "F") missing.push("tu sexo (Mujer u Hombre)");
      // intake-health-data S1 — optional, but a filled value must be valid.
      if (!isValidWeight(profile.weight)) missing.push("tu peso en kg (entre 30 y 300)");
      if (!isValidHeight(profile.height)) missing.push("tu altura en metros (entre 1,00 y 2,30)");
      return missing;
    }
    case 2:
      return profile.goal === "" ? ["tus objetivos principales"] : [];
    case 3: {
      const missing: string[] = [];
      if (profile.diet === "") missing.push("tu dieta");
      if (profile.activity === "") missing.push("tu actividad física");
      return missing;
    }
    case 4: {
      const missing: string[] = [];
      if (profile.sleep === "") missing.push("tu horario de sueño");
      if (profile.stress === "") missing.push("tu nivel de estrés");
      return missing;
    }
    case 5: {
      // intake-health-data S4 — the ONLY gated field of the health step:
      // choosing the "Alergias" chip obliges the customer to say what to.
      const selected = profile.conditions.split(", ").filter(Boolean);
      if (selected.includes(ALLERGY_CONDITION) && profile.allergies.trim() === "") {
        return ["la alergia a qué (escribe el detalle)"];
      }
      return [];
    }
    default:
      return []; // step 6: free text is optional
  }
}

/** Every step except the last requires its selections before advancing. */
function isStepComplete(step: number, profile: IntakeProfile): boolean {
  return missingFields(step, profile).length === 0;
}

/** S3 — the line rendered next to the button while a step is incomplete. */
function missingHint(step: number, profile: IntakeProfile): string | null {
  const missing = missingFields(step, profile);
  if (missing.length === 0) return null;
  return `Para continuar, completa ${missing.join(" y ")}.`;
}

export { isValidAge, isValidWeight, isValidHeight, missingFields, isStepComplete, missingHint };
