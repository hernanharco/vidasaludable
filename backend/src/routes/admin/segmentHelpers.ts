import type { Db } from "../../db/client.js";
import { eq, inArray } from "drizzle-orm";
import { assessmentSymptoms } from "../../db/assessmentSchema.js";
import { matchSymptom } from "../../services/symptomMatcher.js";
import type { SymptomCandidate } from "../../services/symptomMatcher.js";
import { parseSegmentProductList } from "../../services/videoService.js";
import type { SegmentSymptomSource } from "../../services/videoService.js";
import type { CatalogService } from "../../services/catalogService.js";

/**
 * Condition resolution for segment create/patch (segment-multi-symptom T3):
 * - `symptomIds` present → validated `number[]` (shape/non-integer → error,
 *   strict `Number.isInteger`: no coercion of "29"/3.5), DEDUPLICATED (first
 *   occurrence wins), every id must exist in `assessment_symptoms` (unknown →
 *   error "symptom not found"). The sent set REPLACES the previous one with
 *   source='manual'; `symptomIds: []` clears the condition. Wins over the
 *   legacy fields when both are sent.
 * - else legacy `symptomId`/free-text `condition` → resolveConditionPatch
 *   (at most one symptom, source='pipeline' — kept for the analyzer and
 *   older clients; it never writes the deprecated columns).
 * - neither present → `none` (caller leaves the symptom set untouched).
 *
 * Pure decision logic over the already-parsed body; DB lookups happen here
 * because the assessment vocabulary is the normalization source of truth.
 */
type SegmentSymptomResolution =
  | { action: "none" }
  | { action: "set"; symptomIds: number[]; source: SegmentSymptomSource }
  | { action: "error"; error: string };

function resolveSegmentSymptoms(
  db: Db,
  body: Record<string, unknown>,
): SegmentSymptomResolution {
  if (body.symptomIds !== undefined) {
    if (!Array.isArray(body.symptomIds)) {
      return { action: "error", error: "symptomIds must be an array of integers" };
    }
    const ids: number[] = [];
    for (const raw of body.symptomIds) {
      if (!Number.isInteger(raw)) {
        return { action: "error", error: "symptomIds must be an array of integers" };
      }
      ids.push(raw as number);
    }
    const unique = [...new Set(ids)]; // duplicates deduped, order kept
    const found =
      unique.length === 0
        ? []
        : db
            .select({ id: assessmentSymptoms.id })
            .from(assessmentSymptoms)
            .where(inArray(assessmentSymptoms.id, unique))
            .all();
    if (found.length !== unique.length) {
      return { action: "error", error: "symptom not found" };
    }
    return { action: "set", symptomIds: unique, source: "manual" };
  }

  const legacy = resolveConditionPatch(db, body);
  if (legacy.action === "error") return legacy;
  if (legacy.action === "none") return { action: "none" };
  // Legacy path: at most one symptom, stored as source='pipeline' — exactly
  // the source replaceSegments knows how to skip on a manual-bearing segment.
  return {
    action: "set",
    symptomIds: legacy.symptomId != null ? [legacy.symptomId] : [],
    source: "pipeline",
  };
}

/**
 * LEGACY condition normalization for segment create/patch (T7 contract, ODD
 * Decisions) — reached only through resolveSegmentSymptoms when the body has
 * no `symptomIds`:
 * - `symptomId` present → at most one symptom resolved from its id (unknown
 *   id → error, route 400).
 * - else `condition` present → `matchSymptom` resolves the free text against
 *   the assessment vocabulary: a match resolves to that symptom; an unmatched
 *   input resolves to nothing (clears the condition).
 * - neither present → `none` (caller leaves the fields untouched).
 *
 * The resolved id is written as a `video_segment_symptoms` pair with
 * source='pipeline' — never as the deprecated `symptom_id`/`condition`
 * columns.
 */
type ConditionResolution =
  | { action: "none" }
  | { action: "set"; symptomId: number | null; condition: string | null }
  | { action: "error"; error: string };

