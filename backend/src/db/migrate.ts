import { createDatabase } from "./client.js";

const DDL = `
CREATE TABLE IF NOT EXISTS referrers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS referrers_code_unique ON referrers (code);
CREATE INDEX IF NOT EXISTS referrers_active_idx ON referrers (active);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  referrer_phone TEXT,
  referrer_id INTEGER REFERENCES referrers(id),
  consent_version INTEGER NOT NULL,
  consent_timestamp TEXT NOT NULL,
  registered_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_email_unique ON customers (email);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_unique ON customers (phone);
CREATE INDEX IF NOT EXISTS customers_referrer_phone_idx ON customers (referrer_phone);

-- T1 chat-intake: the 5-step chat questionnaire, 1:1 with customers
-- (customer_id is the PRIMARY KEY, so exactly one row per customer).
CREATE TABLE IF NOT EXISTS customer_profile (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
  sex TEXT,
  age INTEGER,
  goal TEXT,
  diet TEXT,
  activity TEXT,
  sleep TEXT,
  stress TEXT,
  open_note TEXT,
  weight REAL,
  height REAL,
  conditions TEXT,
  allergies TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- advisor-summary T1: the AI executive summary per customer, generated on
-- demand by the advisor. 1:1 with customers (customer_id is the PRIMARY KEY);
-- regeneration REPLACES the previous row (content/model/generated_at).
CREATE TABLE IF NOT EXISTS customer_summaries (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
  content TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  reference TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  size TEXT NOT NULL,
  price REAL NOT NULL,
  benefits TEXT NOT NULL,
  dosage TEXT NOT NULL,
  ingredients TEXT NOT NULL,
  disclaimer TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS products_category_idx ON products (category);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  product_reference TEXT NOT NULL REFERENCES products(reference),
  qty INTEGER NOT NULL DEFAULT 1,
  purchased_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS purchases_customer_id_idx ON purchases (customer_id);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  title TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS conversations_customer_id_idx ON conversations (customer_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS messages_conversation_id_idx ON messages (conversation_id);

-- agent-persona-memory T2: long-term per-customer chat memory (one row per
-- customer. up_to_count is the message-count cursor of source_conversation_id
-- that drives the every-8-messages summarization trigger).
CREATE TABLE IF NOT EXISTS customer_memories (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
  content TEXT NOT NULL,
  source_conversation_id INTEGER REFERENCES conversations(id),
  up_to_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  symptom TEXT NOT NULL,
  product_references TEXT NOT NULL,
  rationale TEXT NOT NULL,
  consent_version INTEGER NOT NULL,
  guard_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS recommendations_customer_id_idx ON recommendations (customer_id);
CREATE INDEX IF NOT EXISTS recommendations_created_at_idx ON recommendations (created_at);

CREATE TABLE IF NOT EXISTS guidance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  product_references TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS guidance_enabled_idx ON guidance (enabled);

CREATE TABLE IF NOT EXISTS assessment_symptoms (
  id INTEGER PRIMARY KEY,
  name_es TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_symptoms_name_idx ON assessment_symptoms (name_es);

CREATE TABLE IF NOT EXISTS assessment_nutrients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assessment_nutrients_type_idx ON assessment_nutrients (type);

CREATE TABLE IF NOT EXISTS assessment_symptom_nutrients (
  symptom_id INTEGER NOT NULL REFERENCES assessment_symptoms(id),
  nutrient_id TEXT NOT NULL REFERENCES assessment_nutrients(id),
  weight INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS assessment_sn_symptom_idx ON assessment_symptom_nutrients (symptom_id);
CREATE INDEX IF NOT EXISTS assessment_sn_nutrient_idx ON assessment_symptom_nutrients (nutrient_id);

CREATE TABLE IF NOT EXISTS assessments (
  id TEXT PRIMARY KEY,
  patient_name TEXT NOT NULL,
  patient_sex TEXT NOT NULL,
  patient_age INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  referrer_id INTEGER REFERENCES referrers(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS assessments_status_idx ON assessments (status);
CREATE INDEX IF NOT EXISTS assessments_created_at_idx ON assessments (created_at);

CREATE TABLE IF NOT EXISTS assessment_responses (
  assessment_id TEXT NOT NULL REFERENCES assessments(id),
  symptom_id INTEGER NOT NULL REFERENCES assessment_symptoms(id),
  answered INTEGER NOT NULL,
  PRIMARY KEY (assessment_id, symptom_id)
);

CREATE TABLE IF NOT EXISTS assessment_results (
  assessment_id TEXT NOT NULL REFERENCES assessments(id),
  nutrient_id TEXT NOT NULL REFERENCES assessment_nutrients(id),
  score REAL NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (assessment_id, nutrient_id)
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  speaker TEXT NOT NULL,
  youtube_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  duration_s INTEGER,
  status TEXT NOT NULL DEFAULT 'draft',
  license_note TEXT,
  analysis_state TEXT,
  analysis_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS videos_youtube_id_unique ON videos (youtube_id);

CREATE TABLE IF NOT EXISTS video_segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id INTEGER NOT NULL REFERENCES videos(id),
  condition TEXT,
  symptom_id INTEGER REFERENCES assessment_symptoms(id),
  start_s INTEGER NOT NULL,
  end_s INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  clip_youtube_id TEXT,
  mentioned_products TEXT,
  product_references TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS video_segments_enabled_idx ON video_segments (enabled);
CREATE INDEX IF NOT EXISTS video_segments_condition_idx ON video_segments (condition);
-- R3-002: segment lookups by video (assistant cards, admin lists, the DELETE
-- FK pre-check) had no index and scanned the whole table.
CREATE INDEX IF NOT EXISTS video_segments_video_id_idx ON video_segments (video_id);

-- segment-multi-symptom (S2): a segment may be conditioned on N assessment
-- symptoms, all equivalent triggers. This join table is the SINGLE source of
-- truth for a segment's condition. The legacy condition and symptom_id
-- columns on video_segments are DEPRECATED (kept to avoid a SQLite table
-- rebuild) and are no longer written or read by any code path.
-- source records who assigned the row: 'manual' (admin UI) or 'pipeline'
-- (analyzer). Manual rows survive a re-analysis (S3) while the pipeline only adds
-- its own to a segment that has none.
CREATE TABLE IF NOT EXISTS video_segment_symptoms (
  segment_id INTEGER NOT NULL REFERENCES video_segments(id) ON DELETE CASCADE,
  symptom_id INTEGER NOT NULL REFERENCES assessment_symptoms(id),
  source TEXT NOT NULL,
  PRIMARY KEY (segment_id, symptom_id)
);
CREATE INDEX IF NOT EXISTS video_segment_symptoms_symptom_idx
  ON video_segment_symptoms (symptom_id);

-- tamizaje-images T1 (S1): optional, never-blocking body-metrics record
-- (Tanita/RENPHO report measured in person). REAL columns are nullable —
-- a partial record is valid ("registro parcial es válido"). One row per
-- (customer_id, measured_at): the unique key is what the admin/assistant
-- POST upserts on. CREATE TABLE IF NOT EXISTS only — these tables are NEW
-- in every database, so no ALTER/ADD COLUMN is ever needed (avoids the
-- SQLite "Cannot add a column with non-constant default" pitfall on
-- non-empty tables).
CREATE TABLE IF NOT EXISTS body_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  measured_at TEXT NOT NULL,
  weight_kg REAL,
  bmi REAL,
  body_fat_pct REAL,
  fat_mass_kg REAL,
  subcutaneous_fat_pct REAL,
  visceral_fat REAL,
  muscle_pct REAL,
  muscle_mass_kg REAL,
  skeletal_muscle_pct REAL,
  skeletal_muscle_mass_kg REAL,
  bone_pct REAL,
  bone_mass_kg REAL,
  fat_free_mass_kg REAL,
  metabolic_age REAL,
  bmr_kcal REAL,
  water_pct REAL,
  protein_pct REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS body_metrics_customer_id_idx ON body_metrics (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS body_metrics_customer_measured_unique ON body_metrics (customer_id, measured_at);

-- tamizaje-images T1 (S2): per-customer Cloudinary image history. Only the
-- Cloudinary references live here — never the binaries (design constraint).
-- kind (tamizaje|evolucion|otro) and uploaded_by (customer|admin) are
-- validated/set at the route layer, matching how videos.status is handled.
CREATE TABLE IF NOT EXISTS customer_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL,
  cloudinary_public_id TEXT NOT NULL,
  cloudinary_secure_url TEXT NOT NULL,
  taken_at TEXT,
  uploaded_by TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS customer_images_customer_id_idx ON customer_images (customer_id);

-- tamizaje-images T1 (S3): screening appointment requests from the landing
-- form (customer_id NULL), the chat and the CRM. status defaults to
-- 'pendiente' and is moved by PATCH /admin/appointments/:id.
CREATE TABLE IF NOT EXISTS appointment_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER REFERENCES customers(id),
  name TEXT,
  phone TEXT,
  email TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS appointment_requests_customer_id_idx ON appointment_requests (customer_id);
`;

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