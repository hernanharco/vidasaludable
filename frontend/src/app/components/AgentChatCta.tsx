import React from "react";
import { useNavigate } from "react-router";
import { Sparkles, ArrowRight } from "lucide-react";

/**
 * S5/T13 (odd/tasks/landing-pilares.md) — the three-fronts section gets its
 * own entry point to the agent chat. Until now the landing only offered the
 * floating ChatLauncher; this block closes `#pilares` with a real, in-flow CTA.
 *
 * Navigation follows ChatLauncher.tsx: `useNavigate` + `navigate("/chat")` on
 * a `<button type="button">` — an action, not a document link, so no `<a>`.
 *
 * Visual: only the landing tokens of theme.css — the band sits on
 * `bg-landing-accent-deep` (white reads 5.7:1 on it), divided from the last
 * station by `border-landing-line`, heading in `font-serif`, pill button with
 * `min-h-12 rounded-full`. The paragraph uses plain `text-white` (5.7:1) rather
 * than `text-white/80`, which blends to ~4.3:1 on #9d5227 and would fall under
 * the 4.5:1 floor for body text.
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
          onClick={() => navigate("/chat")}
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
