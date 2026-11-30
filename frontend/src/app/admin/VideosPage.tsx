import { useState } from "react";
import { DataTable } from "./DataTable";
import { Video, VideoSegment } from "./api";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { videoTitle } from "./videosShared";
import { useVideosLibrary } from "./useVideosLibrary";
import { buildVideoColumns } from "./videoColumns";
import { buildSegmentColumns } from "./segmentColumns";
import { VideoCreateForm } from "./VideoCreateForm";
import { SegmentFormPanel } from "./SegmentFormPanel";
import { TranscriptAnalyzeDialog } from "./TranscriptAnalyzeDialog";

/**
 * "Vídeos educativos": biblioteca de vídeos analizados por el pipeline y sus
 * segmentos por condición. Los segmentos `enabled=1` se inyectan en el chat
 * (citados con [VIDEO:id]); los `symptomIds` vacíos (`condition=null`) no se
 * citan hasta asignarles al menos un síntoma (S4 — el backend no bloquea
 * aprobación alguna). Mantenimiento interno: tablas + formularios
 * simples, sin estado elaborado.
 *
 * T17 split: data layer in `useVideosLibrary`, drafts + symptom chips in
 * `SegmentFormPanel`, video draft in `VideoCreateForm`, transcript analysis
 * in `TranscriptAnalyzeDialog`, column configs in `videoColumns` /
 * `segmentColumns`, shared constants and lookups in `videosShared`.
 */
