import type { ProfileContext } from "../types.js";
import { formatMeters, presentProfileField } from "../format.js";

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
