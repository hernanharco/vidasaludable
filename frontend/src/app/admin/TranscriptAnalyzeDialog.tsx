import { useEffect, useState } from "react";
import { api, Video } from "./api";
import { analyzeErrorMessage } from "./videosShared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";

/**
 * admin-video-analyze: transcripción (json3 o panel de YouTube).
 * The operator pastes (or uploads) whatever transcript they have — a
 * pre-acquired json3 payload OR the human-readable panel copy — and the
 * dialog routes it automatically, without a mode toggle; yt-dlp is never
 * invoked. The dialog owns its state: cancelling just drops it, so the
 * video is never touched.
 *
 * Props (4):
 * - `video`: the video being analyzed (null = closed);
 * - `onClose`: drop the dialog without touching the video;
 * - `onLoaded`: 202 claimed — close happened here, now reload the list;
 * - `onError`: server refusal, surfaced in the page banner like the plain path.
 */
export interface TranscriptAnalyzeDialogProps {
  video: Video | null;
  onClose: () => void;
  onLoaded: () => Promise<void>;
  onError: (message: string) => void;
}

export function TranscriptAnalyzeDialog({
  video: transcriptVideo,
  onClose,
  onLoaded,
  onError,
}: TranscriptAnalyzeDialogProps) {
  // Option B (json3 transcript): dialog state for analyzing from a
  // pre-acquired transcript instead of server-side yt-dlp acquisition.
  const [transcriptText, setTranscriptText] = useState("");
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [transcriptBusy, setTranscriptBusy] = useState(false);

  // Fresh start every time the dialog opens: closing drops the text, but a
  // request still in flight can land its error after the close (ESC while
  // busy), and that stale message must not greet the next attempt.
  useEffect(() => {
    if (!transcriptVideo) return;
    setTranscriptText("");
    setTranscriptError(null);
  }, [transcriptVideo]);

  function closeTranscriptDialog() {
    setTranscriptText("");
    setTranscriptError(null);
    onClose();
  }

  // A line that is nothing but a YouTube-panel timestamp: M:SS (0:18) or
  // H:MM:SS (1:02:33) — the discriminator for the human-readable panel copy.
  const TIMESTAMP_LINE = /^\d+:\d{2}(:\d{2})?$/;

  type TranscriptInput =
    | { transcript: unknown } // parsed json3 → analyzeVideo(id, parsed)
    | { text: string }; // panel copy → analyzeVideoFromText(id, raw)

  // Client-side decision mirroring the backend's 400s: the operator pastes
  // whatever they have and never picks a mode. A non-null JSON object with an
  // 'events' array takes the json3 payload path (unchanged); otherwise any
  // line that is only a timestamp marks the text as YouTube panel copy (sent
  // verbatim); anything else shows an inline error naming both accepted
  // formats and never reaches the endpoint (the video stays untouched).
  function resolveTranscriptInput(raw: string): TranscriptInput | { error: string } {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {
        error:
          "Pega la transcripción json3 o el texto copiado del panel de YouTube, o carga un archivo.",
      };
    }
    let parsed: unknown;
    let isJson = false;
    try {
      parsed = JSON.parse(trimmed);
      isJson = true;
    } catch {
      // Not JSON — maybe panel copy; decided by the timestamp check below.
    }
    if (
      isJson &&
      parsed !== null &&
      typeof parsed === "object" &&
      Array.isArray((parsed as { events?: unknown }).events)
    ) {
      return { transcript: parsed };
    }
    const looksLikePanelText = trimmed
      .split(/\r?\n/)
      .some((line) => TIMESTAMP_LINE.test(line.trim()));
    if (looksLikePanelText) {
      return { text: raw }; // verbatim — the backend extracts the cues
    }
    return {
      error: isJson
        ? // Mirrors the server's wording: "se espera un objeto json3 con 'events'".
          "Transcripción inválida: se espera un objeto json3 con 'events' — o, en su lugar, el texto del panel de YouTube con líneas de marca de tiempo (M:SS o H:MM:SS)."
        : "El contenido no es JSON válido: pega el json3 (un objeto con 'events') o el texto del panel de YouTube con líneas de marca de tiempo (M:SS o H:MM:SS).",
    };
  }

  // File picker → fills the textarea, so paste and upload share one source.
  async function handleTranscriptFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setTranscriptText(await file.text());
      setTranscriptError(null);
    } catch {
      setTranscriptError("No se pudo leer el archivo. Inténtalo de nuevo.");
    }
  }

  async function handleTranscriptSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!transcriptVideo || transcriptBusy) return;
    const check = resolveTranscriptInput(transcriptText);
    if ("error" in check) {
      setTranscriptError(check.error); // inline only — the API is NOT called
      return;
    }
    setTranscriptError(null);
    setTranscriptBusy(true);
    try {
      // Kind decided above: parsed json3 object → today's payload path;
      // panel copy → the raw text posted as { transcriptText }.
      if ("transcript" in check) {
        await api.analyzeVideo(transcriptVideo.id, check.transcript);
      } else {
        await api.analyzeVideoFromText(transcriptVideo.id, check.text);
      }
      closeTranscriptDialog(); // 202 → claimed; load() shows "Analizando…"
      await onLoaded();
    } catch (err) {
      // Same treatment as runAnalyze: the server's Spanish message is
      // surfaced verbatim. It is shown in the dialog (readable under the
      // overlay, where the operator can retry) and recorded in the page
      // banner through onError, exactly like the plain path.
      const message = analyzeErrorMessage(err);
      setTranscriptError(message);
      onError(message);
    } finally {
      setTranscriptBusy(false);
    }
  }

  return (
    <Dialog
      open={transcriptVideo !== null}
      onOpenChange={(open) => {
        if (!open) closeTranscriptDialog();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {transcriptVideo
              ? `Analizar con transcripción — ${transcriptVideo.title}`
              : "Analizar con transcripción"}
          </DialogTitle>
          <DialogDescription>
            Pega la transcripción json3 de YouTube o el texto copiado del panel de
            transcripción (con líneas de tiempo como 0:18 o 0:01:18) — o carga un archivo —
            y el servidor la analizará directamente, sin invocar yt-dlp.
            {transcriptVideo?.status === "analyzed" &&
              " El análisis reemplazará los segmentos existentes (los activos incluidos)."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleTranscriptSubmit} noValidate className="space-y-4">
          <label className="block text-sm">
            Transcripción (json3 o texto del panel)
            <textarea
              rows={10}
              spellCheck={false}
              className="mt-1 w-full border border-stone-300 px-3 py-2 font-mono text-xs"
              value={transcriptText}
              onChange={(e) => {
                setTranscriptText(e.target.value);
                setTranscriptError(null);
              }}
              placeholder={'{"events": [ … ]}  ·  o texto del panel con marcas 0:18'}
              disabled={transcriptBusy}
            />
          </label>
          <label className="block text-xs text-stone-600">
            …o carga un archivo .json / .json3 / .txt
            <input
              type="file"
              accept=".json,.json3,.txt,application/json,text/plain"
              onChange={(e) => void handleTranscriptFile(e)}
              disabled={transcriptBusy}
              className="mt-1 block text-sm"
            />
          </label>
          {transcriptError && (
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {transcriptError}
            </div>
          )}
          <DialogFooter>
            <button
              type="button"
              onClick={closeTranscriptDialog}
              disabled={transcriptBusy}
              className="px-4 py-2 border border-stone-300 text-stone-600 text-sm disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={transcriptBusy}
              className="px-4 py-2 bg-emerald-900 text-stone-50 text-sm hover:bg-emerald-800 disabled:opacity-50"
            >
              {transcriptBusy ? "Enviando…" : "Analizar"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
