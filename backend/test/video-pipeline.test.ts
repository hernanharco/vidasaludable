import { describe, it, expect, vi } from "vitest";
import { eq } from "drizzle-orm";
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createDatabase } from "../src/db/client.js";
import type { Db } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { assessmentSymptoms } from "../src/db/assessmentSchema.js";
import { products, videoSegments, videoSegmentSymptoms } from "../src/db/schema.js";
import { createVideoService } from "../src/services/videoService.js";
import type { GeminiClient } from "../src/agent/gemini.js";
import seedData from "../src/seed/assessment_seed_data.json";
import {
  parseVideoId,
  parseJson3Transcript,
  parsePanelTranscript,
  parseGeminiSegments,
  parseGeminiSegmentsResult,
} from "../src/tools/parsers.js";
import {
  buildFfmpegArgs,
  classifyYtdlpFailure,
  createFfmpegClient,
  createYtdlpClient,
  createYtdlpPreflight,
  type CommandRunner,
  type YtdlpClient,
} from "../src/tools/media.js";
import {
  analyzeVideo,
  buildAnalyzeSystemPrompt,
  cutVideo,
  geminiAnalysisFailure,
  runCli,
} from "../src/tools/videoPipeline.js";

/** Real 96-symptom vocabulary — accented Spanish, source of truth for `condition`. */
const seedSymptoms = seedData.symptoms as { id: number; name_es: string }[];

const ANXIETY = 3; // "Ansiedad o tensión"
const BACK_PAIN = 29; // "Dolor de espalda"

const YOUTUBE_URL = "https://www.youtube.com/watch?v=0RYeUT3Yl0Q";

/**
 * Small realistic YouTube json3 subtitle fixture: two real cues + one cue
 * whose segs only carry the line-break separator (must be skipped) + one
 * empty whitespace cue + one event without segs (window marker).
 */
const json3Fixture = {
  wireMagic: "pb3",
  events: [
    {
      tStartMs: 0,
      dDurationMs: 1500,
      segs: [{ utf8: "Hola, bienvenidos " }, { utf8: "al canal." }],
    },
    { tStartMs: 1500, dDurationMs: 400, segs: [{ utf8: "\n" }] },
    {
      tStartMs: 1900,
      dDurationMs: 2300,
      segs: [{ utf8: "Hoy hablamos de la vitamina C." }],
    },
    { tStartMs: 4200, dDurationMs: 100, segs: [{ utf8: "   " }] },
    { tStartMs: 4300, dDurationMs: 2000 },
    {
      tStartMs: 6300,
      dDurationMs: 1800,
      segs: [{ utf8: "Eso es todo, " }, { utf8: "gracias." }],
    },
  ],
};

/** Fake Gemini client. `capture` records the prompts the analyzer sent. */
function fakeGemini(
  reply: string,
  capture?: { systemPrompt?: string; userMessage?: string; maxOutputTokens?: number },
): GeminiClient {
  return {
    isConfigured: () => true,
    async generate(input) {
      if (capture) {
        capture.systemPrompt = input.systemPrompt;
        capture.userMessage = input.messages[0]?.content ?? "";
        capture.maxOutputTokens = input.maxOutputTokens;
      }
      return reply;
    },
  };
}

/** Fake yt-dlp client — never spawns a process, never touches the network. */
function fakeYtdlp(overrides: Partial<YtdlpClient> = {}): YtdlpClient {
  return {
    getVersion: async () => "2024.01.01",
    getMetadata: async () => ({
      id: "0RYeUT3Yl0Q",
      title: "Vitaminas y energía",
      durationS: 120,
      speaker: "Luis Collantes",
    }),
    getTranscript: async () => json3Fixture,
    downloadVideo: async () => undefined,
    ...overrides,
  };
}

/** Fake ffmpeg client — records cut invocations, never spawns a process. */
function fakeFfmpeg(cuts: Array<{ input: string; output: string; startS: number; endS: number }>) {
  return {
    getVersion: async () => "6.1",
    cut: async (input: string, output: string, startS: number, endS: number) => {
      cuts.push({ input, output, startS, endS });
    },
  };
}

/** In-memory DB migrated with production DDL + the real 96-symptom vocabulary. */
async function seededDb(): Promise<Db> {
  const db = createDatabase(":memory:");
  await migrate(db);
  for (const s of seedSymptoms) {
    db.insert(assessmentSymptoms).values({ id: s.id, nameEs: s.name_es }).run();
  }
  return db;
}