function resolveConditionPatch(
  db: Db,
  body: Record<string, unknown>,
): ConditionResolution {
  if (body.symptomId != null) {
    const symptomId = Number(body.symptomId);
    if (!Number.isInteger(symptomId)) return { action: "error", error: "symptomId must be an integer" };
    const symptom = db
      .select()
      .from(assessmentSymptoms)
      .where(eq(assessmentSymptoms.id, symptomId))
      .get();
    if (!symptom) return { action: "error", error: "symptom not found" };
    return { action: "set", symptomId: symptom.id, condition: symptom.nameEs };
  }
  if (body.condition != null) {
    const candidates: SymptomCandidate[] = db
      .select()
      .from(assessmentSymptoms)
      .all()
      .map((s) => ({ id: s.id, name_es: s.nameEs }));
    const hit = matchSymptom(String(body.condition), candidates);
    if (hit) return { action: "set", symptomId: hit.id, condition: hit.name_es };
    return { action: "set", symptomId: null, condition: null };
  }
  return { action: "none" };
}

/**
 * T5 — product payload parser for segment routes: accepts an array of strings
 * or a JSON string encoding one (guidance-style wire format). Returns null on
 * invalid SHAPE (route replies 400); blank entries are dropped.
 */
function parseStringArrayPayload(value: unknown): string[] | null {
  let arr: unknown = value;
  if (typeof value === "string") {
    try {
      arr = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr)) return null;
  return arr
    .map((item) => String(item ?? "").trim())
    .filter((s) => s !== "");
}

/**
 * T5 — product fields for segment create/patch. Invalid SHAPE → error (route
 * replies 400). `product_references` are validated against the CATALOG:
 * entries that are not real refs are DROPPED (never invented links — the
 * same defensive rule as the analyzer's ref validation). `mentioned_products`
 * stay raw: the mention is the educator's words until an admin links a ref.
 */
function resolveSegmentProductPatch(
  catalog: CatalogService,
  body: Record<string, unknown>,
):
  | { action: "none" }
  | {
      action: "set";
      patch: { mentionedProducts?: string[]; productReferences?: string[] };
    }
  | { action: "error"; error: string } {
  const patch: { mentionedProducts?: string[]; productReferences?: string[] } = {};
  if (body.mentioned_products != null) {
    const arr = parseStringArrayPayload(body.mentioned_products);
    if (arr === null) {
      return { action: "error", error: "mentioned_products must be an array of strings" };
    }
    patch.mentionedProducts = arr;
  }
  if (body.product_references != null) {
    const arr = parseStringArrayPayload(body.product_references);
    if (arr === null) {
      return { action: "error", error: "product_references must be an array of strings" };
    }
    patch.productReferences = arr.filter((ref) => catalog.lookup(ref).found);
  }
  return Object.keys(patch).length > 0 ? { action: "set", patch } : { action: "none" };
}

/**
 * Wire shape for segment responses (GET/POST/PATCH): the JSON product columns
 * are delivered as PARSED arrays (T5) so consumers never touch the storage
 * format; `symptomIds` is the ordered join-table state and `condition` is
 * DERIVED from it (symptom names joined with " / ", null when empty). The
 * singular `symptomId` leaves the wire (segment-multi-symptom T3) — it is
 * dropped here even if a caller hands over a raw legacy row.
 */
function toSegmentWire<
  T extends {
    symptomIds?: number[];
    symptomId?: number | null;
    mentionedProducts?: string | null;
    productReferences?: string | null;
  },
>(
  row: T,
): Omit<T, "mentionedProducts" | "productReferences" | "symptomId"> & {
  mentionedProducts: string[];
  productReferences: string[];
  symptomIds: number[];
} {
  const {
    mentionedProducts,
    productReferences,
    symptomId: _legacySymptomId,
    ...rest
  } = row;
  return {
    ...rest,
    symptomIds: [...(row.symptomIds ?? [])],
    mentionedProducts: parseSegmentProductList(mentionedProducts),
    productReferences: parseSegmentProductList(productReferences),
  };
}

export { resolveSegmentProductPatch, resolveSegmentSymptoms, toSegmentWire };
