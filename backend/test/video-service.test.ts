import { describe, it, expect, beforeAll } from "vitest";
import { createDatabase } from "../src/db/client.js";
import type { Db } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { eq, sql } from "drizzle-orm";
import { assessmentSymptoms } from "../src/db/assessmentSchema.js";
import { videoSegments, videoSegmentSymptoms } from "../src/db/schema.js";
import { createVideoService, parseSegmentProductList } from "../src/services/videoService.js";
import { matchSymptom, normalizeSymptomText } from "../src/services/symptomMatcher.js";
import seedData from "../src/seed/assessment_seed_data.json";

/** Real 95-symptom vocabulary — accented Spanish, source of truth for `condition`. */
const seedSymptoms = seedData.symptoms as { id: number; name_es: string }[];

const JOINT_PAIN = 30; // "Dolor en las articulaciones, ..."
const BACK_PAIN = 29; // "Dolor de espalda"
const ANXIETY = 3; // "Ansiedad o tensión"
const ACNE = 1; // "Acné"

/**
 * Symptom ids actually referenced by the fixtures below. Inserting exactly
 * these keeps the FK meaningful without loading all 95 rows.
 */
const referencedSymptomIds = [ACNE, ANXIETY, 4, BACK_PAIN, JOINT_PAIN];
const seededSymptoms = seedSymptoms.filter((s) => referencedSymptomIds.includes(s.id));

/**
 * symptomMatcher + videoService.
 *
 * `matchSymptom` is pure and is fed the real seed vocabulary, so every
 * expectation is checked against accented Spanish (ñ/é/ó/í) rather than a
 * hand-rolled fixture. `videoService` runs against in-memory SQLite migrated
 * with the production DDL, mirroring test/guidance.test.ts.
 */
describe("matchSymptom", () => {
  it("matches the real vocabulary case-insensitively", () => {
    expect(matchSymptom("Dolor de espalda", seedSymptoms)?.id).toBe(BACK_PAIN);
    expect(matchSymptom("DOLOR DE ESPALDA", seedSymptoms)?.id).toBe(BACK_PAIN);
  });

  it("is accent-insensitive: unaccented input matches an accented name", () => {
    // Seed name carries an acute accent: "Ansiedad o tensión".
    expect(seedSymptoms.find((s) => s.id === ANXIETY)?.name_es).toBe("Ansiedad o tensión");
    expect(matchSymptom("ansiedad o tension", seedSymptoms)?.id).toBe(ANXIETY);
  });

  it("is case- AND accent-insensitive together", () => {
    expect(matchSymptom("AnSIEDAD o Tensión", seedSymptoms)?.id).toBe(ANXIETY);
  });

  it("matches an accented input against the accented name (Acné)", () => {
    expect(seedSymptoms.find((s) => s.id === ACNE)?.name_es).toBe("Acné");
    expect(matchSymptom("acné", seedSymptoms)?.id).toBe(ACNE);
    expect(matchSymptom("ACNÉ", seedSymptoms)?.id).toBe(ACNE);
    expect(matchSymptom("acne", seedSymptoms)?.id).toBe(ACNE);
  });

  it("matches by mutual substring when the input is a fragment", () => {
    const hit = matchSymptom("en las articulaciones", seedSymptoms);
    expect(hit?.id).toBe(JOINT_PAIN);
    expect(hit?.name_es).toContain("articulaciones");
  });

  it("matches when the input contains a whole symptom name", () => {
    expect(matchSymptom("dolor de espalda y rigidez matutina", seedSymptoms)?.id).toBe(BACK_PAIN);
  });

  it("collapses punctuation and extra whitespace before comparing", () => {
    expect(normalizeSymptomText("  ¡Dolores   de cabeza!  ")).toBe("dolores de cabeza");
    expect(normalizeSymptomText("Migrañas ñandú (y. más)")).toBe("migranas nandu y mas");
  });

  it("returns null for empty, whitespace-only or punctuation-only input", () => {
    expect(matchSymptom("", seedSymptoms)).toBeNull();
    expect(matchSymptom("   ", seedSymptoms)).toBeNull();
    expect(matchSymptom("!!!", seedSymptoms)).toBeNull();
  });

  it("returns null when nothing matches", () => {
    expect(matchSymptom("zzzz no existe", seedSymptoms)).toBeNull();
    expect(matchSymptom("vitamina d", seedSymptoms)).toBeNull();
  });

  it("returns null when the symptom list is empty", () => {
    expect(matchSymptom("acné", [])).toBeNull();
  });

  it("returns the original (un-normalized) symptom entry on a hit", () => {
    const hit = matchSymptom("acne", seedSymptoms);
    expect(hit).toEqual({ id: ACNE, name_es: "Acné" });
  });
});

