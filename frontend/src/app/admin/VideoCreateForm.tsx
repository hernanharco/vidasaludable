import type { Dispatch, SetStateAction } from "react";
import type { VideoFormState } from "./videosShared";

/**
 * Presentational form for creating a video (T17 extraction). The draft
 * itself lives in `useVideosLibrary`; passing the `null` literal to
 * `setVideoForm` is the Cancel action — it also clears the page banner
 * there, so this component never needs `setError`.
 */
interface VideoCreateFormProps {
  videoForm: VideoFormState;
  setVideoForm: Dispatch<SetStateAction<VideoFormState | null>>;
  saving: boolean;
  handleVideoSubmit: (e: React.FormEvent) => void;
}

export function VideoCreateForm({
  videoForm,
  setVideoForm,
  saving,
  handleVideoSubmit,
}: VideoCreateFormProps) {
  return (
    <form
      onSubmit={handleVideoSubmit}
      noValidate
      className="mt-6 p-6 bg-white border border-stone-200 space-y-4"
    >
      <h2 className="font-serif text-lg">Nuevo vídeo</h2>
      <label className="block text-sm">
        Ponente
        <input
          className="mt-1 w-full border border-stone-300 px-3 py-2"
          value={videoForm.speaker}
          onChange={(e) => setVideoForm((f) => (f ? { ...f, speaker: e.target.value } : f))}
          placeholder="Ej. Luis Collantes"
        />
      </label>
      <label className="block text-sm">
        URL de YouTube
        <input
          className="mt-1 w-full border border-stone-300 px-3 py-2"
          value={videoForm.url}
          onChange={(e) => setVideoForm((f) => (f ? { ...f, url: e.target.value } : f))}
          placeholder="https://www.youtube.com/watch?v=…"
        />
      </label>
      <label className="block text-sm">
        Título
        <input
          className="mt-1 w-full border border-stone-300 px-3 py-2"
          value={videoForm.title}
          onChange={(e) => setVideoForm((f) => (f ? { ...f, title: e.target.value } : f))}
          placeholder="Título del vídeo original"
        />
      </label>
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800 disabled:opacity-50"
        >
          {saving ? "Guardando…" : "Crear vídeo"}
        </button>
        <button
          type="button"
          onClick={() => {
            setVideoForm(null);
          }}
          className="px-4 py-2 border border-stone-300 text-stone-600 text-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
