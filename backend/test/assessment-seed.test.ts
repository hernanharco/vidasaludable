import { describe, it, expect } from "vitest";
import seedData from "../src/seed/assessment_seed_data.json";

/**
 * Seed vocabulary integrity.
 *
 * `src/seed/assessment_seed_data.json` is the source of truth for the
 * assessment vocabulary (the symptoms a segment can be conditioned on) and for
 * the symptom → nutrient weights the scoring uses. `seedAssessment.ts` upserts
 * the symptoms and CLEARS + re-inserts every mapping, so a typo here does not
 * fail loudly: it either drops a weight (the symptom scores nothing) or points
 * at a nutrient id that does not exist.
 *
 * These checks are cheap and catch exactly that class of mistake before the
 * seed reaches a database.
 */
interface SeedMapping {
  nutrient_id: string;
  weight: number;
}

describe("assessment seed vocabulary integrity", () => {
  const map = seedData.symptom_nutrient_map as Record<string, SeedMapping[]>;
  const symptomIds = seedData.symptoms.map((s) => s.id);
  const nutrientIds = new Set(seedData.nutrients.map((n) => n.id));

  it("symptom ids are unique positive integers", () => {
    expect(new Set(symptomIds).size).toBe(symptomIds.length);
    expect(symptomIds.every((id) => Number.isInteger(id) && id > 0)).toBe(true);
  });

  it("symptom names are textually distinct", () => {
    // The video pipeline matches analyzer output against `name_es`, so two
    // symptoms sharing a name would be ambiguous there even with distinct ids.
    const names = seedData.symptoms.map((s) => s.name_es);
    expect(new Set(names).size).toBe(names.length);
  });

  it("each symptom lists a nutrient at most once", () => {
    // A repeated nutrient_id inside one symptom would silently double that
    // weight in the seed while still passing the membership/weight checks.
    const duplicated = Object.entries(map)
      .filter(([, mappings]) => new Set(mappings.map((m) => m.nutrient_id)).size !== mappings.length)
      .map(([symptomId]) => symptomId);
    expect(duplicated).toEqual([]);
  });

  it("every symptom has at least one nutrient mapping", () => {
    const unmapped = seedData.symptoms
      .filter((s) => (map[String(s.id)] ?? []).length === 0)
      .map((s) => s.id);
    expect(unmapped).toEqual([]);
  });

  it("every mapping points at a real nutrient with weight 1 or 2", () => {
    const bad = Object.entries(map).flatMap(([symptomId, mappings]) =>
      mappings
        .filter((m) => !nutrientIds.has(m.nutrient_id) || (m.weight !== 1 && m.weight !== 2))
        .map((m) => `symptom ${symptomId} → ${m.nutrient_id} (w=${m.weight})`),
    );
    expect(bad).toEqual([]);
  });

  it("mapping keys match symptom ids (no orphan entries)", () => {
    const ids = new Set(symptomIds.map(String));
    expect(Object.keys(map).filter((key) => !ids.has(key))).toEqual([]);
  });

  it("declared stats match the real counts", () => {
    expect(seedData.stats.total_symptoms).toBe(seedData.symptoms.length);
    expect(seedData.stats.total_nutrients).toBe(seedData.nutrients.length);
    // A symptom without mappings never scores, so both counters must agree.
    expect(seedData.stats.symptoms_with_mappings).toBe(seedData.symptoms.length);
  });
});