describe("parseSegmentProductList", () => {
  it("parses the persisted JSON string array", () => {
    expect(parseSegmentProductList('["Cal Mag D Plus","Double X"]')).toEqual([
      "Cal Mag D Plus",
      "Double X",
    ]);
    expect(parseSegmentProductList("[]")).toEqual([]);
  });

  it("degrades null/corrupt/non-array payloads to [] (never throws)", () => {
    expect(parseSegmentProductList(null)).toEqual([]);
    expect(parseSegmentProductList(undefined)).toEqual([]);
    expect(parseSegmentProductList("no es json")).toEqual([]);
    expect(parseSegmentProductList('{"a":1}')).toEqual([]);
    expect(parseSegmentProductList('["a", 2]')).toEqual(["a", "2"]);
  });
});

describe("videoService", () => {
  let db: Db;

  beforeAll(async () => {
    db = createDatabase(":memory:");
    await migrate(db);
    // Real symptom rows so the video_segments → assessment_symptoms FK can be
    // exercised (client.ts turns foreign_keys ON).
    for (const s of seededSymptoms) {
      db.insert(assessmentSymptoms).values({ id: s.id, nameEs: s.name_es }).run();
    }
  });

  it("creates a video with status 'draft' by default and ISO-8601 timestamps", () => {
    const svc = createVideoService(db);
    const row = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "vid-1",
      url: "https://www.youtube.com/watch?v=vid-1",
      title: "Vitaminas y energía",
      durationS: 300,
    });
    expect(row.id).toBeGreaterThan(0);
    expect(row.speaker).toBe("Luis Collantes");
    expect(row.status).toBe("draft");
    expect(row.durationS).toBe(300);
    expect(row.licenseNote).toBeNull();
    expect(row.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(row.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("getVideoByYoutubeId returns the row, or null when absent", () => {
    const svc = createVideoService(db);
    svc.createVideo({ speaker: "Luis Collantes", youtubeId: "vid-2", url: "u2", title: "t2" });
    expect(svc.getVideoByYoutubeId("vid-2")?.title).toBe("t2");
    expect(svc.getVideoByYoutubeId("does-not-exist")).toBeNull();
  });

  it("enforces a unique youtubeId", () => {
    const svc = createVideoService(db);
    svc.createVideo({ speaker: "s", youtubeId: "dup", url: "u", title: "first" });
    expect(() =>
      svc.createVideo({ speaker: "s", youtubeId: "dup", url: "u", title: "second" }),
    ).toThrow();
  });

  it("T2: duplicate createVideo throws the raw UNIQUE constraint error from the driver", () => {
    // Contract for POST /videos (admin.ts): when the TOCTOU pre-check misses a
    // duplicate (a row inserted between getVideoByYoutubeId and createVideo),
    // this driver error is the signal the route must map to 409 with the same
    // body as the pre-check ("youtubeId already exists").
    //
    // The true mid-request race cannot be simulated deterministically from the
    // route level without mocking: better-sqlite3 is synchronous on one
    // connection and the handler section between the pre-check and the insert
    // contains no await, so nothing can interleave (Node is single-threaded).
    // Therefore we pin the raw error shape here — message + `code` — that the
    // route's catch keys on, instead of mocking the service.
    const svc = createVideoService(db);
    svc.createVideo({ speaker: "s", youtubeId: "t2-race-dup", url: "u", title: "first" });
    let thrown: unknown;
    try {
      svc.createVideo({ speaker: "s", youtubeId: "t2-race-dup", url: "u", title: "second" });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    const e = thrown as Error & { code?: string };
    expect(e.message).toContain("UNIQUE constraint failed");
    expect(String(e.code)).toMatch(/^SQLITE_CONSTRAINT/);
  });

  it("listVideos returns every video", () => {
    const svc = createVideoService(db);
    const before = svc.listVideos().length;
    const a = svc.createVideo({ speaker: "A", youtubeId: "list-a", url: "ua", title: "ta" });
    const b = svc.createVideo({ speaker: "B", youtubeId: "list-b", url: "ub", title: "tb" });
    const all = svc.listVideos();
    expect(all.length).toBe(before + 2);
    expect(all.map((v) => v.id)).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it("updateVideo patches fields and refreshes updatedAt", async () => {
    const svc = createVideoService(db);
    const row = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "upd-1",
      url: "u",
      title: "Original",
      status: "draft",
    });
    // Ensure the timestamp advances (ISO has ms precision; updates in the same
    // millisecond would otherwise produce an identical updatedAt).
    await new Promise((r) => setTimeout(r, 5));
    const patched = svc.updateVideo(row.id, {
      title: "Analizado",
      status: "analyzed",
      durationS: 120,
      licenseNote: "Permiso escrito del titular",
    });
    expect(patched?.title).toBe("Analizado");
    expect(patched?.status).toBe("analyzed");
    expect(patched?.durationS).toBe(120);
    expect(patched?.licenseNote).toBe("Permiso escrito del titular");
    expect(patched?.speaker).toBe("Luis Collantes"); // untouched field survives
    expect(patched?.youtubeId).toBe("upd-1");
    expect(patched?.updatedAt).not.toBe(row.updatedAt);
  });

  it("returns null when updating an absent video id", () => {
    expect(createVideoService(db).updateVideo(99999, { title: "x" })).toBeNull();
  });

  it("removeVideo deletes the row and reports absence for unknown ids", () => {
    const svc = createVideoService(db);
    const row = svc.createVideo({
      speaker: "s",
      youtubeId: "rm-video-1",
      url: "u",
      title: "t",
    });
    expect(svc.removeVideo(row.id)).toBe(true);
    expect(svc.getVideoByYoutubeId("rm-video-1")).toBeNull();
    expect(svc.removeVideo(99999)).toBe(false);
  });

  it("T3: removeVideo on a video with segments throws the raw FK constraint error", () => {
    // Contract for DELETE /videos/:id (admin.ts): the pre-count is the friendly
    // fast path, but a segment inserted between the count and removeVideo would
    // make removeVideo throw (foreign_keys is ON — see client.ts). The route's
    // catch keys on this exact message to re-emit the 409 "video has segments"
    // with a fresh count. As with T2, the mid-request race itself cannot be
    // simulated deterministically without mocking (synchronous,
    // single-connection service; the handler section has no await), so we pin
    // the raw error shape here instead of mocking the service.
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "s",
      youtubeId: "t3-fk-video",
      url: "u",
      title: "t",
    });
    svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "seg" });
    let thrown: unknown;
    try {
      svc.removeVideo(video.id);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain("FOREIGN KEY constraint failed");
    // The failed DELETE rolled back — the video survives.
    expect(svc.getVideoByYoutubeId("t3-fk-video")).not.toBeNull();
  });

  it("createSegment defaults enabled=0 and summary='' with ISO-8601 timestamps", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-1", url: "u", title: "t" });
    const seg = svc.createSegment({
      videoId: video.id,
      symptomIds: [BACK_PAIN],
      startS: 12,
      endS: 75,
      title: "Dolor de espalda",
    });
    expect(seg.id).toBeGreaterThan(0);
    expect(seg.videoId).toBe(video.id);
    // Derived from the join table: the symptom's normalized `name_es`.
    expect(seg.condition).toBe("Dolor de espalda");
    expect(seg.symptomIds).toEqual([BACK_PAIN]);
    expect(seg.startS).toBe(12);
    expect(seg.endS).toBe(75);
    expect(seg.enabled).toBe(0);
    expect(seg.summary).toBe("");
    expect(seg.clipYoutubeId).toBeNull();
    expect(seg.mentionedProducts).toBeNull();
    expect(seg.productReferences).toBeNull();
    expect(seg.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(seg.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("createSegment persists product fields as JSON strings (arrays stringified)", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-prod-1", url: "u", title: "t" });
    const plain = svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "T" });
    expect(plain.mentionedProducts).toBeNull();
    expect(plain.productReferences).toBeNull();

    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Con productos",
      mentionedProducts: ["Cal Mag D Plus", "Double X"],
      productReferences: ["110606", "121576"],
    });
    expect(seg.mentionedProducts).toBe(JSON.stringify(["Cal Mag D Plus", "Double X"]));
    expect(seg.productReferences).toBe(JSON.stringify(["110606", "121576"]));
    expect(parseSegmentProductList(seg.mentionedProducts)).toEqual(["Cal Mag D Plus", "Double X"]);
    expect(parseSegmentProductList(seg.productReferences)).toEqual(["110606", "121576"]);
  });

  it("updateSegment patches product fields from arrays or JSON strings", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-prod-2", url: "u", title: "t" });
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "T",
      mentionedProducts: ["Omega-3"],
      productReferences: ["126132"],
    });
    // Arrays are stringified on write; untouched fields survive.
    const byArray = svc.updateSegment(seg.id, { productReferences: [] });
    expect(parseSegmentProductList(byArray?.productReferences)).toEqual([]);
    expect(parseSegmentProductList(byArray?.mentionedProducts)).toEqual(["Omega-3"]);
    // JSON strings pass through as-is.
    const byString = svc.updateSegment(seg.id, {
      mentionedProducts: '["Doble X"]',
      productReferences: '["121576"]',
    });
    expect(parseSegmentProductList(byString?.mentionedProducts)).toEqual(["Doble X"]);
    expect(parseSegmentProductList(byString?.productReferences)).toEqual(["121576"]);
  });

  it("listEnabledSegmentCards parses product lists (empty when null or corrupt)", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-prod-3", url: "u", title: "t" });
    const withProducts = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 10,
      title: "Con productos",
      enabled: 1,
      mentionedProducts: ["Cal Mag D Plus"],
      productReferences: ["110606"],
    });
    const withoutProducts = svc.createSegment({
      videoId: video.id,
      startS: 10,
      endS: 20,
      title: "Sin productos",
      enabled: 1,
    });
    // A corrupt row degrades to an empty list instead of crashing the chat.
    const corrupt = svc.createSegment({
      videoId: video.id,
      startS: 20,
      endS: 30,
      title: "Corrupto",
      enabled: 1,
    });
    db.update(videoSegments)
      .set({ productReferences: "no es json" })
      .where(eq(videoSegments.id, corrupt.id))
      .run();

    const cards = svc.listEnabledSegmentCards().filter((c) => c.videoId === video.id);
    const byId = new Map(cards.map((c) => [c.id, c]));
    expect(byId.get(withProducts.id)?.mentionedProducts).toEqual(["Cal Mag D Plus"]);
    expect(byId.get(withProducts.id)?.productReferences).toEqual(["110606"]);
    expect(byId.get(withoutProducts.id)?.mentionedProducts).toEqual([]);
    expect(byId.get(withoutProducts.id)?.productReferences).toEqual([]);
    expect(byId.get(corrupt.id)?.mentionedProducts).toEqual([]);
    expect(byId.get(corrupt.id)?.productReferences).toEqual([]);
  });

  it("listSegments returns every segment; listEnabledSegments only enabled ones", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-2", url: "u", title: "t" });
    const off = svc.createSegment({
      videoId: video.id,
      symptomIds: [4],
      startS: 0,
      endS: 10,
      title: "Cansancio",
      summary: "todavía no aprobado",
    });
    const on = svc.createSegment({
      videoId: video.id,
      symptomIds: [ANXIETY],
      startS: 0,
      endS: 20,
      title: "Ansiedad",
      summary: "aprobado",
      enabled: 1,
    });
    expect(svc.listSegments().map((s) => s.id)).toEqual(
      expect.arrayContaining([off.id, on.id]),
    );
    const enabledRows = svc.listEnabledSegments();
    expect(enabledRows.map((s) => s.id)).toContain(on.id);
    expect(enabledRows.map((s) => s.id)).not.toContain(off.id);
    // The list reads derive `condition` from the join table, not the
    // deprecated column (see segment-multi-symptom T2).
    expect(enabledRows.find((s) => s.id === on.id)?.condition).toBe("Ansiedad o tensión");
    expect(svc.listSegments().find((s) => s.id === off.id)?.condition).toBe("Apatía");
  });

  it("updateSegment patches fields and refreshes updatedAt", async () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-3", url: "u", title: "t" });
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Sin condición",
    });
    await new Promise((r) => setTimeout(r, 5));
    const patched = svc.updateSegment(seg.id, {
      symptomIds: [JOINT_PAIN],
      startS: 5,
      endS: 40,
      title: "Dolor en las articulaciones",
      summary: "artritis y rigidez",
      clipYoutubeId: "clip-abc",
      enabled: 1,
    });
    // Derived condition = the symptom's normalized name (join table).
    expect(patched?.condition).toBe(
      "Dolor en las articulaciones, enfermedades inflamatorias (por ejemplo artritis) o rigidez",
    );
    expect(patched?.symptomIds).toEqual([JOINT_PAIN]);
    expect(patched?.startS).toBe(5);
    expect(patched?.endS).toBe(40);
    expect(patched?.summary).toBe("artritis y rigidez");
    expect(patched?.clipYoutubeId).toBe("clip-abc");
    expect(patched?.enabled).toBe(1);
    expect(patched?.videoId).toBe(video.id); // untouched field survives
    expect(patched?.updatedAt).not.toBe(seg.updatedAt);
  });

  it("returns null when updating an absent segment id", () => {
    expect(createVideoService(db).updateSegment(99999, { title: "x" })).toBeNull();
  });

  it("removeSegment deletes the row and reports absence for unknown ids", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "seg-4", url: "u", title: "t" });
    const seg = svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "t" });
    expect(svc.removeSegment(seg.id)).toBe(true);
    expect(svc.listSegments().some((s) => s.id === seg.id)).toBe(false);
    expect(svc.removeSegment(99999)).toBe(false);
  });

  // admin-video-analyze fix M1: re-analysis replaces every segment, so the
  // swap must be atomic — otherwise a mid-batch failure (after the deletes,
  // before the creates) permanently loses the video's segments.
  it("replaceSegments swaps old rows for new ones in one call", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "rep-1", url: "u", title: "t" });
    svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "old" });

    const created = svc.replaceSegments(video.id, [
      { startS: 0, endS: 20, title: "new", summary: "s" },
    ]);

    expect(created).toHaveLength(1);
    const rows = svc.listSegments().filter((s) => s.videoId === video.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe("new");
  });

  it("replaceSegments rolls back everything when one row fails mid-swap (M1)", () => {
    const svc = createVideoService(db);
    const video = svc.createVideo({ speaker: "Luis", youtubeId: "rep-2", url: "u", title: "t" });
    const oldA = svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "old a" });
    const oldB = svc.createSegment({ videoId: video.id, startS: 10, endS: 20, title: "old b" });

    expect(() =>
      svc.replaceSegments(video.id, [
        { startS: 0, endS: 10, title: "ok", summary: "" },
        // Violates title NOT NULL at the driver → mid-swap failure.
        { startS: 10, endS: 20, title: null as unknown as string, summary: "" },
      ]),
    ).toThrow();

    const after = svc.listSegments().filter((s) => s.videoId === video.id);
    expect(after.map((s) => s.id).sort((x, y) => x - y)).toEqual(
      [oldA.id, oldB.id].sort((x, y) => x - y),
    );
  });
});