describe("parseVideoId", () => {
  it("soporta las 4 formas de URL de YouTube", () => {
    expect(parseVideoId("https://www.youtube.com/watch?v=0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("youtube.com/watch?v=0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://youtu.be/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("youtu.be/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/shorts/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("youtube.com/shorts/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/embed/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("youtube.com/embed/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
  });

  // Formas que YouTube genera hoy y que el parser rechazaba con un "invalid
  // url" seco: barra antes del query, transmisiones en vivo, y el ID pelado.
  it("acepta /watch/?v=, /live/ID y el ID solo", () => {
    expect(parseVideoId("https://www.youtube.com/watch/?v=0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/live/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/v/0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("  0RYeUT3Yl0Q  ")).toBe("0RYeUT3Yl0Q");
  });

  it("sigue rechazando lo que no es un video", () => {
    expect(parseVideoId("https://www.youtube.com/playlist?list=PLabc123")).toBeNull();
    expect(parseVideoId("https://example.com/watch?v=0RYeUT3Yl0Q")).toBeNull();
    expect(parseVideoId("corto")).toBeNull();
    expect(parseVideoId("")).toBeNull();
  });

  it("tolera parámetros extra (t=, list=) y recorta el id en el primer separador", () => {
    expect(parseVideoId("https://www.youtube.com/watch?v=0RYeUT3Yl0Q&t=90s")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/watch?list=PL123&v=0RYeUT3Yl0Q")).toBe("0RYeUT3Yl0Q");
    expect(parseVideoId("https://www.youtube.com/watch?v=0RYeUT3Yl0Q#t=10")).toBe("0RYeUT3Yl0Q");
  });

  it("devuelve null para entradas que no son URL de YouTube", () => {
    expect(parseVideoId("https://vimeo.com/123456789")).toBeNull();
    expect(parseVideoId("no soy una url")).toBeNull();
    expect(parseVideoId("")).toBeNull();
    // El ID pelado dejó de ser inválido a propósito: se acepta (caso de
    // arriba), porque el formulario del admin se llena muchas veces solo con
    // el ID. Lo que sigue rechazándose es cualquier cosa que no sea un ID.
    expect(parseVideoId("no-es-un-id-muy-largo")).toBeNull();
  });
});

describe("parseJson3Transcript", () => {
  it("extrae cues temporizadas, fusiona segs y omite cues vacías", () => {
    const cues = parseJson3Transcript(json3Fixture);
    expect(cues).toEqual([
      { startMs: 0, durMs: 1500, text: "Hola, bienvenidos al canal." },
      { startMs: 1900, durMs: 2300, text: "Hoy hablamos de la vitamina C." },
      { startMs: 6300, durMs: 1800, text: "Eso es todo, gracias." },
    ]);
  });

  it("devuelve [] ante payloads que no son json3 utilizable", () => {
    expect(parseJson3Transcript(null)).toEqual([]);
    expect(parseJson3Transcript("texto")).toEqual([]);
    expect(parseJson3Transcript({})).toEqual([]);
    expect(parseJson3Transcript({ events: "no-array" })).toEqual([]);
  });
});

describe("parsePanelTranscript", () => {
  /** Real copy of YouTube's "Transcripción" panel (the contract sample). */
  const panelSample = [
    "Transcripción",
    "Buscar en transcripción",
    "0:11",
    "11 segundos",
    "[música]",
    "0:18",
    "18 segundos",
    "Hola, hola amigos de América Latina.",
    "1:00:08",
    "1 hora y 8 segundos",
    "y un corrector que sea lo más similar a mi tono de piel",
  ].join("\n");

  it("lee M:SS y H:MM:SS como inicio de cue en milisegundos", () => {
    const { events } = parsePanelTranscript(panelSample);
    expect(events.map((e) => e.tStartMs)).toEqual([11000, 18000, 3608000]);
  });

  it("consume la línea de duración como dDurationMs y jamás la emite como texto", () => {
    const { events } = parsePanelTranscript(panelSample);
    expect(events.map((e) => e.dDurationMs)).toEqual([11000, 18000, 3608000]);
    const allText = events
      .map((e) => e.segs.map((s) => s.utf8).join(" "))
      .join(" ");
    expect(allText).not.toContain("segundos");
    expect(allText).not.toContain("hora");
  });

  it("descarta los encabezados anteriores al primer timestamp", () => {
    const { events } = parsePanelTranscript(panelSample);
    const allText = events
      .map((e) => e.segs.map((s) => s.utf8).join(" "))
      .join(" | ");
    expect(allText).not.toContain("Transcripción");
    expect(allText).not.toContain("Buscar en transcripción");
    // El primer texto real del panel es el cue de 0:11, no el encabezado.
    expect(events[0]!.segs[0]!.utf8).toBe("[música]");
  });

  it("une varias líneas de texto de un cue con un solo espacio", () => {
    const raw = [
      "0:10",
      "5 segundos",
      "Primera línea",
      "   Segunda línea   ",
      "0:25",
      "10 segundos",
      "Siguiente cue",
    ].join("\n");
    const { events } = parsePanelTranscript(raw);
    expect(events[0]!.segs).toEqual([{ utf8: "Primera línea Segunda línea" }]);
  });

  it("sin línea de duración deriva del siguiente cue; el último usa 2000ms; nunca negativa", () => {
    const raw = ["0:10", "texto A", "0:25", "texto B"].join("\n");
    const { events } = parsePanelTranscript(raw);
    expect(events[0]!.dDurationMs).toBe(15000); // 0:25 − 0:10
    expect(events[1]!.dDurationMs).toBe(2000); // último cue, sin duración

    // Timestamps fuera de orden: el derivado no puede quedar negativo.
    const reversed = ["0:30", "después", "0:20", "10 segundos", "antes"].join("\n");
    const { events: revEvents } = parsePanelTranscript(reversed);
    expect(revEvents[0]!.dDurationMs).toBe(0);
  });

  it("conserva el ruido entre corchetes ([música], [aplausos])", () => {
    const raw = ["0:00", "2 segundos", "[música]", "0:05", "3 segundos", "[aplausos]"].join(
      "\n",
    );
    const { events } = parsePanelTranscript(raw);
    expect(events.map((e) => e.segs[0]!.utf8)).toEqual(["[música]", "[aplausos]"]);
  });

  it("descarta los cues cuyo texto queda vacío tras recortar", () => {
    const raw = ["0:10", "5 segundos", "", "0:20", "10 segundos", "con texto"].join("\n");
    const { events } = parsePanelTranscript(raw);
    expect(events).toHaveLength(1);
    expect(events[0]!.tStartMs).toBe(20000);
  });

  it("entrada sin ningún cue (solo encabezados) → error en español", () => {
    expect(() => parsePanelTranscript("Transcripción\nBuscar en transcripción")).toThrow(
      /no se encontró ningún cue/,
    );
    expect(() => parsePanelTranscript("")).toThrow(/no se encontró ningún cue/);
  });

  it("muestra de 4 líneas: un solo evento json3 con el cue de 0:18", () => {
    const { events } = parsePanelTranscript(
      ["0:18", "18 segundos", "Hola, hola amigos.", "0:20"].join("\n"),
    );
    expect(events).toEqual([
      { tStartMs: 18000, dDurationMs: 18000, segs: [{ utf8: "Hola, hola amigos." }] },
    ]);
  });

  it("round-trip: parseJson3Transcript acepta la salida sin cambios (tiempos y texto)", () => {
    expect(parseJson3Transcript(parsePanelTranscript(panelSample))).toEqual([
      { startMs: 11000, durMs: 11000, text: "[música]" },
      { startMs: 18000, durMs: 18000, text: "Hola, hola amigos de América Latina." },
      {
        startMs: 3608000,
        durMs: 3608000,
        text: "y un corrector que sea lo más similar a mi tono de piel",
      },
    ]);
  });
});

describe("parseGeminiSegments", () => {
  it("acepta JSON cercado con ``` (con o sin lang json)", () => {
    const fenced =
      '```json\n{"segments":[{"start_s":0,"end_s":60,"title":"Intro","summary":"s1","condition":"Acné"}]}\n```';
    expect(parseGeminiSegments(fenced, 120)).toEqual([
      { startS: 0, endS: 60, title: "Intro", summary: "s1", condition: "Acné", products: [] },
    ]);
    const plainFence =
      '```\n{"segments":[{"start_s":10,"end_s":30,"title":"T","summary":"","condition":""}]}\n```';
    expect(parseGeminiSegments(plainFence, 120)).toEqual([
      { startS: 10, endS: 30, title: "T", summary: "", condition: "", products: [] },
    ]);
  });

  it("JSON malformado → []", () => {
    expect(parseGeminiSegments("esto no es json {", 120)).toEqual([]);
    expect(parseGeminiSegments("", 120)).toEqual([]);
    expect(parseGeminiSegments('{"segments":[{"start_s":0,', 120)).toEqual([]);
  });

  it("payload no-array (sin segments o segments no-array) → []", () => {
    expect(parseGeminiSegments('{"segments":{"a":1}}', 120)).toEqual([]);
    expect(parseGeminiSegments('{"foo":1}', 120)).toEqual([]);
    expect(parseGeminiSegments('{"segments":null}', 120)).toEqual([]);
  });

  it("recorta end_s fuera de rango al final del video", () => {
    const segs = parseGeminiSegments(
      '{"segments":[{"start_s":100,"end_s":500,"title":"T","summary":"","condition":""}]}',
      120,
    );
    expect(segs).toEqual([{ startS: 100, endS: 120, title: "T", summary: "", condition: "", products: [] }]);
  });

  it("descarta límites invertidos o inválidos", () => {
    // Intercambiados: start > end
    expect(
      parseGeminiSegments(
        '{"segments":[{"start_s":100,"end_s":50,"title":"T","summary":"","condition":""}]}',
        120,
      ),
    ).toEqual([]);
    // start más allá de la duración
    expect(
      parseGeminiSegments(
        '{"segments":[{"start_s":120,"end_s":130,"title":"T","summary":"","condition":""}]}',
        120,
      ),
    ).toEqual([]);
    // start negativo
    expect(
      parseGeminiSegments(
        '{"segments":[{"start_s":-5,"end_s":20,"title":"T","summary":"","condition":""}]}',
        120,
      ),
    ).toEqual([]);
    // start_s no numérico
    expect(
      parseGeminiSegments(
        '{"segments":[{"start_s":"abc","end_s":10,"title":"T","summary":"","condition":""}]}',
        120,
      ),
    ).toEqual([]);
  });

  it("descarta segmentos sin título y normaliza campos no-string", () => {
    expect(
      parseGeminiSegments(
        '{"segments":[{"start_s":0,"end_s":10,"title":"   ","summary":"s","condition":"c"}]}',
        120,
      ),
    ).toEqual([]);
    const segs = parseGeminiSegments(
      '{"segments":[{"start_s":10.9,"end_s":30.7,"title":"T","summary":null,"condition":42}]}',
      120,
    );
    expect(segs).toEqual([{ startS: 10, endS: 30, title: "T", summary: "", condition: "", products: [] }]);
  });

  it("extrae products por segmento: mention verbatim + ref solo si está en el catálogo inyectado", () => {
    const raw = JSON.stringify({
      segments: [
        {
          start_s: 0,
          end_s: 60,
          title: "Espalda",
          summary: "s",
          condition: "Dolor de espalda",
          products: [
            { mention: "  Cal Mag D Plus  ", ref: "110606" }, // ref válido → se conserva, mention recortada
            { mention: "Double X", ref: "999999" }, // ref desconocido → se cae, la mention se queda
            { mention: "   ", ref: "121576" }, // mention vacía → entrada descartada
            { mention: "Proteína Vegetal", ref: "" }, // ref vacío → solo la mention
            "junk", // no-objeto → descartado
          ],
        },
      ],
    });
    const segs = parseGeminiSegments(raw, 120, ["110606", "121576"]);
    expect(segs).toEqual([
      {
        startS: 0,
        endS: 60,
        title: "Espalda",
        summary: "s",
        condition: "Dolor de espalda",
        products: [
          { mention: "Cal Mag D Plus", ref: "110606" },
          { mention: "Double X", ref: "" },
          { mention: "Proteína Vegetal", ref: "" },
        ],
      },
    ]);
  });

  it("sin catálogo inyectado → ningún ref sobrevive (defensa anti-invención)", () => {
    const segs = parseGeminiSegments(
      '{"segments":[{"start_s":0,"end_s":10,"title":"T","summary":"","condition":"","products":[{"mention":"Cal Mag D Plus","ref":"110606"}]}]}',
      120,
    );
    expect(segs).toEqual([
      {
        startS: 0,
        endS: 10,
        title: "T",
        summary: "",
        condition: "",
        products: [{ mention: "Cal Mag D Plus", ref: "" }],
      },
    ]);
  });

  it("products no-array o campos no-string → se normaliza sin romper", () => {
    const noArray = parseGeminiSegments(
      '{"segments":[{"start_s":0,"end_s":10,"title":"T","summary":"","condition":"","products":"nope"}]}',
      120,
      ["110606"],
    );
    expect(noArray[0]!.products).toEqual([]);
    // Mention no-string → entrada descartada (aunque el ref coercionado exista en catálogo).
    const badMention = parseGeminiSegments(
      '{"segments":[{"start_s":0,"end_s":10,"title":"T","summary":"","condition":"","products":[{"mention":42,"ref":110606}]}]}',
      120,
      ["110606"],
    );
    expect(badMention[0]!.products).toEqual([]);
  });
});

describe("buildFfmpegArgs", () => {
  it("devuelve el array exacto de ffmpeg (re-encode frame-accurate, -y primero)", () => {
    expect(buildFfmpegArgs("/in.mp4", "/out.mp4", 5, 40)).toEqual([
      "-y",
      "-ss",
      "5",
      "-to",
      "40",
      "-i",
      "/in.mp4",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-c:a",
      "aac",
      "/out.mp4",
    ]);
  });
});

describe("buildAnalyzeSystemPrompt", () => {
  it("inyecta el vocabulario, el catálogo (nombre + ref) y exige products por segmento", () => {
    const prompt = buildAnalyzeSystemPrompt(
      ["Acné", "Ansiedad o tensión"],
      [
        { name: "Nutrilite™ Cal Mag D Plus", reference: "110606" },
        { name: "Nutrilite™ Double X™ Multivitaminas / Multiminerales / Fitonutrientes", reference: "121576" },
      ],
    );
    expect(prompt).toContain("Acné");
    expect(prompt).toContain("Ansiedad o tensión");
    expect(prompt).toContain('{"segments":[');
    expect(prompt).toContain("start_s");
    expect(prompt.toLowerCase()).toContain("sin cercas");
    expect(prompt.toLowerCase()).toContain("diagnóstico");
    // T5: catálogo inyectado (nombre + referencia por producto)…
    expect(prompt).toContain("110606");
    expect(prompt).toContain("Cal Mag D Plus");
    expect(prompt).toContain("121576");
    expect(prompt).toContain("Double X");
    // …y el campo products del esquema JSON estricto.
    expect(prompt).toContain('"products"');
    expect(prompt).toContain('"mention"');
    expect(prompt).toContain('"ref"');
  });
});

describe("analyzeVideo (analyzer wiring)", () => {
  it("persiste videos + segmentos con el síntoma resuelto como par source='pipeline'", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const vocabulary = db
      .select()
      .from(assessmentSymptoms)
      .all()
      .map((r) => ({ id: r.id, name_es: r.nameEs }));
    expect(vocabulary.length).toBe(96);

    const capture: { systemPrompt?: string; userMessage?: string } = {};
    // Gemini devuelve una entrada del vocabulario ACENTUADA ("Ansiedad o tensión").
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          {
            start_s: 0,
            end_s: 30,
            title: "Ansiedad o tensión",
            summary: "Hablamos de la ansiedad diaria.",
            condition: "Ansiedad o tensión",
          },
        ],
      }),
      capture,
    );
    const ytdlp = fakeYtdlp();

    const result = await analyzeVideo({ url: YOUTUBE_URL, db, gemini, ytdlp, vocabulary });

    // Prompt: vocabulario completo inyectado + transcripción temporizada pasada.
    expect(capture.systemPrompt).toContain("Ansiedad o tensión");
    expect(capture.systemPrompt).toContain("Acné");
    expect(capture.userMessage).toContain("[0.0s] Hola, bienvenidos al canal.");
    expect(capture.userMessage).toContain("[1.9s] Hoy hablamos de la vitamina C.");

    // Persistencia: una fila videos (status=analyzed) + una por segmento.
    expect(result.video.status).toBe("analyzed");
    expect(result.video.youtubeId).toBe("0RYeUT3Yl0Q");
    expect(result.video.url).toBe(YOUTUBE_URL);
    expect(result.video.speaker).toBe("Luis Collantes");
    expect(result.video.durationS).toBe(120);
    expect(result.segments).toHaveLength(1);

    const seg = svc.listSegments().find((s) => s.videoId === result.video.id);
    expect(seg).toBeDefined();
    expect(seg!.enabled).toBe(0);
    expect(seg!.startS).toBe(0);
    expect(seg!.endS).toBe(30);
    // Normalización: el síntoma resuelto viaja como par source='pipeline'
    // (segment-multi-symptom T4) y la condición derivada del join es el
    // nombre acentuado del vocabulario.
    expect(seg!.symptomIds).toEqual([ANXIETY]);
    expect(seg!.condition).toBe("Ansiedad o tensión");
    const pairs = db
      .select()
      .from(videoSegmentSymptoms)
      .where(eq(videoSegmentSymptoms.segmentId, seg!.id))
      .all();
    expect(pairs.map((p) => [p.symptomId, p.source])).toEqual([[ANXIETY, "pipeline"]]);
    // Las columnas deprecadas nunca se escriben.
    const raw = db.select().from(videoSegments).where(eq(videoSegments.id, seg!.id)).get()!;
    expect(raw.symptomId).toBeNull();
    expect(raw.condition).toBeNull();
  });

  it("condición sin match → symptomIds [] y condition null (asignación manual pendiente)", async () => {
    const db = await seededDb();
    const vocabulary = seedSymptoms;
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          { start_s: 0, end_s: 10, title: "T", summary: "", condition: "zzz no existe" },
        ],
      }),
    );
    const { segments } = await analyzeVideo({ url: YOUTUBE_URL, db, gemini, ytdlp: fakeYtdlp(), vocabulary });
    expect(segments[0]!.symptomIds).toEqual([]);
    expect(segments[0]!.condition).toBeNull();
  });

  // S3 (segment-multi-symptom): al re-analizar, los síntomas asignados a
  // mano se conservan por solapamiento de rango y el pipeline solo aporta
  // el suyo cuando el segmento destino queda sin ninguno.
  it("re-análisis: conserva el síntoma manual por solapamiento y NO añade el del pipeline (S3)", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "Ya analizado",
      status: "analyzed",
    });
    // Par manual del CRM sobre [0,30) (createSegment por defecto es 'manual').
    svc.createSegment({
      videoId: video.id,
      startS: 0,
      endS: 30,
      title: "Manual",
      symptomIds: [ANXIETY],
    });

    // Re-análisis: Gemini devuelve el MISMO rango con otro síntoma.
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          { start_s: 0, end_s: 30, title: "Nuevo", summary: "s", condition: "Dolor de espalda" },
        ],
      }),
    );
    const result = await analyzeVideo({
      url: YOUTUBE_URL,
      db,
      gemini,
      ytdlp: fakeYtdlp(),
      vocabulary: seedSymptoms,
    });

    const segs = svc.listSegments().filter((s) => s.videoId === result.video.id);
    expect(segs).toHaveLength(1);
    // El par manual sobrevive (solapamiento total) y la condición derivada
    // sigue siendo la del vocabulario…
    expect(segs[0]!.symptomIds).toEqual([ANXIETY]);
    expect(segs[0]!.condition).toBe("Ansiedad o tensión");
    const pairs = db
      .select()
      .from(videoSegmentSymptoms)
      .where(eq(videoSegmentSymptoms.segmentId, segs[0]!.id))
      .all();
    // …y el síntoma del analizador NO se añadió: un solo par, source manual.
    expect(pairs.map((p) => [p.symptomId, p.source])).toEqual([[ANXIETY, "manual"]]);
  });

  it("re-análisis: sin solapamiento el par manual se descarta y el segmento nuevo recibe el del pipeline", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "Ya analizado",
      status: "analyzed",
    });
    // Par manual en [100,130): el análisis nuevo vive en [0,30) → nada se solapa.
    svc.createSegment({
      videoId: video.id,
      startS: 100,
      endS: 130,
      title: "Manual lejano",
      symptomIds: [ANXIETY],
    });

    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          { start_s: 0, end_s: 30, title: "Nuevo", summary: "s", condition: "Dolor de espalda" },
        ],
      }),
    );
    const result = await analyzeVideo({
      url: YOUTUBE_URL,
      db,
      gemini,
      ytdlp: fakeYtdlp(),
      vocabulary: seedSymptoms,
    });

    const segs = svc.listSegments().filter((s) => s.videoId === result.video.id);
    expect(segs).toHaveLength(1); // el swap reemplaza todos los segmentos
    // Sin solapamiento el manual se descarta y el segmento, habiendo quedado
    // vacío, sí recibe el síntoma del pipeline (S3).
    expect(segs[0]!.symptomIds).toEqual([BACK_PAIN]);
    const pairs = db
      .select()
      .from(videoSegmentSymptoms)
      .where(eq(videoSegmentSymptoms.segmentId, segs[0]!.id))
      .all();
    expect(pairs.map((p) => [p.symptomId, p.source])).toEqual([[BACK_PAIN, "pipeline"]]);
  });

  it("inyecta el catálogo en el prompt de analyze y persiste ambos campos de productos", async () => {
    const db = await seededDb();
    // Catálogo real en la MISMA base que abre el CLI (products table).
    db.insert(products)
      .values([
        {
          reference: "110606",
          name: "Nutrilite™ Cal Mag D Plus",
          category: "Nutrición",
          size: "90 uds",
          price: 29.71,
          benefits: "b",
          dosage: "d",
          ingredients: "i",
          disclaimer: "dis",
        },
        {
          reference: "121576",
          name: "Nutrilite™ Double X™",
          category: "Nutrición",
          size: "180 uds",
          price: 86.87,
          benefits: "b",
          dosage: "d",
          ingredients: "i",
          disclaimer: "dis",
        },
      ])
      .run();

    const capture: { systemPrompt?: string; userMessage?: string } = {};
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          {
            start_s: 0,
            end_s: 30,
            title: "Espalda",
            summary: "Hablamos de la espalda.",
            condition: "Dolor de espalda",
            products: [
              { mention: "Cal Mag D Plus", ref: "110606" },
              { mention: "Double X", ref: "121576" },
              { mention: "Proteína Fantasma", ref: "999999" },
            ],
          },
        ],
      }),
      capture,
    );
    const { segments } = await analyzeVideo({
      url: YOUTUBE_URL,
      db,
      gemini,
      ytdlp: fakeYtdlp(),
      vocabulary: seedSymptoms,
    });

    // El catálogo (nombre + referencia) se inyecta en el system prompt.
    expect(capture.systemPrompt).toContain("110606");
    expect(capture.systemPrompt).toContain("Cal Mag D Plus");
    expect(capture.systemPrompt).toContain("121576");

    // Persistencia: menciones crudas (incluida la no enlazable) + refs válidas.
    const svc = createVideoService(db);
    const row = svc.listSegments().find((s) => s.id === segments[0]!.id)!;
    expect(JSON.parse(row.mentionedProducts!)).toEqual([
      "Cal Mag D Plus",
      "Double X",
      "Proteína Fantasma",
    ]);
    expect(JSON.parse(row.productReferences!)).toEqual(["110606", "121576"]);
  });

  // El mensaje "sin segmentos utilizables" fundía tres causas distintas
  // (JSON cortado, segmentos descartados, array vacío) y la fila del admin no
  // decía cuál. El parser ahora las separa.
  describe("parseGeminiSegmentsResult — nombra la causa real", () => {
    it("JSON cortado a la mitad → problema de truncamiento", () => {
      const r = parseGeminiSegmentsResult('{"segments":[{"start_s":0,"end_s":30,"title":"piel', 120);
      expect(r.segments).toEqual([]);
      expect(r.problem).toMatch(/truncad/i);
    });

    it("todos los segmentos descartados por límites → nombra el conteo y la duración", () => {
      const r = parseGeminiSegmentsResult(
        JSON.stringify({
          segments: [
            { start_s: 200, end_s: 230, title: "fuera de rango" },
            { start_s: 230, end_s: 200, title: "invertido" },
          ],
        }),
        120,
      );
      expect(r.segments).toEqual([]);
      expect(r.problem).toMatch(/2 de 2/);
      expect(r.problem).toMatch(/120/);
    });

    it("prefacio en prosa + JSON cortado → truncamiento, no 'no es JSON'", () => {
      const r = parseGeminiSegmentsResult(
        'Claro, aquí tienes: {"segments":[{"start_s":0,"end_s":30,"title":"piel',
        120,
      );
      expect(r.segments).toEqual([]);
      expect(r.problem).toMatch(/truncad/i);
    });

    it("prosa con una llave suelta → no es JSON válido, no truncado", () => {
      const r = parseGeminiSegmentsResult("esto no es json {", 120);
      expect(r.problem).toMatch(/no es JSON válido/);
    });

    it("segments vacío → problema distinto de JSON inválido", () => {
      const r = parseGeminiSegmentsResult('{"segments":[]}', 120);
      expect(r.problem).toMatch(/vac/i);
    });

    it("respuesta válida → sin problema", () => {
      const r = parseGeminiSegmentsResult(
        '{"segments":[{"start_s":0,"end_s":30,"title":"piel"}]}',
        120,
      );
      expect(r.segments).toHaveLength(1);
      expect(r.problem).toBeNull();
    });
  });

  it("respuesta truncada de Gemini → la fila nombra el truncamiento", async () => {
    const db = await seededDb();
    const capture: { maxOutputTokens?: number } = {};
    await expect(
      analyzeVideo({
        url: YOUTUBE_URL,
        db,
        gemini: fakeGemini('{"segments":[{"start_s":0,"end_s":30,"title":"piel', capture),
        ytdlp: fakeYtdlp(),
        vocabulary: seedSymptoms,
      }),
    ).rejects.toThrow(/truncad/i);
    // El tope de salida es lo que evita el corte: si se desconecta del
    // pipeline, el fix desaparece sin que ningún test lo note.
    expect(capture.maxOutputTokens).toBe(32768);
  });

  it("respuesta de Gemini sin segmentos utilizables → error claro", async () => {
    const db = await seededDb();
    await expect(
      analyzeVideo({
        url: YOUTUBE_URL,
        db,
        gemini: fakeGemini("lo siento, no puedo"),
        ytdlp: fakeYtdlp(),
        vocabulary: seedSymptoms,
      }),
    ).rejects.toThrow(/segmentos/);
  });

  // Prod incident 2026-11-22 (follow-up): the server IP is bot-checked, so
  // acquisition moves off the box. analyzeVideo must accept a pre-acquired
  // json3 artifact and NEVER touch yt-dlp on that path.
  it("transcript inyectado → no invoca yt-dlp y toma la metadata de la fila existente", async () => {
    const db = await seededDb();
    let ytdlpTouched = false;
    const ytdlp = fakeYtdlp({
      getMetadata: async () => {
        ytdlpTouched = true;
        throw new Error("no debería llamarse");
      },
      getTranscript: async () => {
        ytdlpTouched = true;
        throw new Error("no debería llamarse");
      },
    });
    createVideoService(db).createVideo({
      speaker: "Monica",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "Tu piel. Tu solución",
      durationS: 6300,
      status: "draft",
    });
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          { start_s: 0, end_s: 30, title: "Piel", summary: "s", condition: "Ansiedad o tensión" },
        ],
      }),
    );
    const { video, segments } = await analyzeVideo({
      url: YOUTUBE_URL,
      db,
      gemini,
      ytdlp,
      vocabulary: seedSymptoms,
      transcript: json3Fixture,
    });
    expect(ytdlpTouched).toBe(false);
    expect(video.title).toBe("Tu piel. Tu solución"); // metadata de la fila, no de yt-dlp
    expect(video.speaker).toBe("Monica");
    expect(video.durationS).toBe(6300);
    expect(segments).toHaveLength(1);
    expect(video.status).toBe("analyzed");
  });

  it("transcript inyectado sin durationS en la fila → usa el fin del último cue (no colapsa a 0)", async () => {
    const db = await seededDb();
    createVideoService(db).createVideo({
      speaker: "M",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "t",
      status: "draft",
    });
    const gemini = fakeGemini(
      JSON.stringify({ segments: [{ start_s: 0, end_s: 30, title: "Piel", summary: "s" }] }),
    );
    const { video, segments } = await analyzeVideo({
      url: YOUTUBE_URL,
      db,
      gemini,
      // Solo puede salir del artefacto: cualquier llamada a yt-dlp revienta.
      ytdlp: fakeYtdlp({
        getMetadata: async () => {
          throw new Error("no debería llamarse");
        },
        getTranscript: async () => {
          throw new Error("no debería llamarse");
        },
      }),
      vocabulary: seedSymptoms,
      transcript: json3Fixture,
    });
    // duration_s NULL en la fila: la duración sale del artefacto, no de 0.
    expect(video.durationS ?? 0).toBeGreaterThan(0);
    expect(segments).toHaveLength(1);
  });

  it("transcript inyectado sin fila de video → error claro, sin llamar a yt-dlp", async () => {
    const db = await seededDb();
    await expect(
      analyzeVideo({
        url: YOUTUBE_URL,
        db,
        gemini: fakeGemini("{}"),
        ytdlp: fakeYtdlp(),
        vocabulary: seedSymptoms,
        transcript: json3Fixture,
      }),
    ).rejects.toThrow(/registrado|POST \/admin\/videos/);
  });

  it("URL no válida → error claro, sin tocar yt-dlp ni Gemini", async () => {
    const db = await seededDb();
    let geminiCalled = false;
    const gemini: GeminiClient = {
      isConfigured: () => true,
      generate: async () => {
        geminiCalled = true;
        return "";
      },
    };
    let ytdlpCalled = false;
    const ytdlp = fakeYtdlp({
      getMetadata: async () => {
        ytdlpCalled = true;
        throw new Error("no debería llamarse");
      },
    });
    await expect(
      analyzeVideo({ url: "https://vimeo.com/123", db, gemini, ytdlp, vocabulary: seedSymptoms }),
    ).rejects.toThrow(/URL de YouTube no válida/);
    expect(geminiCalled).toBe(false);
    expect(ytdlpCalled).toBe(false);
  });
});

