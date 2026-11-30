import { formatTime } from "../lib/format";
import type { DataTableColumn } from "./DataTable";
import type { AssessmentSymptom, Video, VideoSegment } from "./api";
import { segmentVideoLink, symptomLabel, videoTitle } from "./videosShared";

/**
 * Declarative config for the segments table (T17 extraction): one options
 * object carrying the page's lookups, selection scope and row actions, so the
 * JSX inside stays byte-identical to the original column definition.
 */
export interface SegmentColumnOptions {
  videos: Video[];
  symptoms: AssessmentSymptom[];
  allVisibleSelected: boolean;
  renderedSegmentIds: number[];
  selectedSegmentIds: number[];
  toggleSegmentSelection: (id: number) => void;
  toggleSelectAllVisible: () => void;
  handleToggleSegment: (s: VideoSegment) => void;
  startSegmentEdit: (s: VideoSegment) => void;
  setConfirmSegment: (s: VideoSegment) => void;
}

export function buildSegmentColumns({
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
}: SegmentColumnOptions): DataTableColumn<VideoSegment>[] {
  return [
    {
      // Non-sortable on purpose: the header hosts the select-all checkbox.
      key: "select",
      header: (
        <input
          type="checkbox"
          aria-label="Seleccionar todos los segmentos"
          checked={allVisibleSelected}
          disabled={renderedSegmentIds.length === 0}
          onChange={toggleSelectAllVisible}
        />
      ),
      align: "center",
      render: (s) => (
        <input
          type="checkbox"
          aria-label={`Seleccionar segmento: ${s.title}`}
          checked={selectedSegmentIds.includes(s.id)}
          onChange={() => toggleSegmentSelection(s.id)}
        />
      ),
    },
    {
      key: "video",
      header: "Vídeo",
      sortable: true,
      sortValue: (s) => videoTitle(videos, String(s.videoId)),
      render: (s) => videoTitle(videos, String(s.videoId)),
    },
    {
      key: "title",
      header: "Título",
      sortable: true,
      truncate: true,
      cellClassName: "font-medium",
      render: (s) => s.title,
    },
    {
      key: "condition",
      header: "Condición",
      sortable: true,
      render: (s) =>
        s.symptomIds.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {s.symptomIds.map((id) => (
              <span
                key={id}
                className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-900"
              >
                {symptomLabel(symptoms, id)}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-amber-700 font-medium">sin condición</span>
        ),
    },
    {
      key: "marca",
      header: "Marca",
      sortable: true,
      sortValue: (s) => s.startS,
      cellClassName: "font-mono text-xs",
      render: (s) => {
        const range = `${formatTime(s.startS)} – ${formatTime(s.endS)}`;
        const href = segmentVideoLink(videos, s);
        if (!href) return <>{range}</>;
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={`Ver en YouTube desde ${formatTime(s.startS)}`}
            className="text-emerald-800 hover:underline"
          >
            {range}
          </a>
        );
      },
    },
    {
      key: "enabled",
      header: "Estado",
      sortable: true,
      render: (s) => (
        <button
          onClick={() => handleToggleSegment(s)}
          title={
            s.enabled === 1
              ? "Desactivar segmento (no se inyecta en el chat)"
              : "Activar segmento (se inyecta en el chat)"
          }
          className={`px-2 py-1 text-xs ${
            s.enabled === 1
              ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
              : "bg-stone-200 text-stone-500 hover:bg-stone-300"
          }`}
        >
          {s.enabled === 1 ? "Activo" : "Inactivo"}
        </button>
      ),
    },
    {
      key: "clip",
      header: "Clip",
      sortable: true,
      cellClassName: "font-mono text-xs",
      render: (s) =>
        s.clipYoutubeId ? (
          s.clipYoutubeId
        ) : (
          <span className="text-stone-400">—</span>
        ),
    },
    {
      key: "acciones",
      header: "Acciones",
      align: "right",
      cellClassName: "whitespace-nowrap",
      render: (s) => (
        <>
          <button
            onClick={() => startSegmentEdit(s)}
            className="text-emerald-800 hover:underline mr-3"
          >
            Editar
          </button>
          <button
            onClick={() => setConfirmSegment(s)}
            className="text-red-700 hover:underline"
          >
            Eliminar
          </button>
        </>
      ),
    },
  ];
}
