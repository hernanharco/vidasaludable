import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { IntakeProfile } from "./types";
import { TOTAL_STEPS, backBtnCls, nextBtnCls } from "./intakeData";
import { isStepComplete, missingHint } from "./intakeValidation";
import { IntakeStepContent } from "./IntakeSteps";

/**
 * ChatIntake — the 5-step deterministic questionnaire (no LLM) shown the
 * first time a customer reaches the chat, i.e. when the server has no
 * profile for them yet.
 *
 * The widget owns the phase and the persistence: this component only collects
 * the answers and reports them through `onComplete`, which resolves `true`
 * only after the profile was saved. A `false` answer keeps the user on the
 * final step with an inline error so they can retry without losing data.
 */

interface ChatIntakeProps {
  profile: IntakeProfile;
  onChange: (next: IntakeProfile) => void;
  onComplete: (profile: IntakeProfile) => Promise<boolean>;
}

export function ChatIntake({ profile, onChange, onComplete }: ChatIntakeProps) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<IntakeProfile>) => onChange({ ...profile, ...patch });
  const hint = missingHint(step, profile);

  const handleComplete = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const saved = await onComplete(profile);
    if (!saved) {
      setError("No pudimos guardar tus respuestas. Comprueba la conexión e inténtalo de nuevo.");
    }
    setSaving(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 bg-stone-50 flex flex-col">
      {/* S2 — bounded, centered column. At 1440×900 the old full-width panel
          rendered a thin strip of form, ~700px of empty background and
          "Siguiente" anchored to the bottom of the viewport. */}
      <div className="w-full max-w-lg mx-auto my-auto flex flex-col">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="font-semibold text-stone-800 text-sm">Cuéntanos sobre ti</h2>
          <span className="text-[11px] text-stone-400">
            Paso {step} de {TOTAL_STEPS}
          </span>
        </div>

        <IntakeStepContent step={step} profile={profile} update={update} error={error} />

        {/* S3 — while a step cannot advance, say what is missing right next
            to the greyed-out button instead of leaving a dead screen. */}
        {hint && (
          <p
            role="status"
            className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2"
          >
            {hint}
          </p>
        )}

        <div className="pt-4 flex gap-2">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              disabled={saving}
              className={backBtnCls}
            >
              <ChevronLeft className="w-4 h-4" />
              Atrás
            </button>
          )}
          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              disabled={!isStepComplete(step, profile)}
              className={nextBtnCls}
            >
              Siguiente
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button type="button" onClick={handleComplete} disabled={saving} className={nextBtnCls}>
              {saving ? "Guardando..." : "Mis recomendaciones"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