describe("createYtdlpClient (con runner falso, sin subprocess)", () => {
  it("getVersion usa --version y getMetadata parsea título/duración/uploader", async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return {
        code: 0,
        stdout: JSON.stringify({
          id: "0RYeUT3Yl0Q",
          title: "Vitaminas y energía",
          duration: 123.7,
          uploader: "Luis Collantes",
        }),
        stderr: "",
      };
    };
    const client = createYtdlpClient(runner);
    const meta = await client.getMetadata(YOUTUBE_URL);
    expect(meta).toEqual({
      id: "0RYeUT3Yl0Q",
      title: "Vitaminas y energía",
      durationS: 124, // redondeado a enteros
      speaker: "Luis Collantes",
    });
    expect(calls[0]!.args).toEqual(["--js-runtimes", "node", "-J", YOUTUBE_URL]);

    const versionRunner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return { code: 0, stdout: "2024.01.01\n", stderr: "" };
    };
    expect(await createYtdlpClient(versionRunner).getVersion()).toBe("2024.01.01");
    expect(calls[1]!.args).toEqual(["--version"]);
  });

  it("getTranscript construye los args json3, parsea el archivo y limpia el temporal", async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    let writtenDir = "";
    const runner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      const oIdx = args.indexOf("-o");
      const template = args[oIdx + 1] ?? "";
      writtenDir = dirname(template);
      await mkdir(writtenDir, { recursive: true });
      await writeFile(join(writtenDir, "0RYeUT3Yl0Q.es.json3"), JSON.stringify(json3Fixture), "utf8");
      return { code: 0, stdout: "", stderr: "" };
    };
    const client = createYtdlpClient(runner);
    const raw = await client.getTranscript(YOUTUBE_URL);
    expect(parseJson3Transcript(raw)).toHaveLength(3);
    expect(calls[0]!.args).toEqual([
      "--js-runtimes",
      "node",
      "--skip-download",
      "--write-auto-subs",
      "--sub-langs",
      "es",
      "--sub-format",
      "json3",
      "-o",
      join(writtenDir, "%(id)s"),
      YOUTUBE_URL,
    ]);
    // Temporal eliminado tras la lectura.
    await expect(access(writtenDir)).rejects.toThrow();
  });

  it("sin archivo json3 → error 'No se encontró transcripción'", async () => {
    const runner: CommandRunner = async () => ({ code: 0, stdout: "", stderr: "" });
    await expect(createYtdlpClient(runner).getTranscript(YOUTUBE_URL)).rejects.toThrow(
      /No se encontró transcripción/,
    );
  });

  it("binary ausente (ENOENT → código 127) → error claro en español", async () => {
    const runner: CommandRunner = async () => ({ code: 127, stdout: "", stderr: "command not found" });
    await expect(createYtdlpClient(runner).getVersion()).rejects.toThrow(/yt-dlp/);
  });

  // Prod incident 2026-11-22: YouTube bot-checked the server IP with stale
  // cookies. The old message blamed the URL and the installation; the admin
  // chased both and neither was wrong. The cause must be named instead.
  it("anti-bot: nombra la causa real y no culpa a la URL ni a la instalación", async () => {
    const stderr = [
      "WARNING: [youtube] The provided YouTube account cookies are no longer valid. They have likely been rotated in the browser as a security measure.",
      "WARNING: [youtube] No title found in player responses; falling back to title from initial data. Other metadata may also be missing",
      "ERROR: [youtube] 0RYeUT3Yl0Q: Sign in to confirm you\u2019re not a bot. This helps protect our community. Use --cookies-from-browser or --cookies for the authentication.",
    ].join("\n");
    const runner: CommandRunner = async () => ({ code: 1, stdout: "", stderr });
    const err = await createYtdlpClient(runner)
      .getMetadata(YOUTUBE_URL)
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(err).toBeInstanceOf(Error);
    const msg = (err as Error).message;
    expect(msg).toMatch(/anti-bot/i);
    expect(msg).not.toMatch(/URL sea válida/);
    expect(msg).not.toMatch(/yt-dlp esté instalado/);
    expect(msg).toContain("Detalle:");
  });

  it("cookies vencidas sin anti-bot → apunta al archivo de cookies, no a la URL", async () => {
    const stderr = "WARNING: [youtube] The provided YouTube account cookies are no longer valid.";
    const runner: CommandRunner = async () => ({ code: 1, stdout: "", stderr });
    const err = await createYtdlpClient(runner)
      .getMetadata(YOUTUBE_URL)
      .then(
        () => null,
        (e: Error) => e,
      );
    const msg = (err as Error).message;
    expect(msg).toMatch(/cookies/i);
    expect(msg).toContain("YT_COOKIES_PATH");
    expect(msg).not.toMatch(/URL sea válida/);
  });

  it("video eliminado → dice que el video no existe, no que yt-dlp falta", async () => {
    const stderr = "ERROR: [youtube] 0RYeUT3Yl0Q: Video unavailable";
    const runner: CommandRunner = async () => ({ code: 1, stdout: "", stderr });
    const err = await createYtdlpClient(runner)
      .getTranscript(YOUTUBE_URL)
      .then(
        () => null,
        (e: Error) => e,
      );
    const msg = (err as Error).message;
    expect(msg).toMatch(/no existe|eliminado/i);
    expect(msg).not.toMatch(/instalado/);
  });

  it("classifyYtdlpFailure mapea causas y deja 'unknown' como último recurso", () => {
    expect(classifyYtdlpFailure("ERROR: Sign in to confirm you\u2019re not a bot.")).toBe("anti_bot");
    expect(classifyYtdlpFailure("WARNING: The provided YouTube account cookies are no longer valid.")).toBe(
      "cookies_invalid",
    );
    expect(classifyYtdlpFailure("ERROR: Private video. Sign in if you've been granted access")).toBe(
      "auth_required",
    );
    expect(classifyYtdlpFailure("ERROR: This video is not available in your country")).toBe("geo_blocked");
    expect(classifyYtdlpFailure("ERROR: Video unavailable")).toBe("unavailable");
    expect(classifyYtdlpFailure("ERROR: Unable to download webpage: timed out")).toBe("network");
    expect(classifyYtdlpFailure("algo raro pasó")).toBe("unknown");
  });

  it("downloadVideo usa -f 'bv*+ba/b' y verifica el archivo de salida", async () => {
    const root = await mkdtemp(join(tmpdir(), "vp-cache-"));
    const output = join(root, "0RYeUT3Yl0Q.mp4");
    const calls: Array<{ cmd: string; args: string[] }> = [];
    try {
      const runner: CommandRunner = async (cmd, args) => {
        calls.push({ cmd, args });
        await writeFile(output, "fake-mp4", "utf8");
        return { code: 0, stdout: "", stderr: "" };
      };
      await createYtdlpClient(runner).downloadVideo(YOUTUBE_URL, output);
      expect(calls[0]!.args).toEqual([
        "--js-runtimes",
        "node",
        "-f",
        "bv*+ba/b",
        "-o",
        output,
        YOUTUBE_URL,
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("cookies: the master is copied to a disposable .run jar — yt-dlp's destructive dump never touches it", async () => {
    // Prod incident 2026-10-26: `--cookies FILE` is read-AND-DUMP; the dump
    // pruned the Google auth family (26→13) and the NEXT run was bot-checked
    // again. The runner must pass a disposable copy and keep the master
    // byte-identical run after run.
    const root = await mkdtemp(join(tmpdir(), "vp-cookies-"));
    const master = join(root, "youtube-cookies.txt");
    const masterBody = ".youtube.com\tTRUE\t/\tTRUE\t1826396979\tSID\tabc123\n";
    await writeFile(master, masterBody, "utf8");
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      // Simulate yt-dlp's exit dump: overwrite the --cookies target with a
      // pruned jar (exactly what poisoned prod).
      const idx = args.indexOf("--cookies");
      await writeFile(args[idx + 1]!, "pruned-by-ytdlp\n", "utf8");
      return {
        code: 0,
        stdout: JSON.stringify({ id: "x", title: "t", duration: 10, uploader: "u" }),
        stderr: "",
      };
    };
    vi.stubEnv("YT_COOKIES_PATH", master);
    try {
      const meta = await createYtdlpClient(runner).getMetadata(YOUTUBE_URL);
      expect(meta.title).toBe("t");
      // argv carries the disposable .run path, never the master itself:
      expect(calls[0]!.args).toEqual([
        "--js-runtimes",
        "node",
        "--cookies",
        `${master}.run`,
        "-J",
        YOUTUBE_URL,
      ]);
      // The destructive dump hit the COPY…
      // …the master survived byte-identical…
      expect(await readFile(master, "utf8")).toBe(masterBody);
      // …and the copy was removed afterwards.
      await expect(access(`${master}.run`)).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  });

  it("cookies: master configurado pero ilegible → aborta con la causa real y NO invoca yt-dlp", async () => {
    // Prod incident 2026-11-22: configured-but-unreadable used to run WITHOUT
    // --cookies, which on a datacenter IP is a guaranteed bot-check. The CRM
    // stored a failure naming neither the cookies nor the file, and every
    // admin retry reproduced it. A broken configuration must name itself.
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return {
        code: 0,
        stdout: JSON.stringify({ id: "x", title: "t", duration: 10, uploader: "u" }),
        stderr: "",
      };
    };
    const missing = "/nonexistent/dir/cookies.txt";
    // TMPDIR redirect: os.tmpdir() reads it per call, so any directory the
    // failed call would have created lands in this scratch dir instead — that
    // is how "no side effect before abort" becomes assertable.
    const scratch = await mkdtemp(join(tmpdir(), "vp-nosideeffect-"));
    const outDir = join(scratch, "cache");
    const output = join(outDir, "never.mp4");
    vi.stubEnv("YT_COOKIES_PATH", missing);
    vi.stubEnv("TMPDIR", scratch);
    const client = createYtdlpClient(runner);
    try {
      // Every extraction path fails fast with the path in the message…
      await expect(client.getMetadata(YOUTUBE_URL)).rejects.toThrow(`YT_COOKIES_PATH=${missing}`);
      await expect(client.getTranscript(YOUTUBE_URL)).rejects.toThrow(
        `YT_COOKIES_PATH=${missing}`,
      );
      await expect(client.downloadVideo(YOUTUBE_URL, output)).rejects.toThrow(
        `YT_COOKIES_PATH=${missing}`,
      );
      // …no subprocess is spawned (a doomed attempt is not made)…
      expect(calls).toHaveLength(0);
      // …no temp dir is left behind by an acquisition that never started…
      expect(await readdir(scratch)).toEqual([]);
      // …and the master path is never created, nor a .run sibling.
      await expect(access(missing)).rejects.toThrow();
      await expect(access(`${missing}.run`)).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
      await rm(scratch, { recursive: true, force: true });
    }
  });
  it("cookies: si falla el tmp/cache, el .run (copia de la sesión) NO sobrevive al rechazo", async () => {    // Post-verificación 2026-11-22 (F1): preparar las cookies antes de
    // mkdtemp/mkdir dejaba <master>.run — una copia byte a byte de la sesión
    // de YouTube — hasta la próxima extracción exitosa, porque dispose() vive
    // en un finally que arrancaba después. Un rechazo nunca debe dejar
    // credenciales en disco.
    const runner: CommandRunner = async () => ({ code: 0, stdout: "{}", stderr: "" });
    const root = await mkdtemp(join(tmpdir(), "vp-residue-"));
    const master = join(root, "youtube-cookies.txt");
    await writeFile(master, ".youtube.com\tTRUE\t/\tTRUE\t1\tSID\tabc\n", "utf8");
    vi.stubEnv("YT_COOKIES_PATH", master);
    const client = createYtdlpClient(runner);
    try {
      // tmp inexistente → mkdtemp falla DESPUÉS de copiar el master.
      vi.stubEnv("TMPDIR", join(root, "no-existe"));
      await expect(client.getTranscript(YOUTUBE_URL)).rejects.toThrow(/ENOENT|mkdtemp/);
      await expect(access(`${master}.run`)).rejects.toThrow();

      // output colgando de un archivo regular → mkdir falla DESPUÉS de copiar.
      const blocker = join(root, "blocker");
      await writeFile(blocker, "x", "utf8");
      await expect(client.downloadVideo(YOUTUBE_URL, join(blocker, "v.mp4"))).rejects.toThrow(
        /EEXIST|mkdir/,
      );
      await expect(access(`${master}.run`)).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  });
  it("preflight yt-dlp: falla con causa accionable y memoiza el éxito (un spawn por proceso)", async () => {
    // The analyze route checks the binary BEFORE claiming the slot; a missing
    // binary used to be a 202 plus an identical analysis_error per retry.
    const missing = createYtdlpPreflight(async () => ({
      code: 127,
      stdout: "",
      stderr: "yt-dlp: not found",
    }));
    await expect(missing()).rejects.toThrow(/yt-dlp/);
    await expect(missing()).rejects.toThrow(/instal/i);

    const spawns: string[][] = [];
    const present = createYtdlpPreflight(async (cmd, args) => {
      spawns.push([cmd, ...args]);
      return { code: 0, stdout: "2026.10.1\n", stderr: "" };
    });
    await expect(present()).resolves.toBeUndefined();
    await expect(present()).resolves.toBeUndefined();
    // Memoized: one --version per process, not one per admin click.
    expect(spawns).toEqual([["yt-dlp", "--version"]]);
  });
});

describe("createFfmpegClient (con runner falso, sin subprocess)", () => {  it("cut invoca ffmpeg con buildFfmpegArgs exactos y crea el directorio de salida", async () => {
    const root = await mkdtemp(join(tmpdir(), "vp-clips-"));
    const output = join(root, "nested", "1.mp4");
    const calls: Array<{ cmd: string; args: string[] }> = [];
    try {
      const runner: CommandRunner = async (cmd, args) => {
        calls.push({ cmd, args });
        return { code: 0, stdout: "", stderr: "" };
      };
      await createFfmpegClient(runner).cut("/cache/0RYeUT3Yl0Q.mp4", output, 5, 40);
      expect(calls[0]!.cmd).toBe("ffmpeg");
      expect(calls[0]!.args).toEqual(buildFfmpegArgs("/cache/0RYeUT3Yl0Q.mp4", output, 5, 40));
      expect(calls[0]!.args).toEqual([
        "-y", "-ss", "5", "-to", "40", "-i", "/cache/0RYeUT3Yl0Q.mp4",
        "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", output,
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("getVersion usa -version y ffmpeg ausente da error claro", async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return { code: 0, stdout: "ffmpeg version 6.1", stderr: "" };
    };
    expect(await createFfmpegClient(runner).getVersion()).toBe("ffmpeg version 6.1");
    expect(calls[0]!.args).toEqual(["-version"]);

    const missing: CommandRunner = async () => ({ code: 127, stdout: "", stderr: "" });
    await expect(createFfmpegClient(missing).getVersion()).rejects.toThrow(/ffmpeg/);
  });
});

describe("cutVideo (orquestación con clientes inyectados)", () => {
  it("descarga el original UNA vez y recorta cada segmento; status → cut", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "Vitaminas y energía",
      durationS: 120,
    });
    const segA = svc.createSegment({
      videoId: video.id,
      symptomIds: [ANXIETY],
      startS: 0,
      endS: 30,
      title: "Ansiedad o tensión",
    });
    const segB = svc.createSegment({
      videoId: video.id,
      symptomIds: [BACK_PAIN],
      startS: 45,
      endS: 90,
      title: "Dolor de espalda",
    });

    const downloads: Array<{ url: string; output: string }> = [];
    const cuts: Array<{ input: string; output: string; startS: number; endS: number }> = [];
    const ytdlp = fakeYtdlp({
      downloadVideo: async (url, output) => {
        downloads.push({ url, output });
      },
    });
    const ffmpeg = fakeFfmpeg(cuts);

    const res = await cutVideo(video.id, {
      db,
      ytdlp,
      ffmpeg,
      cacheDir: "/cache",
      clipsRoot: "/clips",
    });

    // Descarga única al cache.
    expect(downloads).toEqual([{ url: YOUTUBE_URL, output: "/cache/0RYeUT3Yl0Q.mp4" }]);
    // Un recorte por segmento, en clips/<videoId>/<segmentId>.mp4.
    expect(cuts).toEqual([
      { input: "/cache/0RYeUT3Yl0Q.mp4", output: `/clips/${video.id}/${segA.id}.mp4`, startS: 0, endS: 30 },
      { input: "/cache/0RYeUT3Yl0Q.mp4", output: `/clips/${video.id}/${segB.id}.mp4`, startS: 45, endS: 90 },
    ]);
    expect(res.clips.map((c) => c.path)).toEqual([
      `/clips/${video.id}/${segA.id}.mp4`,
      `/clips/${video.id}/${segB.id}.mp4`,
    ]);
    // Estado promovido a cut.
    expect(svc.getVideoByYoutubeId("0RYeUT3Yl0Q")?.status).toBe("cut");
  });

  it("pre-fallback de binarios: pide versiones antes de descargar", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "Luis",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "t",
    });
    svc.createSegment({ videoId: video.id, startS: 0, endS: 10, title: "T" });
    const order: string[] = [];
    const ytdlp = fakeYtdlp({
      getVersion: async () => {
        order.push("yt-dlp");
        return "x";
      },
      downloadVideo: async () => {
        order.push("download");
      },
    });
    const ffmpeg = {
      getVersion: async () => {
        order.push("ffmpeg");
        return "x";
      },
      cut: async () => undefined,
    };
    await cutVideo(video.id, { db, ytdlp, ffmpeg, cacheDir: "/c", clipsRoot: "/k" });
    expect(order).toEqual(["yt-dlp", "ffmpeg", "download"]);
  });

  it("se niega sin video o sin segmentos", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const ytdlp = fakeYtdlp();
    const ffmpeg = fakeFfmpeg([]);
    const base = { db, ytdlp, ffmpeg, cacheDir: "/c", clipsRoot: "/k" };
    await expect(cutVideo(99999, base)).rejects.toThrow(/No existe el video/);
    const empty = svc.createVideo({ speaker: "s", youtubeId: "sin-segmentos", url: "u", title: "t" });
    await expect(cutVideo(empty.id, base)).rejects.toThrow(/no tiene segmentos/);
  });
});

