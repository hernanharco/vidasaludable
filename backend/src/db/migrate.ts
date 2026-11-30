import { createDatabase } from "./client.js";
import { DDL } from "./ddl.js";

/**
 * Creates the SQLite tables. Idempotent (`IF NOT EXISTS`), never drops or
 * alters existing tables — matches the design's "No migration" dev strategy.
 * The DDL mirrors the portable Drizzle schema in src/db/schema.ts.
 */
export async function migrate(db: ReturnType<typeof createDatabase>): Promise<void> {
  // Use execMany for multiple statements in better-sqlite3
  const statements = DDL.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    db.$client.exec(stmt + ';');
  }

  // ALTER TABLE for existing databases — add referrer_id columns if missing
  const alterStatements = [
    `ALTER TABLE customers ADD COLUMN referrer_id INTEGER REFERENCES referrers(id)`,
    `ALTER TABLE assessments ADD COLUMN referrer_id INTEGER REFERENCES referrers(id)`,
    // Legacy dev DBs from old drizzle-kit pushes predate the DDL shape
    // (assessmentSchema follows migrate.ts DDL: score, no matched_weight/ratio).
    `ALTER TABLE assessment_results ADD COLUMN score REAL`,
    // T5 — video segment product fields (JSON string arrays). Existing DBs
    // predate the columns; the CREATE TABLE above covers fresh files.
    `ALTER TABLE video_segments ADD COLUMN mentioned_products TEXT`,
    `ALTER TABLE video_segments ADD COLUMN product_references TEXT`,
    // intake-health-data — optional body data + health block on the profile.
    `ALTER TABLE customer_profile ADD COLUMN weight REAL`,
    `ALTER TABLE customer_profile ADD COLUMN height REAL`,
    `ALTER TABLE customer_profile ADD COLUMN conditions TEXT`,
    `ALTER TABLE customer_profile ADD COLUMN allergies TEXT`,
    // admin-video-analyze — server-side analysis lifecycle on videos.
    `ALTER TABLE videos ADD COLUMN analysis_state TEXT`,
    `ALTER TABLE videos ADD COLUMN analysis_error TEXT`,
    // multi-conversation T1 — sidebar title (nullable) + activity stamp.
    `ALTER TABLE conversations ADD COLUMN title TEXT`,
    // `updated_at` deliberately uses a CONSTANT default: SQLite rejects a
    // non-constant default (CURRENT_TIMESTAMP) in ADD COLUMN when the table
    // already has rows — "Cannot add a column with non-constant default" —
    // which is exactly the production case, and the try/catch above would
    // silently drop the column, breaking every list query. The '' sentinel is
    // replaced by created_at in the backfill below; the schema marks the
    // column NOT NULL (the DDL default covers fresh databases, where this
    // ALTER fails harmlessly as a duplicate column).
    `ALTER TABLE conversations ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`,
  ];
  for (const stmt of alterStatements) {
    try {
      db.$client.exec(stmt);
    } catch {
      // Column already exists — ignore
    }
  }
  // Backfill score from the legacy ratio column (old-shape files only; new
  // files have no `ratio` column and this fails harmlessly).
  try {
    db.$client.exec(`UPDATE assessment_results SET score = ratio WHERE score IS NULL`);
  } catch {
    // New-shape database — ignore
  }

  // multi-conversation T1 — replace the '' ADD COLUMN sentinel with the
  // conversation's created_at (pre-T1 rows). No-op on fresh databases (DDL
  // default) and on rows the service already stamped. The NULL branch covers
  // a legacy file that got a nullable column from an older ALTER attempt.
  try {
    db.$client.exec(
      `UPDATE conversations SET updated_at = created_at WHERE updated_at IS NULL OR updated_at = ''`,
    );
  } catch {
    // conversations table without the column (never via the DDL above) — ignore
  }

  // segment-multi-symptom T1 (S2,S3) — seed the join table from the legacy
  // single `symptom_id` column so existing segments keep their condition.
  // INSERT OR IGNORE keeps this idempotent: re-running migrate (every boot)
  // must never duplicate a (segment, symptom) pair.
  try {
    db.$client.exec(
      `INSERT OR IGNORE INTO video_segment_symptoms (segment_id, symptom_id, source)
       SELECT id, symptom_id, 'pipeline' FROM video_segments WHERE symptom_id IS NOT NULL`,
    );
  } catch {
    // Pre-join-table database without `symptom_id` — nothing to seed.
  }

  // Legacy NOT NULL columns absent from the DDL — drop them AFTER the backfill
  // so DDL-shaped inserts (assessment_id, nutrient_id, score, status) succeed
  // on old files (drops are no-ops on new-shape databases).
  const legacyDropStatements = [
    `ALTER TABLE assessment_results DROP COLUMN matched_weight`,
    `ALTER TABLE assessment_results DROP COLUMN max_weight`,
    `ALTER TABLE assessment_results DROP COLUMN ratio`,
  ];
  for (const stmt of legacyDropStatements) {
    try {
      db.$client.exec(stmt);
    } catch {
      // Column already absent — ignore
    }
  }
}

/** Convenience: create the default dev database at ./data/dev.sqlite. */
export async function migrateDefault(): Promise<void> {
  const db = createDatabase(process.env.SQLITE_PATH ?? "./data/dev.sqlite");
  await migrate(db);
  db.$client.close();
}

// Allow `tsx src/db/migrate.ts` to run directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  migrateDefault()
    .then(() => console.log("migrate: tables ready"))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}