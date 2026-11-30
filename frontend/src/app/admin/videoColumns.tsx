import type { DataTableColumn } from "./DataTable";
import type { Video } from "./api";
import { STATUS_CHIPS, STATUS_LABELS } from "./videosShared";

/** Named handlers of the videos table (T17 extraction) — the JSX inside the
 *  config is byte-identical to the page's original column definition. */
export interface VideoColumnOptions {
  handleAnalyzeClick: (v: Video) => void;
  openTranscriptDialog: (v: Video) => void;
  setConfirmVideo: (v: Video) => void;
}

export function buildVideoColumns({
  handleAnalyzeClick,
  openTranscriptDialog,
  setConfirmVideo,
}: VideoColumnOptions): DataTableColumn<Video>[] {
  return [
    { key: "speaker", header: "Ponente", sortable: true, render: (v) => v.speaker },
    {
      key: "title",
      header: "Título",
      sortable: true,
      cellClassName: "font-medium",
      render: (v) => (
        <>
          {v.title}
          <span className="block text-xs text-stone-400 font-mono">{v.url}</span>
        </>
      ),
    },
    {
      key: "status",
      header: "Estado",
      sortable: true,
      render: (v) => (
        <span className="inline-block">
          <span
            className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
              STATUS_CHIPS[v.status] ?? "bg-stone-100 text-stone-600"
            }`}
          >
            {STATUS_LABELS[v.status] ?? v.status}
          </span>
          {v.analysisState === "running" && (
            <span className="ml-1 inline-block px-2 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-800 animate-pulse">
              Analizando…
            </span>
          )}
          {v.analysisError && (
            <span className="block mt-1 text-xs text-red-600">{v.analysisError}</span>
          )}
        </span>
      ),
    },
    {
      key: "license",
      header: "Licencia",
      sortable: true,
      cellClassName: "max-w-xs",
      render: (v) =>
        v.licenseNote ? (
          <span className="text-stone-600 line-clamp-2">{v.licenseNote}</span>
        ) : (
          <span className="text-stone-400">—</span>
        ),
    },
    {
      key: "accion",
      header: "Acción",
      align: "right",
      cellClassName: "whitespace-nowrap",
      render: (v) => (
        <>
          {v.analysisState !== "running" &&
            (v.status === "draft" || v.status === "analyzed") && (
              <>
                <button
                  onClick={() => handleAnalyzeClick(v)}
                  className="text-emerald-800 hover:underline mr-3"
                >
                  {v.status === "draft" ? "Analizar" : "Re-analizar"}
                </button>
                <button
                  onClick={() => openTranscriptDialog(v)}
                  title="Analizar con una transcripción json3 ya descargada (sin yt-dlp)"
                  className="text-emerald-800 hover:underline mr-3"
                >
                  Con transcripción…
                </button>
              </>
            )}
          <button
            onClick={() => setConfirmVideo(v)}
            className="text-red-700 hover:underline"
          >
            Eliminar
          </button>
        </>
      ),
    },
  ];
}
