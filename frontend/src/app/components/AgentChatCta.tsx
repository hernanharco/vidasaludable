import React from "react";
import { useNavigate } from "react-router";
import { Sparkles, ArrowRight } from "lucide-react";
import { CHAT_PATH } from "./chat/chatDestination";

/**
 * S5/T13 (odd/tasks/landing-pilares.md) — the landing's in-flow entry point to
 * the agent chat. It renders as a full-width band that closes the method
 * section and sits before the services; it has no anchor id of its own, so
 * nothing links to it by fragment.
 *
 * Navigation follows ChatLauncher.tsx: `useNavigate` + a router path on a
 * `<button type="button">` — an action, not a document link, so no `<a>`. The
 * destination comes from `chatDestination`, so the hero's anchor and this
 * button cannot drift apart.
 *
 * Visual: the band sits on `bg-landing-accent-deep`, which theme.css defines as
 * #14332c; white on it reads 13.6:1, so the paragraph stays plain `text-white`
 * rather than an alpha blend that would drop it near the 4.5:1 floor. Heading
 * in `font-serif`, pill button with `min-h-12 rounded-full`, top rule in
 * `border-landing-line`.
 */
export function AgentChatCta() {
  const navigate = useNavigate();

  return (
    <div className="bg-landing-accent-deep text-white border-t border-landing-line">
      <div className="mx-auto max-w-7xl px-6 md:px-12 py-14 md:py-16 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="max-w-xl">
          <h3 className="font-serif text-3xl md:text-4xl leading-tight tracking-tight">
            No tienes que decidir solo
          </h3>
          <p className="mt-4 text-sm md:text-base max-w-[60ch]">
            El agente te ofrece el chequeo de 95 síntomas, lee tu caso y te dice
            qué producto del catálogo corresponde a cada frente.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate(CHAT_PATH)}
          className="inline-flex items-center justify-center gap-2 min-h-12 px-7 rounded-full bg-white text-landing-accent text-sm font-medium transition-opacity hover:opacity-90 shrink-0"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          Hablar con el agente
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