export function VideosPage() {
  const {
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
  } = useVideosLibrary();

  const [confirmVideo, setConfirmVideo] = useState<Video | null>(null);
  const [confirmAnalyzeVideo, setConfirmAnalyzeVideo] = useState<Video | null>(null);
  // Option B (json3 transcript): the video whose transcript the dialog is
  // showing (null = closed); the dialog owns the text, error and busy state.
  const [transcriptVideo, setTranscriptVideo] = useState<Video | null>(null);
  const [confirmSegment, setConfirmSegment] = useState<VideoSegment | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  /** Draft → straight to the endpoint; analyzed → confirm first, because a
   * re-analysis replaces every existing segment (S2). */
  function handleAnalyzeClick(v: Video) {
    if (v.status === "analyzed") {
      setConfirmAnalyzeVideo(v);
      return;
    }
    void runAnalyze(v);
  }

  // ─── admin-video-analyze: transcripción (json3 o panel de YouTube) ────
  // The dialog owns its state: cancelling just drops it, so the video is
  // never touched (its close resets the text and the inline error).

  function openTranscriptDialog(v: Video) {
    setTranscriptVideo(v);
  }

  function closeTranscriptDialog() {
    setTranscriptVideo(null);
  }

  const visibleSegments =
    selectedVideoId == null
      ? segments
      : segments.filter((s) => s.videoId === selectedVideoId);

  // Scoped to what the table ACTUALLY renders (filter + search + page) —
  // never to `visibleSegments`, which ignores the DataTable's internals.
  const allVisibleSelected =
    renderedSegmentIds.length > 0 &&
    renderedSegmentIds.every((id) => selectedSegmentIds.includes(id));

  function toggleSegmentSelection(id: number) {
    setSelectedSegmentIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    );
  }

  function toggleSelectAllVisible() {
    setSelectedSegmentIds(
      renderedSegmentIds.length > 0 &&
        renderedSegmentIds.every((id) => selectedSegmentIds.includes(id))
        ? []
        : renderedSegmentIds,
    );
  }

  if (loading) return <p className="text-stone-500">Cargando…</p>;

  const videoColumns = buildVideoColumns({
    handleAnalyzeClick,
    openTranscriptDialog,
    setConfirmVideo,
  });

  const segmentColumns = buildSegmentColumns({
    videos,
    symptoms,
    allVisibleSelected,
    renderedSegmentIds,
    selectedSegmentIds,
    toggleSegmentSelection,
    toggleSelectAllVisible,
    handleToggleSegment,
    startSegmentEdit,
    setConfirmSegment,
  });

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-2xl">Vídeos educativos</h1>
          <p className="mt-1 text-sm text-stone-500">
            Biblioteca de vídeos analizados y sus segmentos por condición. Solo los segmentos
            activos se citan en el chat; sin permiso de uso el enlace apunta al vídeo original.
          </p>
        </div>
        <button
          onClick={startVideoCreate}
          className="px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800"
        >
          Nuevo vídeo
        </button>
      </div>

      {error && (
        <div className="mt-4 p-3 bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {videoForm && (
        <VideoCreateForm
          videoForm={videoForm}
          setVideoForm={setVideoForm}
          saving={saving}
          handleVideoSubmit={handleVideoSubmit}
        />
      )}

      <DataTable
        columns={videoColumns}
        rows={videos}
        getRowKey={(v) => String(v.id)}
        emptyMessage="No hay vídeos registrados. Crea el primero para empezar a analizar segmentos."
        searchable
        searchText={(v) => `${v.speaker} ${v.title}`}
        containerClassName="mt-6 bg-white border border-stone-200"
        rowClassName="align-top"
      />

      {/* Segmentos */}
      <div className="mt-8">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-serif text-xl">Segmentos</h2>
            <p className="mt-1 text-sm text-stone-500">
              Excerpts temporizados por condición. Los segmentos <strong>activos</strong> se
              inyectan en el chat; los que están <em>sin condición</em> no se citan hasta que
              tengan al menos un síntoma.
            </p>
          </div>
          <div className="flex items-end gap-3">
            <label className="block text-xs text-stone-600">
              Filtrar por vídeo
              <select
                value={selectedVideoId == null ? "" : String(selectedVideoId)}
                onChange={(e) => {
                  setSelectedVideoId(e.target.value === "" ? null : Number(e.target.value));
                  // Selection is scoped to what's on screen: a filter switch
                  // must never leave invisible ids selected.
                  setSelectedSegmentIds([]);
                  setError(null);
                }}
                className="mt-1 block border border-stone-300 px-3 py-2 bg-white text-sm text-stone-800"
              >
                <option value="">Todos los vídeos</option>
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={startSegmentCreate}
              className="px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800"
            >
              Nuevo segmento
            </button>
          </div>
        </div>

        {segmentForm && (
          <SegmentFormPanel
            segmentForm={segmentForm}
            setSegmentForm={setSegmentForm}
            editingSegmentId={editingSegmentId}
            videos={videos}
            symptoms={symptoms}
            saving={saving}
            handleSegmentSubmit={handleSegmentSubmit}
          />
        )}

        {selectedSegmentIds.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2">
            <span className="text-sm text-red-800">
              {selectedSegmentIds.length}
              {selectedSegmentIds.length === 1
                ? " segmento seleccionado"
                : " segmentos seleccionados"}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmBulkDelete(true)}
                className="px-3 py-1.5 bg-red-700 text-white text-sm hover:bg-red-800"
              >
                Eliminar seleccionados ({selectedSegmentIds.length})
              </button>
              <button
                onClick={() => setSelectedSegmentIds([])}
                className="px-3 py-1.5 border border-red-300 text-red-700 text-sm hover:bg-red-100"
              >
                Limpiar
              </button>
            </div>
          </div>
        )}

        <DataTable
          columns={segmentColumns}
          rows={visibleSegments}
          getRowKey={(s) => String(s.id)}
          emptyMessage={
            selectedVideoId != null
              ? "No hay segmentos para este vídeo. El analizador del pipeline los crea; aquí se revisan y aprueban."
              : "No hay segmentos. El analizador del pipeline los crea; aquí se revisan y aprueban."
          }
          searchable
          searchText={(s) => `${s.title} ${s.condition ?? ""} ${videoTitle(videos, String(s.videoId))}`}
          onRenderedRowsChange={(rows) => setRenderedSegmentIds(rows.map((s) => s.id))}
          containerClassName="mt-4 bg-white border border-stone-200"
          rowClassName="align-top"
        />
      </div>
      <ConfirmActionDialog
        open={confirmVideo !== null}
        title={confirmVideo ? `¿Eliminar el vídeo "${confirmVideo.title}"?` : ""}
        description="Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        onConfirm={() => {
          const row = confirmVideo;
          setConfirmVideo(null);
          if (row) void handleDeleteVideo(row);
        }}
        onCancel={() => setConfirmVideo(null)}
      />
      <ConfirmActionDialog
        open={confirmAnalyzeVideo !== null}
        title={confirmAnalyzeVideo ? `¿Re-analizar "${confirmAnalyzeVideo.title}"?` : ""}
        description="El análisis vuelve a trocear el vídeo: los segmentos existentes se reemplazarán (los activos incluidos). Esta acción no se puede deshacer."
        confirmLabel="Re-analizar"
        onConfirm={() => {
          const row = confirmAnalyzeVideo;
          setConfirmAnalyzeVideo(null);
          if (row) void runAnalyze(row);
        }}
        onCancel={() => setConfirmAnalyzeVideo(null)}
      />
      <ConfirmActionDialog
        open={confirmSegment !== null}
        title={confirmSegment ? `¿Eliminar el segmento "${confirmSegment.title}"?` : ""}
        description="Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        onConfirm={() => {
          const row = confirmSegment;
          setConfirmSegment(null);
          if (row) void handleDeleteSegment(row);
        }}
        onCancel={() => setConfirmSegment(null)}
      />
      <ConfirmActionDialog
        open={confirmBulkDelete}
        title={`¿Eliminar ${selectedSegmentIds.length} segmentos seleccionados?`}
        description="Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        onConfirm={() => void handleBulkDeleteSelected(() => setConfirmBulkDelete(false))}
        onCancel={() => setConfirmBulkDelete(false)}
      />
      {/* Análisis con transcripción (json3 o texto del panel): el backend
          analiza el contenido facilitado y nunca invoca yt-dlp. */}
      <TranscriptAnalyzeDialog
        video={transcriptVideo}
        onClose={closeTranscriptDialog}
        onLoaded={load}
        onError={setError}
      />
    </div>
  );
}