describe("runCli", () => {
  it("--help no crashea, imprime uso y sale con 0", async () => {
    const out: string[] = [];
    const errOut: string[] = [];
    const code = await runCli(["--help"], { stdout: (l) => out.push(l), stderr: (l) => errOut.push(l) });
    expect(code).toBe(0);
    expect(errOut).toEqual([]);
    const text = out.join("\n");
    expect(text).toContain("analyze");
    expect(text).toContain("cut");
  });

  it("subcomando desconocido → sale con 2 y mensaje en stderr", async () => {
    const out: string[] = [];
    const errOut: string[] = [];
    const code = await runCli(["nope"], { stdout: (l) => out.push(l), stderr: (l) => errOut.push(l) });
    expect(code).toBe(2);
    expect(errOut.join("\n")).toMatch(/Desconocido|desconocido/);
  });

  it("analyze sin argumento → sale con 2 (uso)", async () => {
    const errOut: string[] = [];
    const code = await runCli(["analyze"], { stdout: () => undefined, stderr: (l) => errOut.push(l) });
    expect(code).toBe(2);
    expect(errOut.join("\n")).toContain("Uso");
  });

  it("analyze con URL no válida → sale con 1 y mensaje en español", async () => {
    const errOut: string[] = [];
    const code = await runCli(["analyze", "https://vimeo.com/123"], {
      db: await seededDb(),
      ytdlp: fakeYtdlp(),
      gemini: fakeGemini("{}"),
      stdout: () => undefined,
      stderr: (l) => errOut.push(l),
    });
    expect(code).toBe(1);
    expect(errOut.join("\n")).toContain("URL de YouTube no válida");
  });

  it("analyze sin GEMINI_API_KEY configurado → sale con 1 y mensaje claro", async () => {
    const errOut: string[] = [];
    const db = await seededDb();
    const code = await runCli(["analyze", YOUTUBE_URL], {
      db,
      ytdlp: fakeYtdlp(),
      gemini: {
        isConfigured: () => false,
        generate: async () => {
          throw new Error("no debería llamarse");
        },
      },
      stdout: () => undefined,
      stderr: (l) => errOut.push(l),
    });
    expect(code).toBe(1);
    expect(errOut.join("\n")).toContain("GEMINI_API_KEY");
  });

  it("analyze end-to-end con fakes → 0, filas persistidas y salida en español", async () => {
    const db = await seededDb();
    db.insert(products)
      .values([
        {
          reference: "110606",
          name: "Nutrilite™ Cal Mag D Plus",
          category: "Nutrición",
          size: "90 uds",
          price: 29.71,
          benefits: "b",
          dosage: "d",
          ingredients: "i",
          disclaimer: "dis",
        },
      ])
      .run();
    const out: string[] = [];
    const gemini = fakeGemini(
      JSON.stringify({
        segments: [
          {
            start_s: 0,
            end_s: 30,
            title: "Ansiedad o tensión",
            summary: "Hablamos de la ansiedad diaria.",
            condition: "Ansiedad o tensión",
            products: [{ mention: "Cal Mag D Plus", ref: "110606" }],
          },
        ],
      }),
    );
    const code = await runCli(["analyze", YOUTUBE_URL], {
      db,
      gemini,
      ytdlp: fakeYtdlp(),
      stdout: (l) => out.push(l),
      stderr: (l) => out.push(l),
    });
    expect(code).toBe(0);
    const svc = createVideoService(db);
    const video = svc.getVideoByYoutubeId("0RYeUT3Yl0Q");
    expect(video?.status).toBe("analyzed");
    const segs = svc.listSegments().filter((s) => s.videoId === video!.id);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.symptomIds).toEqual([ANXIETY]);
    expect(segs[0]!.condition).toBe("Ansiedad o tensión");
    // T5: productos persistidos y visibles en la salida del CLI.
    expect(JSON.parse(segs[0]!.mentionedProducts!)).toEqual(["Cal Mag D Plus"]);
    expect(JSON.parse(segs[0]!.productReferences!)).toEqual(["110606"]);
    const text = out.join("\n");
    expect(text).toContain("segmento(s) creados");
    expect(text).toContain("productos: Cal Mag D Plus · refs: 110606");
  });

  it("cut end-to-end con fakes → 0, imprime rutas + recordatorio de permiso y status=cut", async () => {
    const db = await seededDb();
    const svc = createVideoService(db);
    const video = svc.createVideo({
      speaker: "Luis Collantes",
      youtubeId: "0RYeUT3Yl0Q",
      url: YOUTUBE_URL,
      title: "Vitaminas y energía",
    });
    svc.createSegment({ videoId: video.id, startS: 0, endS: 30, title: "T1" });
    const out: string[] = [];
    const code = await runCli(["cut", String(video.id)], {
      db,
      ytdlp: fakeYtdlp(),
      ffmpeg: fakeFfmpeg([]),
      cacheDir: "/cache",
      clipsRoot: "/clips",
      stdout: (l) => out.push(l),
      stderr: (l) => out.push(l),
    });
    expect(code).toBe(0);
    const text = out.join("\n");
    expect(text).toContain("Recorte generado");
    expect(text).toContain(`status=cut`);
    expect(text.toLowerCase()).toContain("permiso escrito");
    expect(svc.getVideoByYoutubeId("0RYeUT3Yl0Q")?.status).toBe("cut");
  });

  it("cut sin id o con id no numérico → sale con 2", async () => {
    const errOut: string[] = [];
    const noArg = await runCli(["cut"], { stdout: () => undefined, stderr: (l) => errOut.push(l) });
    expect(noArg).toBe(2);
    const bad = await runCli(["cut", "abc"], { stdout: () => undefined, stderr: (l) => errOut.push(l) });
    expect(bad).toBe(2);
    expect(errOut.join("\n")).toContain("Uso");
  });
});

