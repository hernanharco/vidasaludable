import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import {
  api,
  Video,
  VideoSegment,
  SegmentPatch,
  AssessmentSymptom,
} from "./api";
import {
  analyzeErrorMessage,
  EMPTY_VIDEO_FORM,
  emptySegmentForm,
  type SegmentFormState,
  type VideoFormState,
} from "./videosShared";

/**
 * Data layer of the videos library: list + vocabulary fetching, the 4s
 * analysis poll, and every `api.*` mutation (video/segment CRUD, analyze,
 * bulk delete). The page renders; the panels edit local drafts through the
 * setters returned here.
 */
export function useVideosLibrary() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [segments, setSegments] = useState<VideoSegment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [videoForm, setVideoFormState] = useState<VideoFormState | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState<number | null>(null);
  const [segmentForm, setSegmentFormState] = useState<SegmentFormState | null>(null);
  const [editingSegmentId, setEditingSegmentId] = useState<number | null>(null);
  // True after the FIRST successful list load — scopes the error-retry poll
  // (fix r2): only a load that never succeeded keeps polling, so inline
  // banners (409, form validation) are never silently eaten by a refresh.
  const [loadedOnce, setLoadedOnce] = useState(false);
  // Bulk delete: ids selected via the row checkboxes. Only ids the user
  // actually ticked can be selected — select-all is scoped to the rows the
  // table renders (video filter AND search AND current page, via
  // onRenderedRowsChange), and the selection is pruned on every reload so a
  // deleted/stale id can never inflate the count.
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<number[]>([]);
  const [renderedSegmentIds, setRenderedSegmentIds] = useState<number[]>([]);
  // Assessment vocabulary for the segment symptom field (T7/T5): the 95
  // questionnaire symptoms. Loaded once — a segment's condition is derived
  // from this list (one or more ids), so picking from it keeps free-text
  // normalization (and its silent «sin condición» fallback) out of the UI.
  const [symptoms, setSymptoms] = useState<AssessmentSymptom[]>([]);

  // The panels edit a draft through these setters; passing the `null`
  // literal (the forms' Cancel) also drops the edit target and clears the
  // page banner, which is the whole Cancel action — the panels never see
  // `setError`/`setEditingSegmentId`. Any non-null value, updater included,
  // passes straight through, so the fields keep their plain setter shape.
  const setVideoForm: Dispatch<SetStateAction<VideoFormState | null>> = (action) => {
    if (action === null) {
      setVideoFormState(null);
      setError(null);
      return;
    }
    setVideoFormState(action);
  };

  const setSegmentForm: Dispatch<SetStateAction<SegmentFormState | null>> = (action) => {
    if (action === null) {
      setSegmentFormState(null);
      setEditingSegmentId(null);
      setError(null);
      return;
    }
    setSegmentFormState(action);
  };

  useEffect(() => {
    let cancelled = false;
    api
      .listAssessmentSymptoms()
      .then((r) => {
        if (!cancelled) setSymptoms(r.symptoms);
      })
      .catch(() => {
        // Advisory: without the list the select keeps only «sin condición».
        if (!cancelled) setSymptoms([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const [v, s] = await Promise.all([api.listVideos(), api.listVideoSegments()]);
      setVideos(v.videos);
      setSegments(s.segments);
      // Prune the bulk selection against the fresh list (verify #4): a row
      // deleted singly (or elsewhere) must not linger as a phantom id.
      setSelectedSegmentIds((ids) =>
        ids.filter((id) => s.segments.some((seg) => seg.id === id)),
      );
      setError(null);
      setLoadedOnce(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // admin-video-analyze S1: while any row is 'running', poll the list every
  // 4s until the backend finishes (interval keyed on the boolean, not the
  // videos array — no re-subscribe per refresh; effect cleanup clears it the
  // moment no row reports running).
  const anyAnalysisRunning = videos.some((v) => v.analysisState === "running");
  useEffect(() => {
    // Two reasons to poll in the background:
    // 1. any row is 'running' → until the backend finishes (S1);
    // 2. fix L5: the FIRST load failed (never loaded) → retry until it lands,
    //    so a server-side running job can't stay invisible forever.
    // A set error alone does NOT poll once the list has loaded (fix r2):
    // a background success calls setError(null) and would auto-clear inline
    // banners (409, form validation) seconds after the user read them.
    const needsInitialRecovery = error !== null && !loadedOnce;
    if (!anyAnalysisRunning && !needsInitialRecovery) return;
    const timer = setInterval(() => {
      void load();
    }, 4000);
    return () => clearInterval(timer);
  }, [anyAnalysisRunning, error, loadedOnce, load]);

  // ─── Vídeos ──────────────────────────────────────────────────────

  function startVideoCreate() {
    setVideoForm(EMPTY_VIDEO_FORM);
    setError(null);
  }

  async function handleVideoSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!videoForm) return;
    const speaker = videoForm.speaker.trim();
    const url = videoForm.url.trim();
    const title = videoForm.title.trim();
    if (!speaker || !url || !title) {
      setError("Ponente, URL y título son obligatorios.");
      return;
    }
    setSaving(true);
    try {
      await api.createVideo({ speaker, url, title });
      // Raw setter: the success path resolves the banner through load()
      // below, exactly as before the panels existed.
      setVideoFormState(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear el vídeo");
    } finally {
      setSaving(false);
    }
  }

  // ─── admin-video-analyze (S1/S2) ─────────────────────────────────────

  async function runAnalyze(v: Video) {
    try {
      await api.analyzeVideo(v.id);
      await load(); // row shows "Analizando…" → polling takes over
    } catch (err) {
      // 409 single-flight and runtime failures land inline, never silent.
      setError(analyzeErrorMessage(err));
    }
  }

  async function handleDeleteVideo(row: Video) {
    try {
      await api.deleteVideo(row.id);
      await load();
      toast.success("Vídeo eliminado");
      // El vídeo filtrado ya no existe: limpiar el filtro para no dejar una
      // selección fantasma (el select y la cabecera «para este vídeo»).
      if (selectedVideoId === row.id) setSelectedVideoId(null);
    } catch (err) {
      // El 409 (el vídeo aún tiene segmentos) se muestra tal cual, sin tragarse
      setError(err instanceof Error ? err.message : "Error al eliminar el vídeo");
    }
  }

  // ─── Segmentos ───────────────────────────────────────────────────

  function startSegmentCreate() {
    setEditingSegmentId(null);
    setSegmentForm(emptySegmentForm(selectedVideoId));
    setError(null);
  }

  function startSegmentEdit(row: VideoSegment) {
    setEditingSegmentId(row.id);
    setSegmentForm({
      videoId: String(row.videoId),
      startS: String(row.startS),
      endS: String(row.endS),
      title: row.title,
      summary: row.summary,
      // Stable order: the chips (and the payload) reproduce the stored order.
      symptomIds: [...row.symptomIds],
      nextSymptomId: "",
    });
    setError(null);
  }

  async function handleSegmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!segmentForm) return;
    const title = segmentForm.title.trim();
    const startS = Number(segmentForm.startS);
    const endS = Number(segmentForm.endS);
    if (!title) {
      setError("El título del segmento es obligatorio.");
      return;
    }
    if (!Number.isInteger(startS) || !Number.isInteger(endS) || startS < 0 || endS <= startS) {
      setError("Las marcas deben cumplir 0 ≤ inicio < fin (segundos enteros).");
      return;
    }
    const videoId = Number(segmentForm.videoId);
    if (editingSegmentId == null && !Number.isInteger(videoId)) {
      setError("Selecciona el vídeo al que pertenece el segmento.");
      return;
    }
    // The ordered id list IS the condition (S2: flat list, any of them cites
    // the segment). Sent for create and edit alike; `[]` is the explicit
    // clear (backend replaces the previous set with it).
    const symptomIds = segmentForm.symptomIds;
    setSaving(true);
    try {
      if (editingSegmentId == null) {
        await api.createVideoSegment({
          videoId,
          startS,
          endS,
          title,
          summary: segmentForm.summary,
          symptomIds,
        });
      } else {
        const patch: SegmentPatch = {
          title,
          startS,
          endS,
          summary: segmentForm.summary,
          symptomIds,
        };
        // Clip: el formulario ya no lo edita, así que el patch lo omite y el
        // backend deja intacto el clip existente (el enlace profundo sigue
        // siendo el fallback cuando no hay clip).
        await api.updateVideoSegment(editingSegmentId, patch);
      }
      // Raw setter: see handleVideoSubmit — load() resolves the banner.
      setSegmentFormState(null);
      setEditingSegmentId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar el segmento");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleSegment(row: VideoSegment) {
    try {
      await api.updateVideoSegment(row.id, { enabled: row.enabled === 1 ? 0 : 1 });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cambiar el estado");
    }
  }

  async function handleDeleteSegment(row: VideoSegment) {
    try {
      await api.deleteVideoSegment(row.id);
      await load();
      toast.success("Segmento eliminado");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar el segmento");
    }
  }

  async function handleBulkDeleteSelected(onAccepted: () => void) {
    const ids = selectedSegmentIds;
    // In-flight guard: a second confirm (or a re-click while the POST runs)
    // must never re-send the same ids and overwrite the toast with a
    // "0 segmentos eliminados" from the duplicate's zero-row result.
    if (ids.length === 0 || saving) return;
    setSaving(true);
    // Close before awaiting, mirroring the single-delete dialogs: the open
    // state must not linger on fetch latency (verify #2). The dialog state
    // lives on the page, which passes `() => setConfirmBulkDelete(false)`
    // so this runs at exactly this point in the sequence.
    onAccepted();
    try {
      const { deleted } = await api.bulkDeleteVideoSegments(ids);
      setSelectedSegmentIds([]);
      await load();
      toast.success(deleted === 1 ? "1 segmento eliminado" : `${deleted} segmentos eliminados`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar los segmentos");
    } finally {
      setSaving(false);
    }
  }

  return {
    videos,
    segments,
    symptoms,
    error,
    setError,
    loading,
    saving,
    videoForm,
    setVideoForm,
    startVideoCreate,
    handleVideoSubmit,
    selectedVideoId,
    setSelectedVideoId,
    segmentForm,
    setSegmentForm,
    editingSegmentId,
    startSegmentCreate,
    startSegmentEdit,
    handleSegmentSubmit,
    selectedSegmentIds,
    setSelectedSegmentIds,
    renderedSegmentIds,
    setRenderedSegmentIds,
    load,
    runAnalyze,
    handleDeleteVideo,
    handleToggleSegment,
    handleDeleteSegment,
    handleBulkDeleteSelected,
  };
}