/**
 * segment-multi-symptom (T2, S2/S3): `video_segment_symptoms` is the single
 * source of truth of a segment's condition. Every test asserts the observable
 * effects of the rule it covers — the derived read (`symptomIds` ordered +
 * `condition` joined with " / "), the `source` stored per pair, and the
 * deprecated `video_segments.condition`/`symptom_id` columns staying NULL.
 */
describe("videoService — segment-multi-symptom (T2)", () => {
  let db: Db;

  beforeAll(async () => {
    db = createDatabase(":memory:");
    await migrate(db);
    // Real symptom rows so the join-table FK can be exercised (client.ts
    // turns foreign_keys ON) and the derived names come from real `name_es`.
    for (const s of seededSymptoms) {
      db.insert(assessmentSymptoms).values({ id: s.id, nameEs: s.name_es }).run();
    }
  });

  /** Join rows of one segment, in rowid (= insertion) order. */
  const joinRows = (segmentId: number) =>
    db
      .select()
      .from(videoSegmentSymptoms)
      .where(eq(videoSegmentSymptoms.segmentId, segmentId))
      .orderBy(sql`video_segment_symptoms.rowid`)
      .all();

  /** Join rows of every segment of a video (id + symptom + source). */
  const videoPairs = (videoId: number) =>
    db
      .select({
        segmentId: videoSegmentSymptoms.segmentId,
        symptomId: videoSegmentSymptoms.symptomId,
        source: videoSegmentSymptoms.source,
      })
      .from(videoSegmentSymptoms)
      .innerJoin(videoSegments, eq(videoSegmentSymptoms.segmentId, videoSegments.id))
      .where(eq(videoSegments.videoId, videoId))
      .orderBy(sql`video_segment_symptoms.rowid`)
      .all();

  const makeVideo = (youtubeId: string) =>
    createVideoService(db).createVideo({
      speaker: "Luis",
      youtubeId,
      url: "u",
      title: "t",
    });

  it("createSegment writes join rows (source manual) and never the deprecated columns", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-create-1");
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Multi",
      symptomIds: [BACK_PAIN, ANXIETY],
    });

    // Raw row: the deprecated columns are never written.
    const raw = db.select().from(videoSegments).where(eq(videoSegments.id, seg.id)).get()!;
    expect(raw.condition).toBeNull();
    expect(raw.symptomId).toBeNull();

    // Join rows carry the set, in sent order, all assigned by the admin form.
    const pairs = joinRows(seg.id);
    expect(pairs.map((p) => p.symptomId)).toEqual([BACK_PAIN, ANXIETY]);
    expect(pairs.map((p) => p.source)).toEqual(["manual", "manual"]);

    // Derived read: ordered symptomIds + condition joined with " / ".
    expect(seg.symptomIds).toEqual([BACK_PAIN, ANXIETY]);
    expect(seg.condition).toBe("Dolor de espalda / Ansiedad o tensión");
  });

  it("createSegment without symptomIds → no join rows and derived condition null", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-create-2");
    const seg = svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "Sin" });
    expect(joinRows(seg.id)).toEqual([]);
    expect(seg.symptomIds).toEqual([]);
    expect(seg.condition).toBeNull();
  });

  it("createSegment deduplicates repeated symptom ids (first occurrence wins, one row per id)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-create-3");
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 10,
      title: "Duplicados",
      symptomIds: [ANXIETY, ANXIETY, BACK_PAIN],
    });
    // The PK (segment_id, symptom_id) makes a repeated pair impossible, so
    // the service dedupes instead of letting the driver throw a UNIQUE error.
    expect(seg.symptomIds).toEqual([ANXIETY, BACK_PAIN]);
    expect(joinRows(seg.id).map((p) => p.symptomId)).toEqual([ANXIETY, BACK_PAIN]);
    expect(seg.condition).toBe("Ansiedad o tensión / Dolor de espalda");
  });

  it("updateSegment with symptomIds REPLACES the set and rewrites every row as source manual", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-upd-1");
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Set inicial",
      symptomIds: [ANXIETY],
      symptomSource: "pipeline",
    });
    expect(joinRows(seg.id).map((p) => p.source)).toEqual(["pipeline"]);

    const patched = svc.updateSegment(seg.id, { symptomIds: [ANXIETY, JOINT_PAIN] });
    expect(patched?.symptomIds).toEqual([ANXIETY, JOINT_PAIN]);
    // Replacement, not merge: the previously pipeline pair comes back as
    // manual (the sent set replaces the previous one wholesale).
    expect(joinRows(seg.id).map((p) => [p.symptomId, p.source])).toEqual([
      [ANXIETY, "manual"],
      [JOINT_PAIN, "manual"],
    ]);
    expect(patched?.condition).toBe(
      "Ansiedad o tensión / Dolor en las articulaciones, enfermedades inflamatorias (por ejemplo artritis) o rigidez",
    );
  });

  it("updateSegment with symptomIds: [] clears the condition (rows deleted, derived null)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-upd-2");
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "A borrar",
      symptomIds: [ANXIETY, BACK_PAIN],
    });
    const patched = svc.updateSegment(seg.id, { symptomIds: [] });
    expect(joinRows(seg.id)).toEqual([]);
    expect(patched?.symptomIds).toEqual([]);
    expect(patched?.condition).toBeNull();
  });

  it("updateSegment without symptomIds leaves the symptom set untouched", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-upd-3");
    const seg = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Original",
      symptomIds: [ANXIETY],
    });
    const patched = svc.updateSegment(seg.id, { title: "Renombrado", summary: "s" });
    expect(patched?.symptomIds).toEqual([ANXIETY]);
    expect(patched?.condition).toBe("Ansiedad o tensión");
    expect(joinRows(seg.id).map((p) => p.source)).toEqual(["manual"]);
  });

  it("listSegments and listEnabledSegmentCards expose ordered symptomIds + derived condition (no singular symptomId)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-list-1");
    const off = svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 10,
      title: "Off",
      symptomIds: [BACK_PAIN, JOINT_PAIN],
    });
    const on = svc.createSegment({
      videoId: video.id,
      startS: 10,
      endS: 20,
      title: "On",
      symptomIds: [ANXIETY],
      enabled: 1,
    });

    const fromList = svc.listSegments().find((s) => s.id === off.id)!;
    expect(fromList.symptomIds).toEqual([BACK_PAIN, JOINT_PAIN]);
    expect(fromList.condition).toBe(
      "Dolor de espalda / Dolor en las articulaciones, enfermedades inflamatorias (por ejemplo artritis) o rigidez",
    );
    expect(fromList).not.toHaveProperty("symptomId");

    const cards = svc.listEnabledSegmentCards();
    const card = cards.find((c) => c.id === on.id)!;
    expect(card.symptomIds).toEqual([ANXIETY]);
    expect(card.condition).toBe("Ansiedad o tensión");
    expect(card).not.toHaveProperty("symptomId");
    expect(cards.map((c) => c.id)).not.toContain(off.id);
  });

  it("replaceSegments re-attaches each manual pair to the NEW segment with the greatest range overlap", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-1");
    // Manual pair on [0,30). The swap produces [0,10) (10s overlap) and
    // [10,40) (20s overlap) → the greatest overlap wins.
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "old",
      symptomIds: [BACK_PAIN],
    });

    const created = svc.replaceSegments(video.id, [
      { startS: 0, endS: 10, title: "a", summary: "" },
      { startS: 10, endS: 40, title: "b", summary: "" },
    ]);
    const a = created.find((s) => s.title === "a")!;
    const b = created.find((s) => s.title === "b")!;

    expect(joinRows(a.id)).toEqual([]);
    expect(b.symptomIds).toEqual([BACK_PAIN]);
    expect(joinRows(b.id).map((p) => [p.symptomId, p.source])).toEqual([[BACK_PAIN, "manual"]]);
    expect(b.condition).toBe("Dolor de espalda");
  });

  it("replaceSegments discards a manual pair with no overlap and the empty target takes the pipeline symptom", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-2");
    // Manual pair at [100,120): the new rows live at [0,30) → no overlap.
    svc.createSegment({
      videoId: video.id,
      startS: 100,
      endS: 120,
      title: "old",
      symptomIds: [ANXIETY],
    });

    const created = svc.replaceSegments(video.id, [
      {
        startS: 0,
        endS: 30,
        title: "new",
        summary: "",
        symptomIds: [BACK_PAIN],
        symptomSource: "pipeline",
      },
    ]);

    // Discarded: no manual pair survives anywhere on the video…
    expect(videoPairs(video.id).filter((p) => p.source === "manual")).toEqual([]);
    // …and the new segment, having ended up empty, takes the pipeline's own
    // symptom (S3: the pipeline contributes only when no manual symptom landed).
    expect(created).toHaveLength(1);
    expect(created[0]!.symptomIds).toEqual([BACK_PAIN]);
    expect(videoPairs(video.id)).toEqual([
      { segmentId: created[0]!.id, symptomId: BACK_PAIN, source: "pipeline" },
    ]);
  });

  it("replaceSegments skips the pipeline symptom when the target kept a manual one (S3)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-3");
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "old",
      symptomIds: [ANXIETY],
    });

    const created = svc.replaceSegments(video.id, [
      {
        startS: 0,
        endS: 30,
        title: "new",
        summary: "",
        symptomIds: [BACK_PAIN],
        symptomSource: "pipeline",
      },
    ]);

    expect(created).toHaveLength(1);
    expect(created[0]!.symptomIds).toEqual([ANXIETY]);
    expect(videoPairs(video.id)).toEqual([
      { segmentId: created[0]!.id, symptomId: ANXIETY, source: "manual" },
    ]);
  });

  it("replaceSegments breaks an overlap TIE in favour of the first new segment (deterministic)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-4");
    // Manual pair [0,20): both new rows overlap by exactly 10s → the first
    // created row wins (strictly-greater comparison keeps the earliest).
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 20,
      title: "old",
      symptomIds: [BACK_PAIN],
    });

    const created = svc.replaceSegments(video.id, [
      { startS: 0, endS: 10, title: "a", summary: "" },
      { startS: 10, endS: 20, title: "b", summary: "" },
    ]);
    const a = created.find((s) => s.title === "a")!;
    const b = created.find((s) => s.title === "b")!;
    expect(a.symptomIds).toEqual([BACK_PAIN]);
    expect(b.symptomIds).toEqual([]);
  });

  it("replaceSegments keeps every manual pair on its OWN greatest-overlap target (two pairs, two targets)", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-5");
    // Two old segments, each with its own manual symptom.
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 10,
      title: "old a",
      symptomIds: [BACK_PAIN],
    });
    svc.createSegment({
      videoId: video.id,
      startS: 50,
      endS: 70,
      title: "old b",
      symptomIds: [ANXIETY],
    });

    const created = svc.replaceSegments(video.id, [
      { startS: 0, endS: 20, title: "new a", summary: "" }, // overlaps old a only
      { startS: 40, endS: 80, title: "new b", summary: "" }, // overlaps old b only
    ]);
    const newA = created.find((s) => s.title === "new a")!;
    const newB = created.find((s) => s.title === "new b")!;
    expect(newA.symptomIds).toEqual([BACK_PAIN]);
    expect(newB.symptomIds).toEqual([ANXIETY]);
    expect(videoPairs(video.id)).toEqual([
      { segmentId: newA.id, symptomId: BACK_PAIN, source: "manual" },
      { segmentId: newB.id, symptomId: ANXIETY, source: "manual" },
    ]);
  });

  it("replaceSegments treats ranges as half-open [start, end): touching edges do NOT overlap", () => {
    const svc = createVideoService(db);
    const video = makeVideo("ms-rep-6");
    // Old [0,10) vs new [10,30): they touch at 10 but share no second →
    // overlap = 0 → the manual pair is discarded, not attached.
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 10,
      title: "old",
      symptomIds: [BACK_PAIN],
    });
    const created = svc.replaceSegments(video.id, [
      { startS: 10, endS: 30, title: "new", summary: "" },
    ]);
    expect(videoPairs(video.id)).toEqual([]);
    expect(created[0]!.symptomIds).toEqual([]);
    expect(created[0]!.condition).toBeNull();
  });
});
