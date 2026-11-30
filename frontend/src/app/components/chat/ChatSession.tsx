import React, { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_COUNTRY_CODE, formatPhone } from "../../lib/countryCodes";

import { ChatHeader } from "./ChatHeader";
import { ChatMessages, ChatMessage } from "./ChatMessages";
import { ConversationSidebar } from "./ConversationSidebar";
import { ChatInput } from "./ChatInput";
import { RegistrationGate } from "./RegistrationGate";
import { AccessCodeGate } from "../AccessCodeGate";
import { ConsentInfo, IntakeProfile, Phase } from "./types";
import { ChatIntake } from "./ChatIntake";
import {
  EMPTY_PROFILE,
  GREETING,
  STORAGE,
  buildIntakeGreeting,
  fetchProfileExists,
  parseOptionalNumber,
  readStoredConsentVersion,
  readStoredNumber,
} from "./chatSessionShared";
import { useChatCatalogs } from "./useChatCatalogs";
import { useChatTurns } from "./useChatTurns";

/**
 * Preventive vitamin recommender — real client.
 *
 * First use shows an access code gate, then registration + informed-consent gate.
 * Once registered, chat goes through POST /assistant/ask; returning customers
 * reload their persisted conversation via GET /assistant/history.
 *
 * T access-code-always: the access code is requested on EVERY visit — a
 * returning customer with a stored identity also boots into the gate and, on
 * validation, records last-touch attribution via POST /assistant/attribution
 * before the profile check routes intake vs chat.
 *
 * T3 chat-intake: a first-time customer (or a returning one without a saved
 * profile) runs the 5-step `intake` questionnaire before chat. The decision is
 * made from the server (GET /assistant/profile), never from localStorage.
 *
 * T4: `onOpenAssessment` is forwarded to ChatMessages so the `[ASSESSMENT]`
 * button-card in an agent reply opens the prevention wizard. Optional — the
 * chat works without it (the card renders disabled).
 */

interface ChatSessionProps {
  /** T4 — Opens the prevention wizard from the `[ASSESSMENT]` card. */
  onOpenAssessment?: () => void;
  /** Closes the host surface — wired by ChatPage to navigate back to the landing. */
  onClose?: () => void;
}

