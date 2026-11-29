import type { Product } from "../../db/schema.js";

/**
 * Prompt context types.
 *
 * Structural, every field optional unless noted: a missing value is simply
 * not rendered (never an "undefined" label in the prompt).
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
