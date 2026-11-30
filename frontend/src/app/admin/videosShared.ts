import { youtubeTimestampUrl } from "../lib/format";
import type {
  AssessmentSymptom,
  Video,
  VideoSegment,
  VideoStatus,
} from "./api";

export const STATUS_LABELS: Record<VideoStatus, string> = {
  draft: "Borrador",
  analyzed: "Analizado",
  cut: "Cortado",
  published: "Publicado",
};

export const STATUS_CHIPS: Record<VideoStatus, string> = {
  draft: "bg-stone-100 text-stone-600",
  analyzed: "bg-blue-100 text-blue-700",
  cut: "bg-amber-100 text-amber-700",
  published: "bg-emerald-100 text-emerald-800",
};

export interface VideoFormState {
  speaker: string;
  url: string;
  title: string;
}

export const EMPTY_VIDEO_FORM: VideoFormState = { speaker: "", url: "", title: "" };

/**
 * Error copy for the analyze endpoints — shared by the plain path
 * (`runAnalyze`) and the transcript dialog so both fail identically: the
 * backend messages are already Spanish and ride through verbatim; only the
 * legacy English 409 string is reworded (fix L6).
 */
export function analyzeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Error al iniciar el análisis";
  return raw === "analysis already running"
    ? "Ya hay un análisis en curso: espera a que termine antes de reintentar."
    : raw;
}

export interface SegmentFormState {
  videoId: string;
  startS: string;
  endS: string;
  title: string;
  summary: string;
  /** Ids in the order the human chose them — sent verbatim as `symptomIds`
   *  (the sent set replaces the previous one; `[]` clears the condition). */
  symptomIds: number[];
  /** Pending pick of the «Agregar síntoma…» select ("" = placeholder). */
  nextSymptomId: string;
}

export function emptySegmentForm(videoId: number | null): SegmentFormState {
  return {
    videoId: videoId == null ? "" : String(videoId),
    startS: "",
    endS: "",
    title: "",
    summary: "",
    symptomIds: [],
    nextSymptomId: "",
  };
}

// ─── Lookups shared by the page, the column configs and the segment form ───

export const videoTitle = (videos: Video[], id: string) =>
  videos.find((v) => String(v.id) === id)?.title ?? `vídeo #${id}`;

// Chip label for a vocabulary id: `#id — name` once the assessment list is
// loaded, the bare id as a fallback (the wire still carries the id itself,
// so a slow/failed vocabulary fetch degrades the label, never the data).
export const symptomLabel = (symptoms: AssessmentSymptom[], id: number) => {
  const sym = symptoms.find((s) => s.id === id);
  return sym ? `#${id} — ${sym.nameEs}` : `#${id}`;
};

// Marca → deep link into the original video at the segment's start minute,
// so the operator can watch it in place before deciding its condition.
// Null (→ plain, unlinked range) when the video is not in the list, the
// payload omits its youtubeId, or there is no id to build a URL with.
// Ids are compared as strings like videoTitle above: a runtime type
// mismatch must not silently disable the link. Absent ids are rejected
// first, because String(undefined) === String(undefined) would otherwise
// match an id-less segment to an id-less video.
export const segmentVideoLink = (videos: Video[], seg: VideoSegment): string | null => {
  if (seg.videoId == null) return null;
  const video = videos.find(
    (v) => v.id != null && String(v.id) === String(seg.videoId),
  );
  return video ? youtubeTimestampUrl(video.youtubeId, seg.startS) : null;
};