/**
 * Incidente 2026-11-23: la fila mostraba el error crudo del cliente
 * ("gemini: transient HTTP 503"), que no le dice al operador qué hacer ni
 * distingue sobrecarga de cuota. Este es el contrato del mensaje.
 */
describe("mensaje de fallo de Gemini en la fila del video", () => {
  it("nombra la sobrecarga (503) como transitoria y accionable", () => {
    const cause = Object.assign(
      new Error("gemini: chain exhausted after 3 models (last: transient HTTP 503)"),
      { status: 503 },
    );

    const err = geminiAnalysisFailure(cause);

    expect(err.message).toContain("sobrecargado");
    expect(err.message).toContain("503");
    expect(err.message).toMatch(/reintent/i);
    // Nada de "transient HTTP": eso es jerga del cliente, no una instrucción.
    expect(err.message).not.toContain("transient");
    expect(err.cause).toBe(cause);
  });

  it("distingue la cuota agotada (429) de la sobrecarga", () => {
    const err = geminiAnalysisFailure(Object.assign(new Error("x"), { status: 429 }));

    expect(err.message).toMatch(/cuota/i);
    expect(err.message).toContain("429");
    expect(err.message).not.toMatch(/sobrecargad/i);
  });

  it("señala la configuración cuando Google rechaza la petición", () => {
    for (const status of [400, 401, 403]) {
      const err = geminiAnalysisFailure(
        Object.assign(new Error(`gemini: non-retryable HTTP ${status}`), { status }),
      );
      expect(err.message).toContain("GEMINI_API_KEY");
      expect(err.message).toContain(String(status));
    }
  });

  it("señala la cadena mal configurada cuando ningún modelo existe (404)", () => {
    const err = geminiAnalysisFailure(
      Object.assign(new Error("gemini: chain exhausted after 2 models (last: non-retryable HTTP 404)"), {
        status: 404,
      }),
    );

    expect(err.message).toContain("404");
    expect(err.message).toMatch(/modelo/i);
    expect(err.message).not.toMatch(/sobrecargad/i);
  });

  it("conserva el detalle cuando la causa no trae status", () => {
    const err = geminiAnalysisFailure(new Error("boom"));

    expect(err.message).toBe("Gemini falló al analizar la transcripción: boom");
    expect(err.cause).toBeInstanceOf(Error);
  });
});
