import { AlertCircle } from "lucide-react";
import type { IntakeProfile } from "./types";
import { ChipGroup } from "./ChipGroup";
import {
  ACTIVITIES,
  AGE_PLACEHOLDER,
  ALLERGY_CONDITION,
  ALLERGY_PLACEHOLDER,
  CONDITIONS,
  DIET_LABELS,
  DIETS,
  GOALS,
  HEIGHT_PLACEHOLDER,
  NO_CONDITION,
  OPEN_NOTE_PLACEHOLDER,
  SEX_CHIP_LABELS,
  SLEEP_RANGES,
  STRESS_LEVELS,
  WEIGHT_PLACEHOLDER,
  inputCls,
} from "./intakeData";

/**
 * The six intake steps as pure step content. ChatIntake owns the phase, the
 * header, the hint, the footer nav and the save state; this component only
 * renders the `step === N` branch for the current step. `error` is the
 * save-failure message kept by ChatIntake and is rendered only by the
 * step-6 branch.
 */
export function IntakeStepContent({
  step,
  profile,
  update,
  error,
}: {
  step: number;
  profile: IntakeProfile;
  update: (patch: Partial<IntakeProfile>) => void;
  error: string | null;
}) {
  return (
    <>
      {step === 1 && (
        <div>
          <label className="text-xs text-stone-600">
            Tu edad
            <input
              type="text"
              inputMode="numeric"
              value={profile.age}
              onChange={(e) => update({ age: e.target.value })}
              placeholder={AGE_PLACEHOLDER}
              className={inputCls}
            />
          </label>
          {/* S4 — this rule belongs to the age field; it used to sit under
              the Sexo chips, where it read as a non sequitur. */}
          <p className="mt-1 text-[11px] text-stone-400">Edad entre 1 y 120 años.</p>
          {/* intake-health-data S1 — optional body data, same input style.
              A filled value must be in range (see missingFields), empty is
              always valid: these fields never block the flow. */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs text-stone-600">
              Peso (kg)
              <input
                type="text"
                inputMode="decimal"
                value={profile.weight}
                onChange={(e) => update({ weight: e.target.value })}
                placeholder={WEIGHT_PLACEHOLDER}
                className={inputCls}
              />
            </label>
            <label className="text-xs text-stone-600">
              Altura (m)
              <input
                type="text"
                inputMode="decimal"
                value={profile.height}
                onChange={(e) => update({ height: e.target.value })}
                placeholder={HEIGHT_PLACEHOLDER}
                className={inputCls}
              />
            </label>
          </div>
          <p className="mt-1 text-[11px] text-stone-400">Peso y altura opcionales.</p>
          <div className="mt-3">
            <ChipGroup
              label="Sexo"
              options={["F", "M"]}
              labels={SEX_CHIP_LABELS}
              value={profile.sex}
              onSelect={(option) => update({ sex: option as IntakeProfile["sex"] })}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <h3 className="text-sm font-medium text-stone-800 mb-1">Objetivos principales</h3>
          <p className="text-xs text-stone-500 mb-3">¿Qué te gustaría mejorar?</p>
          {/* S4 — the heading already says "Objetivos principales", so the chip
              group keeps it as aria-label only (it used to print it twice). */}
          <ChipGroup
            label="Objetivos principales"
            hideLabel
            multi
            options={GOALS}
            value={profile.goal}
            onSelect={(option) => update({ goal: option })}
          />
        </div>
      )}

      {step === 3 && (
        <div>
          <h3 className="text-sm font-medium text-stone-800 mb-3">Hábitos</h3>
          <ChipGroup
            label="Dieta"
            options={DIETS}
            labels={DIET_LABELS}
            value={profile.diet}
            onSelect={(option) => update({ diet: option })}
          />
          <ChipGroup
            label="Actividad física"
            options={ACTIVITIES}
            value={profile.activity}
            onSelect={(option) => update({ activity: option })}
          />
        </div>
      )}

      {step === 4 && (
        <div>
          <h3 className="text-sm font-medium text-stone-800 mb-3">Sueño y estrés</h3>
          <ChipGroup
            label="Sueño"
            options={SLEEP_RANGES}
            value={profile.sleep}
            onSelect={(option) => update({ sleep: option })}
          />
          <ChipGroup
            label="Estrés"
            options={STRESS_LEVELS}
            value={profile.stress}
            onSelect={(option) => update({ stress: option })}
          />
        </div>
      )}

      {step === 5 && (
        <div>
          <h3 className="text-sm font-medium text-stone-800 mb-1">Salud</h3>
          <p className="text-xs text-stone-500 mb-3">
            ¿Tienes alguna de estas condiciones? (opcional, puedes elegir varias)
          </p>
          <ChipGroup
            label="Condiciones de salud"
            hideLabel
            multi
            exclusiveTag={NO_CONDITION}
            options={CONDITIONS}
            value={profile.conditions}
            onSelect={(option) => update({ conditions: option })}
          />
          {/* intake-health-data S4 — the detail field only exists while the
              "Alergias" chip is selected, and the health step refuses to
              advance without it (missingFields case 5). */}
          {profile.conditions.split(", ").includes(ALLERGY_CONDITION) && (
            <label className="text-xs text-stone-600 block mt-1">
              ¿Alergia a qué?
              <input
                type="text"
                value={profile.allergies}
                onChange={(e) => update({ allergies: e.target.value })}
                placeholder={ALLERGY_PLACEHOLDER}
                className={inputCls}
              />
            </label>
          )}
        </div>
      )}

      {step === 6 && (
        <div>
          <h3 className="text-sm font-medium text-stone-800 mb-1">Pregunta abierta</h3>
          <p className="text-xs text-stone-500 mb-3">
            Cuéntanos con tus palabras si algo te preocupa.
          </p>
          <textarea
            value={profile.openNote}
            onChange={(e) => update({ openNote: e.target.value })}
            placeholder={OPEN_NOTE_PLACEHOLDER}
            rows={4}
            className={inputCls}
          />
          {error && (
            <div className="flex items-start gap-1.5 mt-3 text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg p-2">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
