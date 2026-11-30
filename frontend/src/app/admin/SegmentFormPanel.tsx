import type { Dispatch, SetStateAction } from "react";
import type { AssessmentSymptom, Video } from "./api";
import {
  symptomLabel,
  videoTitle,
  type SegmentFormState,
} from "./videosShared";

/**
 * Create/edit form for a segment (T17 extraction). The draft and its edit
 * target live in `useVideosLibrary`; this component owns only the symptom
 * chip helpers. Passing the `null` literal to `setSegmentForm` is the Cancel
 * action — the setter's owner also drops the edit target and clears the page
 * banner, so the panel never needs `setError`/`setEditingSegmentId`.
 */
interface SegmentFormPanelProps {
  segmentForm: SegmentFormState;
  setSegmentForm: Dispatch<SetStateAction<SegmentFormState | null>>;
  editingSegmentId: number | null;
  videos: Video[];
  symptoms: AssessmentSymptom[];
  saving: boolean;
  handleSegmentSubmit: (e: React.FormEvent) => void;
}

export function SegmentFormPanel({
  segmentForm,
  setSegmentForm,
  editingSegmentId,
  videos,
  symptoms,
  saving,
  handleSegmentSubmit,
}: SegmentFormPanelProps) {
  /** Appends the pending selection to the chip list (S1: explicit «Agregar»
   *  button). No-op when the select sits on its placeholder, when the id is
   *  not in the loaded vocabulary (free text / invented ids are impossible —
   *  the value only ever comes from the option list), or when it is already
   *  chosen: duplicates can never enter the set. */
  function addSymptom() {
    if (!segmentForm) return;
    const raw = segmentForm.nextSymptomId;
    if (!raw) return; // nothing selected → do nothing, never throw
    const id = Number(raw);
    if (!Number.isInteger(id)) return;
    if (!symptoms.some((s) => s.id === id)) return; // vocabulary only
    setSegmentForm((f) => {
      if (!f) return f;
      if (f.symptomIds.includes(id)) return { ...f, nextSymptomId: "" };
      return { ...f, symptomIds: [...f.symptomIds, id], nextSymptomId: "" };
    });
  }

  /** Drops one chip. The set never holds duplicates, so filtering by id
   *  removes exactly that chip; on the last one the form falls back to the
   *  «sin condición» state (and saving then sends `symptomIds: []`). */
  function removeSymptom(id: number) {
    setSegmentForm((f) =>
      f ? { ...f, symptomIds: f.symptomIds.filter((x) => x !== id) } : f,
    );
  }

  return (
    <form
      onSubmit={handleSegmentSubmit}
      noValidate
      className="mt-4 p-6 bg-white border border-stone-200 space-y-4"
    >
      <h3 className="font-serif text-lg">
        {editingSegmentId == null ? "Nuevo segmento" : `Editar segmento #${editingSegmentId}`}
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {editingSegmentId == null ? (
          <label className="block text-sm">
            Vídeo
            <select
              value={segmentForm.videoId}
              onChange={(e) =>
                setSegmentForm((f) => (f ? { ...f, videoId: e.target.value } : f))
              }
              className="mt-1 w-full border border-stone-300 px-3 py-2 bg-white"
            >
              <option value="">Seleccionar…</option>
              {videos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.speaker} — {v.title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm text-stone-600">
            Vídeo: <span className="font-medium">{videoTitle(videos, segmentForm.videoId)}</span>
          </p>
        )}
        <label className="block text-sm">
          Título del segmento
          <input
            className="mt-1 w-full border border-stone-300 px-3 py-2"
            value={segmentForm.title}
            onChange={(e) =>
              setSegmentForm((f) => (f ? { ...f, title: e.target.value } : f))
            }
            placeholder="Ej. Introducción a la vitamina D"
          />
        </label>
        <label className="block text-sm">
          Inicio (s)
          <input
            type="number"
            min={0}
            className="mt-1 w-full border border-stone-300 px-3 py-2"
            value={segmentForm.startS}
            onChange={(e) =>
              setSegmentForm((f) => (f ? { ...f, startS: e.target.value } : f))
            }
          />
        </label>
        <label className="block text-sm">
          Fin (s)
          <input
            type="number"
            min={0}
            className="mt-1 w-full border border-stone-300 px-3 py-2"
            value={segmentForm.endS}
            onChange={(e) =>
              setSegmentForm((f) => (f ? { ...f, endS: e.target.value } : f))
            }
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Resumen
          <textarea
            rows={2}
            className="mt-1 w-full border border-stone-300 px-3 py-2"
            value={segmentForm.summary}
            onChange={(e) =>
              setSegmentForm((f) => (f ? { ...f, summary: e.target.value } : f))
            }
          />
        </label>
        <div
          role="group"
          aria-label="Síntomas del segmento (opcional)"
          className="sm:col-span-2"
        >
          <span className="block text-sm">Síntomas del segmento (opcional)</span>
          {segmentForm.symptomIds.length === 0 ? (
            <span className="mt-1 block text-sm font-medium text-amber-700">
              sin condición
            </span>
          ) : (
            <ul className="mt-1 flex flex-wrap gap-2">
              {segmentForm.symptomIds.map((id) => {
                const label = symptomLabel(symptoms, id);
                return (
                  <li
                    key={id}
                    className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs text-emerald-900"
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      onClick={() => removeSymptom(id)}
                      aria-label={`Quitar ${label}`}
                      className="font-medium text-red-700 hover:underline"
                    >
                      Quitar
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <select
              aria-label="Agregar síntoma…"
              value={segmentForm.nextSymptomId}
              onChange={(e) =>
                setSegmentForm((f) =>
                  f ? { ...f, nextSymptomId: e.target.value } : f,
                )
              }
              className="min-w-0 flex-1 border border-stone-300 px-3 py-2 bg-white text-sm"
            >
              <option value="">Agregar síntoma…</option>
              {/* Vocabulary minus the chosen ids: an already-chosen
                  symptom is never offered again (no duplicates). */}
              {symptoms
                .filter((s) => !segmentForm.symptomIds.includes(s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.id} — {s.nameEs}
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={addSymptom}
              className="px-4 py-2 border border-emerald-800 text-emerald-900 text-sm hover:bg-emerald-50"
            >
              Agregar
            </button>
          </div>
          <span className="mt-1 block text-xs text-stone-400">
            Vocabulario del cuestionario de evaluación (no hay texto libre): el segmento se
            cita en el chat cuando el usuario reporta cualquiera de esos síntomas. Sin
            ningún síntoma queda «sin condición» y el segmento no se cita en el chat.
          </span>
        </div>
      </div>
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800 disabled:opacity-50"
        >
          {saving
            ? "Guardando…"
            : editingSegmentId == null
              ? "Crear segmento"
              : "Guardar cambios"}
        </button>
        <button
          type="button"
          onClick={() => {
            setSegmentForm(null);
          }}
          className="px-4 py-2 border border-stone-300 text-stone-600 text-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
