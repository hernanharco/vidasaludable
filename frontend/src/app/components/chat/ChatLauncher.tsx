import React from "react";
import { useNavigate } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { Sparkles } from "lucide-react";
import { CHAT_PATH } from "./chatDestination";

/**
 * T3 chat-ui-redesign — the single floating entry point for the AI.
 *
 * Replaces the old ChatWidget launcher: instead of opening an in-page popup,
 * it navigates to the dedicated `/chat` route. The Sparkles icon + "Haz tu
 * Análisis" label signal "an AI that analyzes" — no speech bubble, no
 * human-advisor copy. Visual weight and position match the previous launcher
 * so the landing does not shift.
 *
 * The button bobs continuously (y: 0 -> -8px -> 0) to invite the click; the
 * bob is disabled when the user asks for reduced motion.
 *
 * Below `sm` the label is hidden, so the button collapses to a compact 48px
 * circle tucked tighter into the corner (`bottom-4 right-4`). That matters:
 * at 320-360px the landing CTAs are nearly full-bleed, and a 56px pill at
 * `bottom-6 right-6` sat on top of "Comienza tu plan preventivo".
 */
export function ChatLauncher() {
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.button
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      animate={prefersReducedMotion ? undefined : { y: [0, -8, 0] }}
      transition={
        prefersReducedMotion ? undefined : { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
      }
      onClick={() => navigate(CHAT_PATH)}
      aria-label="Haz tu Análisis"
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 h-12 w-12 sm:h-14 sm:w-auto sm:px-5 bg-landing-accent-deep text-white rounded-full shadow-lg flex items-center justify-center gap-2 hover:bg-landing-accent transition-colors focus:outline-none focus:ring-4 focus:ring-landing-accent/40"
    >
      <Sparkles className="w-6 h-6" />
      {/* Label is desktop-only: hidden on small screens to keep the pill compact */}
      <span className="hidden sm:inline text-sm font-medium">Haz tu Análisis</span>
    </motion.button>
  );
}
