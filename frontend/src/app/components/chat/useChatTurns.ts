import React, { useState } from "react";
import { toast } from "sonner";

import { ChatMessage, ConsentInfo } from "./types";
import {
  CONNECTION_ERROR,
  readServerError,
  todayIsoDate,
  uploadErrorMessage,
} from "./chatSessionShared";

/**
 * useChatTurns — one conversation turn's state and handlers, moved verbatim
 * out of ChatSession.tsx (T16, odd/tasks/file-size-refactor.md): the input
 * bubble, the sending/uploading pending flags, appendMessage, sendMessage,
 * handleSend, handleUploadImage and handleRequestAppointment.
 *
 * The session pieces the handlers genuinely read arrive as inputs; the two
 * gate transitions they do NOT own (they write consent/consentReentry/phase in
 * the orchestrator) are two callbacks — `onReconsent(info)` for the duplicated
 * 401 branch in sendMessage and handleUploadImage (kept duplicated, as it was),
 * and `onIdentityMissing()` for the no-identity guard both handlers share.
 */
export interface ChatTurnsInput {
  customerId: number | null;
  conversationId: number | null;
  consent: ConsentInfo | null;
  persistIdentity: (id: number, convId: number | null) => void;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  fetchConsent: () => Promise<ConsentInfo | null>;
  /** 401 on a chat POST: cache the reply's consent, set consentReentry, re-open the gate (identity kept). */
  onReconsent: (info: ConsentInfo | null) => void;
  /** No identity at turn time: clear consentReentry, open the full gate and reload consent. */
  onIdentityMissing: () => void;
}

export function useChatTurns({
  customerId,
  conversationId,
  consent,
  persistIdentity,
  setMessages,
  fetchConsent,
  onReconsent,
  onIdentityMissing,
}: ChatTurnsInput) {
  const [inputValue, setInputValue] = useState("");
  const [sending, setSending] = useState(false);
  // T4 tamizaje — an image upload is in flight: ChatInput disables the
  // attach button while this is true (pending state).
  const [uploadingImage, setUploadingImage] = useState(false);

  const appendMessage = (msg: ChatMessage) => setMessages((prev) => [...prev, msg]);

  /**
   * One conversation turn: appends the customer's bubble and runs the
   * /assistant/ask round-trip with its 401/503/error degradation. Shared by
   * the input form and the automatic post-intake opener (note hand-off).
   */
  const sendMessage = async (text: string) => {
    if (!text || sending) return;

    if (customerId == null) {
      onIdentityMissing();
      return;
    }

    appendMessage({ sender: "user", text });
    setSending(true);

    try {
      const res = await fetch("/api/assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerId,
          conversation_id: conversationId ?? undefined,
          message: text,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          conversation_id: number;
          reply: string;
        };
        persistIdentity(customerId, data.conversation_id);
        appendMessage({ sender: "agent", text: data.reply });
      } else if (res.status === 401) {
        let info = consent;
        try {
          const data = (await res.json()) as { consent?: ConsentInfo };
          if (data.consent) info = data.consent;
        } catch {
          /* fall back to cached consent */
        }
        if (!info) info = await fetchConsent();
        onReconsent(info);
      } else if (res.status === 503) {
        appendMessage({
          sender: "agent",
          text: "El motor de recomendación está temporalmente no disponible. Por favor, inténtalo de nuevo en unos momentos.",
        });
      } else {
        appendMessage({
          sender: "agent",
          text: "Algo salió mal al procesar tu mensaje. Por favor, inténtalo de nuevo.",
        });
      }
    } catch {
      appendMessage({
        sender: "agent",
        text: "No pudimos conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.",
      });
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputValue.trim();
    if (!text || sending) return;
    setInputValue("");
    void sendMessage(text);
  };

  /**
   * T4 tamizaje — POST /assistant/images. LIFTED to the session (like
   * sendMessage) because the 401 re-consent plumbing lives here: the reply's
   * consent (or the fallback fetch) is cached, consentReentry is set and the
   * gate re-opens — byte-for-byte the /ask 401 pattern. ChatInput owns the
   * file UX (hidden input, 8 MB client cap, FileReader) and calls this with
   * the dataURL; resolves true only on success so it clears the input.
   */
  const handleUploadImage = async (dataUrl: string): Promise<boolean> => {
    if (customerId == null) {
      // Same degraded guard as sendMessage: no identity → full gate.
      onIdentityMissing();
      return false;
    }
    setUploadingImage(true);
    try {
      const res = await fetch("/api/assistant/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerId,
          data: dataUrl,
          kind: "tamizaje",
          taken_at: todayIsoDate(),
        }),
      });
      if (res.ok) {
        toast.success("Imagen guardada en tu historial");
        return true;
      }
      if (res.status === 401) {
        // Same re-consent pattern as /ask (see sendMessage): identity kept —
        // stale consent is not a corrupt identity.
        let info = consent;
        try {
          const data = (await res.json()) as { consent?: ConsentInfo };
          if (data.consent) info = data.consent;
        } catch {
          /* fall back to cached consent */
        }
        if (!info) info = await fetchConsent();
        onReconsent(info);
        return false;
      }
      toast.error(uploadErrorMessage(await readServerError(res)));
      return false;
    } catch {
      toast.error(CONNECTION_ERROR);
      return false;
    } finally {
      setUploadingImage(false);
    }
  };

  /**
   * T4 tamizaje — POST /assistant/appointments from the `[CITA]` confirm
   * dialog. NO consent gate on the endpoint (400/404 only, like
   * /conversations), so no gate plumbing is needed; it still lives here so
   * every chat POST stays in one place with the shared customerId closure.
   * Resolves true on 201 — the card flips to its confirmed state.
   */
  const handleRequestAppointment = async (reason: string): Promise<boolean> => {
    if (customerId == null) return false;
    try {
      const res = await fetch("/api/assistant/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId, reason }),
      });
      if (res.ok) {
        toast.success("Solicitud de cita enviada");
        return true;
      }
      if (res.status === 404) {
        // Unknown customer: identity repair lives elsewhere — just point at a
        // fresh conversation, never touching the stored keys here.
        toast.error(
          "No encontramos tu registro. Inicia una conversación nueva e inténtalo de nuevo.",
        );
        return false;
      }
      const serverError = await readServerError(res);
      toast.error(
        serverError
          ? `No se pudo enviar la solicitud. (${serverError})`
          : "No se pudo enviar la solicitud. Inténtalo de nuevo.",
      );
      return false;
    } catch {
      toast.error(CONNECTION_ERROR);
      return false;
    }
  };

  return {
    inputValue,
    setInputValue,
    sending,
    uploadingImage,
    sendMessage,
    handleSend,
    handleUploadImage,
    handleRequestAppointment,
  };
}
