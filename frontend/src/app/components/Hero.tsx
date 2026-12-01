import React from "react";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { CHAT_PUBLIC_URL } from "./chat/chatDestination";

/**
 * S1 (odd/tasks/chat-intake-ux.md) — the primary CTA opens the chat route.
 * S6 (odd/tasks/landing-pilares.md) — artboard 01: the hero runs as a single
 * editorial column. It no longer carries an index of the three fronts; the
 * fronts survive as the kicker line and as the offering described below.
 */
export function Hero() {
  return (
    <section
      id="inicio"
      aria-labelledby="hero-title"
      className="relative overflow-hidden bg-landing-surface text-landing-text"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 -top-32 w-[560px] h-[560px] rounded-full bg-[radial-gradient(circle_at_35%_35%,rgba(31,75,63,0.16),transparent_62%)]"
      />

      <div className="relative mx-auto max-w-7xl px-6 md:px-12 pt-24 md:pt-32 pb-16 md:pb-20">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="max-w-3xl"
        >
          <p className="flex items-center gap-3 text-xs uppercase tracking-[0.16em] text-landing-accent mb-6">
            <span aria-hidden="true" className="inline-block w-6 h-px bg-landing-accent" />
            Salud preventiva · Cabello · Piel
          </p>

          <h1
            id="hero-title"
            className="font-serif text-4xl md:text-6xl leading-[1.06] tracking-tight mb-6 max-w-[18ch]"
          >
            Tres formas de cuidarte, un mismo lugar.
          </h1>

          <p className="text-lg text-landing-text-soft max-w-[52ch] mb-9">
            Evaluación preventiva, nutrición para el cabello y cuidado de la
            piel desde adentro. Sin vueltas: te decimos qué te falta, con qué se
            cubre y cuánto cuesta.
          </p>

          <a
            href={CHAT_PUBLIC_URL}
            className="inline-flex items-center justify-center gap-2 min-h-12 px-7 rounded-full bg-landing-accent-deep text-white text-sm font-medium hover:bg-landing-accent transition-colors"
          >
            Empezar la evaluación
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
        </motion.div>
      </div>
    </section>
  );
}
