import { describe, it, expect } from "vitest";
import { createDatabase } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";

/**
 * segment-multi-symptom T1 (S2,S3) — the join table is the single source of
 * truth for a segment's condition, and existing rows must not lose it:
 *
 * - a fresh database gets `video_segment_symptoms` with its index;
 * - a database that already has segments keeps their condition, seeded from
 *   the legacy `symptom_id` column with `source = 'pipeline'`;
 * - migrate runs on every boot, so re-running it must never duplicate a pair
 *   (the primary key would reject it, and INSERT OR IGNORE keeps the run green).
 */
describe("migrate DDL — video_segment_symptoms (segment-multi-symptom)", () => {
  const count = (db: ReturnType<typeof createDatabase>) =>
    (db.$client.prepare("SELECT COUNT(*) AS c FROM video_segment_symptoms").get() as { c: number })
      .c;

  it("creates the join table and its symptom index", async () => {
    const db = createDatabase(":memory:");
    await migrate(db);
    const tables = db.$client
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'video_segment_symptoms'")
      .all() as Array<{ name: string }>;
    expect(tables).toHaveLength(1);
    const indexes = db.$client
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'video_segment_symptoms_symptom_idx'")
      .all() as Array<{ name: string }>;
    expect(indexes).toHaveLength(1);
  });

  it("seeds source='pipeline' from the legacy symptom_id and stays idempotent", async () => {
    const db = createDatabase(":memory:");
    await migrate(db);

    // Vocabulary row + video + a legacy segment carrying only `symptom_id`.
    db.$client.prepare("INSERT INTO assessment_symptoms (id, name_es) VALUES (3, 'Ansiedad o tensión')").run();
    db.$client
      .prepare("INSERT INTO videos (speaker, youtube_id, url, title) VALUES ('Luis', 'abc123', 'https://youtu.be/abc123', 'V')")
      .run();
    const videoId = (db.$client.prepare("SELECT id FROM videos").get() as { id: number }).id;
    db.$client
      .prepare(
        "INSERT INTO video_segments (video_id, symptom_id, start_s, end_s, title) VALUES (?, 3, 0, 60, 't')",
      )
      .run(videoId);
    expect(count(db)).toBe(0);

    await migrate(db); // the backfill lives in the idempotent part of migrate
    expect(count(db)).toBe(1);
    const row = db.$client
      .prepare("SELECT segment_id, symptom_id, source FROM video_segment_symptoms")
      .get() as { segment_id: number; symptom_id: number; source: string };
    expect(row.symptom_id).toBe(3);
    expect(row.source).toBe("pipeline");

    // Second run must not duplicate the pair (nor throw on the primary key).
    await migrate(db);
    expect(count(db)).toBe(1);
  });
});