export function ChatSession({ onOpenAssessment, onClose }: ChatSessionProps) {
  const [phase, setPhase] = useState<Phase>("boot");
  const [consent, setConsent] = useState<ConsentInfo | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [consentReentry, setConsentReentry] = useState(false);

  // Access code state — restored from storage so the boot path can reuse a
  // previously validated referrer without showing the gate again.
  const [referrerId, setReferrerId] = useState<number | null>(() =>
    readStoredNumber(STORAGE.referrerId),
  );
  const [referrerName, setReferrerName] = useState<string | null>(() =>
    window.localStorage.getItem(STORAGE.referrerName),
  );

  // Registration form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState(DEFAULT_COUNTRY_CODE);
  const [referrerPhone, setReferrerPhone] = useState("");
  const [referrerCode, setReferrerCode] = useState(DEFAULT_COUNTRY_CODE);
  const [agreed, setAgreed] = useState(false);

  // Session identity
  const [customerId, setCustomerId] = useState<number | null>(() => readStoredNumber(STORAGE.customerId));
  const [conversationId, setConversationId] = useState<number | null>(() =>
    readStoredNumber(STORAGE.conversationId),
  );
  const consentedVersion = useRef<number | null>(readStoredConsentVersion());

  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // multi-conversation T2 (S1/S3) — the ChatHeader menu panel. Open only in
  // the chat phase (gates/intake have nothing to list).
  const [conversationsOpen, setConversationsOpen] = useState(false);
  // Monotonic token so a slow /history response can never overwrite the
  // messages of a conversation the user switched to meanwhile.
  const historySeqRef = useRef(0);

  // T3 chat-intake — the 5-step questionnaire answers (client-side shape).
  const [profile, setProfile] = useState<IntakeProfile>(EMPTY_PROFILE);

  const { videos, products } = useChatCatalogs({ enabled: phase === "chat" });

  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchConsent = useCallback(async (): Promise<ConsentInfo | null> => {
    try {
      const res = await fetch("/api/assistant/consent");
      if (!res.ok) return null;
      return (await res.json()) as ConsentInfo;
    } catch {
      return null;
    }
  }, []);

  const loadConsent = useCallback(async () => {
    setConsentLoading(true);
    const info = await fetchConsent();
    if (info) {
      setConsent(info);
      setConsentError(null);
    } else {
      setConsentError(
        "No pudimos cargar el consentimiento informado. Comprueba que el servidor esté disponible e inténtalo de nuevo.",
      );
    }
    setConsentLoading(false);
  }, [fetchConsent]);

  // Optional overrides let a conversation switch load ITS history right
  // away, without waiting for the conversationId state to re-render.
  const loadHistory = useCallback(
    async (overrideConversationId?: number, overrideCustomerId?: number) => {
      const convId = overrideConversationId ?? conversationId;
      const custId = overrideCustomerId ?? customerId;
      if (custId == null || convId == null) return;
      const seq = ++historySeqRef.current;
      try {
        const res = await fetch(
          `/api/assistant/history?conversation_id=${convId}&customer_id=${custId}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { messages: Array<{ role: string; content: string }> };
        const restored: ChatMessage[] = data.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({ sender: m.role === "user" ? "user" : "agent", text: m.content }));
        // A newer load (conversation switch) superseded this response.
        if (seq !== historySeqRef.current) return;
        if (restored.length > 0) setMessages(restored);
      } catch {
        // History is best-effort memory
      }
    },
    [customerId, conversationId],
  );

  // Leaving the chat phase (e.g. a 401 on /ask re-opens the consent gate)
  // must not leave the conversations panel stranded open behind the gate.
  useEffect(() => {
    if (phase !== "chat") setConversationsOpen(false);
  }, [phase]);

  // On first mount (the host shows the session): access-code-once.
  // The gate is asked only while this browser has no validated referrer;
  // once the code has been validated it is persisted and every later visit
  // skips the gate by running the SAME post-code path directly
  // (attribution last-touch → profile check → intake|chat), so consent
  // (401 → re-consent) and corrupt-identity (400/404 → clear + full gate)
  // handling stay identical to the code-entry path. User decision (2026-11-11):
  // the code is a one-time action per browser, not a per-visit ritual.
  useEffect(() => {
    if (phase !== "boot") return;
    setConsentReentry(false);
    const storedId = readStoredNumber(STORAGE.referrerId);
    const storedName = window.localStorage.getItem(STORAGE.referrerName);
    if (storedId != null && storedName) {
      void handleAccessCodeValidated(storedId, storedName);
      return;
    }
    setPhase("access_code");
  }, [phase]);

  const persistIdentity = (id: number, convId: number | null) => {
    window.localStorage.setItem(STORAGE.customerId, String(id));
    setCustomerId(id);
    if (convId != null) {
      window.localStorage.setItem(STORAGE.conversationId, String(convId));
      setConversationId(convId);
    } else {
      window.localStorage.removeItem(STORAGE.conversationId);
      setConversationId(null);
    }
  };

  // Drops the persisted identity — used when the server proves it is
  // corrupt/unknown (attribution 400/404), so the full registration gate
  // starts from a clean slate.
  const clearIdentity = () => {
    window.localStorage.removeItem(STORAGE.customerId);
    window.localStorage.removeItem(STORAGE.conversationId);
    setCustomerId(null);
    setConversationId(null);
  };

  // 401 re-consent — ONE callback for both chat POSTs (sendMessage and
  // handleUploadImage in useChatTurns): the handler resolves the reply's
  // consent (or the cached/fetched fallback), then hands it here. The identity
  // is kept, consentReentry is set and the gate re-opens.
  const handleReconsent = (info: ConsentInfo | null) => {
    if (info) {
      setConsent(info);
      setConsentError(null);
    }
    setConsentReentry(true);
    setPhase("gate");
  };

  // No identity at turn time — the full-gate re-entry both handlers used
  // inline: consentReentry cleared → gate + consent reload.
  const handleIdentityMissing = () => {
    setConsentReentry(false);
    setPhase("gate");
    void loadConsent();
  };

  const {
    inputValue,
    setInputValue,
    sending,
    uploadingImage,
    sendMessage,
    handleSend,
    handleUploadImage,
    handleRequestAppointment,
  } = useChatTurns({
    customerId,
    conversationId,
    consent,
    persistIdentity,
    setMessages,
    fetchConsent,
    onReconsent: handleReconsent,
    onIdentityMissing: handleIdentityMissing,
  });

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending, scrollToBottom]);

  /**
   * multi-conversation T2 (S1) — open an existing conversation from the
   * sidebar: persist its id through the existing identity path, replace the
   * visible messages with the chosen thread's history and close the panel.
   */
  const handleSelectConversation = (id: number) => {
    setConversationsOpen(false);
    if (customerId == null || id === conversationId) return;
    setMessages([]);
    persistIdentity(customerId, id);
    void loadHistory(id, customerId);
  };

  /**
   * multi-conversation T2 (S3) — "Nueva conversación": POST an empty
   * conversation, then reset ONLY `vr_conversation_id` + the message list
   * (ODD S3: identity, consent and attribution keys are never touched).
   * The fresh thread id lives in state so the first message lands in the
   * conversation the POST just created — the existing persistIdentity path
   * re-persists it on the first successful turn. Resolves `false` on
   * failure so the panel can report it without resetting anything.
   */
  const handleNewConversation = async (): Promise<boolean> => {
    if (customerId == null) return false;
    try {
      const res = await fetch("/api/assistant/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { conversation_id?: unknown };
      const newId = data?.conversation_id;
      if (typeof newId !== "number" || !Number.isInteger(newId) || newId <= 0) return false;
      window.localStorage.removeItem(STORAGE.conversationId);
      setConversationId(newId);
      setMessages([]);
      setConversationsOpen(false);
      return true;
    } catch {
      return false;
    }
  };

  /**
   * Access code validated (access-code-once).
   *
   * Persists the validated referrer (vr_referrer_id / vr_referrer_name) so
   * the gate becomes one-time per browser; the boot effect replays this
   * same path on later visits without showing the gate.
   *
   * - Fresh visitor (no customer_id): full registration gate, unchanged.
   * - Returning visitor: POST /assistant/attribution (last-touch). Branches:
   *   200 → consent is current and the referrer was recorded → profile
   *   check decides `intake` vs `chat` (same degraded rule as before: only
   *   an explicit "no profile" routes to intake, an errored check keeps
   *   chat so a flaky server never blocks a returning customer);
   *   401 → CONSENT_REQUIRED → re-consent gate, identity KEPT (stale
   *   consent is not a corrupt identity);
   *   400/404 → corrupt identity → clear localStorage → full gate;
   *   network error → the code was asked and entered, but recording it is
   *   best-effort: degrade to the profile check instead of blocking (same
   *   philosophy as the profile/history fetches) — decision recorded in
   *   odd/tasks/access-code-always.md.
   */
  const handleAccessCodeValidated = async (id: number, name: string) => {
    // Last-touch: the freshly validated referrer REPLACES the previous one.
    setReferrerId(id);
    setReferrerName(name);
    // Persist the validated code: this is what makes the gate one-time
    // (the boot effect skips straight into this path on later visits).
    window.localStorage.setItem(STORAGE.referrerId, String(id));
    window.localStorage.setItem(STORAGE.referrerName, name);

    if (customerId == null) {
      setConsentReentry(false);
      setPhase("gate");
      void loadConsent();
      return;
    }

    let res: Response;
    try {
      res = await fetch("/api/assistant/attribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId, referrer_id: id }),
      });
    } catch {
      // Network error: attribution is best-effort for this visit; never
      // block a returning customer over it (see docblock above).
      const exists = await fetchProfileExists(customerId);
      if (exists === false) {
        setPhase("intake");
        return;
      }
      setPhase("chat");
      setMessages([{ sender: "agent", text: GREETING }]);
      if (conversationId != null) void loadHistory();
      return;
    }

    if (res.ok) {
      const exists = await fetchProfileExists(customerId);
      if (exists === false) {
        setPhase("intake");
        return;
      }
      setPhase("chat");
      setMessages([{ sender: "agent", text: GREETING }]);
      if (conversationId != null) void loadHistory();
      return;
    }

    if (res.status === 401) {
      // Stale consent → re-consent before any attribution is written.
      // The identity stays: the customer exists, only the consent text
      // moved on.
      setConsentReentry(true);
      setPhase("gate");
      void loadConsent();
      return;
    }

    // 400 (invalid customer_id) / 404 (unknown customer): the stored
    // identity is corrupt — clear it and start the full registration.
    clearIdentity();
    setConsentReentry(false);
    setPhase("gate");
    void loadConsent();
  };

  const handleConsentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (consent == null) return;
    setConsentError(null);

    if (!agreed) {
      setConsentError("Debes aceptar el consentimiento informado para continuar.");
      return;
    }
    if (!name.trim() || !email.trim() || !phone.trim()) {
      setConsentError("Nombre, correo electrónico y teléfono son obligatorios.");
      return;
    }

    setConsentLoading(true);
    try {
      const res = await fetch("/api/assistant/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: formatPhone(phoneCode, phone),
          referrer_phone: referrerPhone.trim() ? formatPhone(referrerCode, referrerPhone) : null,
          referrer_id: referrerId,
          consent_version: consent.version,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as { customer_id: number };
        window.localStorage.setItem("vr_consent_version", String(consent.version));
        consentedVersion.current = consent.version;
        const keepConv = consentReentry && conversationId != null ? conversationId : null;
        persistIdentity(data.customer_id, keepConv);
        // A freshly registered customer has no intake profile yet, so the
        // questionnaire runs next; only a confirmed profile skips it. If the
        // check fails we still run the intake: a new registration cannot have
        // a profile and re-submitting one is a harmless upsert. The opening
        // bubble is seeded only when chat opens directly — the questionnaire
        // path posts its own profile-aware greeting (S5).
        const hasProfile = await fetchProfileExists(data.customer_id);
        if (hasProfile === true && keepConv == null) {
          setMessages([{ sender: "agent", text: GREETING }]);
        }
        setPhase(hasProfile === true ? "chat" : "intake");
      } else if (res.status === 409) {
        setConsentError(
          "Ya existe una cuenta con ese correo o teléfono y el consentimiento no pudo renovarse automáticamente. Contáctanos para actualizar tus datos o inténtalo con otro correo.",
        );
      } else {
        setConsentError(
          "No pudimos completar el registro. Revisa los datos e inténtalo de nuevo.",
        );
      }
    } catch {
      setConsentError("No pudimos conectar con el servidor. Inténtalo de nuevo en unos momentos.");
    } finally {
      setConsentLoading(false);
    }
  };

  /**
   * T3 — persists the completed intake (snake_case wire shape) and only then
   * opens the chat. On failure it resolves `false`: we must NOT enter chat
   * with an unsaved profile, because the answers would be lost and every
   * reply would be generated without the PERFIL DEL USUARIO prompt block.
   */
  const handleIntakeComplete = async (next: IntakeProfile): Promise<boolean> => {
    if (customerId == null) return false;
    try {
      const res = await fetch("/api/assistant/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_id: customerId,
          sex: next.sex,
          age: next.age === "" ? null : Number(next.age),
          goal: next.goal,
          diet: next.diet,
          activity: next.activity,
          sleep: next.sleep,
          stress: next.stress,
          open_note: next.openNote,
          // intake-health-data S1/S3/S4 — optional numbers (comma decimal
          // accepted) and the comma-joined conditions / allergy detail.
          weight: parseOptionalNumber(next.weight),
          height: parseOptionalNumber(next.height),
          conditions: next.conditions,
          allergies: next.conditions.split(", ").includes("Alergias") ? next.allergies : "",
        }),
      });
      if (!res.ok) return false;
    } catch {
      return false;
    }
    setProfile(next);
    const note = next.openNote.trim();
    const fresh = messages.length === 0;
    // Keep an already-restored conversation; otherwise open with the
    // profile-aware S5 greeting that asks about the customer's ailments.
    setMessages((prev) =>
      prev.length > 0 ? prev : [{ sender: "agent", text: buildIntakeGreeting(next) }],
    );
    setPhase("chat");
    if (fresh && note !== "") {
      // The concern they just typed becomes their first message: the agent
      // engages from the full profile (the note rides in profileBlock),
      // either asking follow-up questions or recommending — degraded to the
      // standard error line if /assistant/ask fails, never blocking the chat.
      void sendMessage(note);
    }
    return true;
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* multi-conversation T2 — in-flow sidebar at md+, slide-in drawer
          below md (fixed + backdrop); mounted only while open. */}
      {phase === "chat" && customerId != null && conversationsOpen && (
        <ConversationSidebar
          customerId={customerId}
          currentConversationId={conversationId}
          currentMessages={messages}
          onClose={() => setConversationsOpen(false)}
          onSelect={handleSelectConversation}
          onNewConversation={handleNewConversation}
        />
      )}

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <ChatHeader
          onClose={() => onClose?.()}
          onToggleConversations={
            phase === "chat" && customerId != null
              ? () => setConversationsOpen((open) => !open)
              : undefined
          }
          conversationsOpen={conversationsOpen}
        />

      {phase === "access_code" && (
        <AccessCodeGate onValidated={handleAccessCodeValidated} />
      )}

      {phase === "gate" && (
        <RegistrationGate
          consent={consent}
          consentLoading={consentLoading}
          consentError={consentError}
          consentReentry={consentReentry}
          name={name}
          email={email}
          phone={phone}
          phoneCode={phoneCode}
          referrerPhone={referrerPhone}
          referrerCode={referrerCode}
          agreed={agreed}
          onNameChange={setName}
          onEmailChange={setEmail}
          onPhoneChange={setPhone}
          onPhoneCodeChange={setPhoneCode}
          onReferrerPhoneChange={setReferrerPhone}
          onReferrerCodeChange={setReferrerCode}
          onAgreedChange={setAgreed}
          onSubmit={handleConsentSubmit}
        />
      )}

      {phase === "intake" && (
        <ChatIntake profile={profile} onChange={setProfile} onComplete={handleIntakeComplete} />
      )}

      {phase === "chat" && (
        <>
          <ChatMessages
            messages={messages}
            sending={sending}
            scrollRef={scrollRef}
            videos={videos}
            products={products}
            onOpenAssessment={onOpenAssessment}
            onRequestAppointment={handleRequestAppointment}
          />
          <ChatInput
            inputValue={inputValue}
            sending={sending}
            onInputChange={setInputValue}
            onSend={handleSend}
            onUploadImage={handleUploadImage}
            uploading={uploadingImage}
          />
        </>
      )}
      </div>
    </div>
  );
}
