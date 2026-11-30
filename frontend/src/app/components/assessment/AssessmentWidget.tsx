import React, { useState, useEffect, useCallback } from "react";
import { ClipboardCheck, X, Loader2 } from "lucide-react";
import { Progress } from "../ui/progress";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "../ui/dialog";

import { AssessmentWelcome } from "./AssessmentWelcome";
import { AssessmentSymptoms } from "./AssessmentSymptoms";
import { AssessmentResults } from "./AssessmentResults";
import { AssessmentResultsFooter } from "./AssessmentResultsFooter";
import { AccessCodeGate } from "../AccessCodeGate";
import { QuestionnaireData, CalculateResponse, AssessmentSaved, SYMPTOMS_PER_STEP } from "./types";
import { persistReferrer, readStoredReferrer, readStoredCustomerId } from "./storage";

/**
 * Prevention Assessment Widget — controlled wizard modal.
 *
 * T4: the widget no longer owns an `isOpen` state nor renders the floating
 * "Prevenición" button (single-button UX — the chat owns the entry point).
 * The parent passes `open` and receives `onClose`; when `open === false`
 * nothing is rendered.
 *
 * Flow:
 * 0. Access code gate (referrer tracking)
 * 1. Welcome: patient data (name, sex, age)
 * 2. Symptoms: grouped ~12 per step, checkbox SI/NO
 * 3. Results: nutrient scores + recommendations + PDF/email
 */

export interface AssessmentWidgetProps {
  /** Whether the wizard modal is visible. */
  open: boolean;
  /** Requested by the X button and the backdrop click. */
  onClose: () => void;
}

export function AssessmentWidget({ open, onClose }: AssessmentWidgetProps) {
  const [phase, setPhase] = useState<"access_code" | "loading" | "welcome" | "symptoms" | "calculating" | "results">("access_code");
  const [questionnaire, setQuestionnaire] = useState<QuestionnaireData | null>(null);

  // S3a — control that had focus when the dialog opened; focus returns to
  // it on close (Radix's built-in restore targets DialogTrigger, which a
  // controlled dialog with an external trigger does not have).
  const returnFocusRef = React.useRef<HTMLElement | null>(null);

  // Access code state
  const [referrerId, setReferrerId] = useState<number | null>(null);
  const [referrerName, setReferrerName] = useState<string | null>(null);

  // Patient data
  const [patientName, setPatientName] = useState("");
  const [patientSex, setPatientSex] = useState<"M" | "F" | "">("");
  const [patientAge, setPatientAge] = useState("");

  // Symptoms
  const [currentStep, setCurrentStep] = useState(0);
  const [responses, setResponses] = useState<Map<number, boolean>>(new Map());

  // Results
  const [results, setResults] = useState<CalculateResponse | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [expandedNutrient, setExpandedNutrient] = useState<string | null>(null);

  // Load questionnaire after access code validation
  const loadQuestionnaire = useCallback(() => {
    setPhase("loading");
    fetch("/api/assessment/questionnaire")
      .then((r) => {
        // A non-2xx body must NOT be stored as the questionnaire — it used
        // to crash the wizard on render (questionnaire.symptoms undefined).
        if (r.ok === false) throw new Error(`questionnaire HTTP ${r.status}`);
        return r.json();
      })
      .then((data: QuestionnaireData) => {
        setQuestionnaire(data);
        setPhase("welcome");
      })
      .catch(() => {
        setTimeout(() => window.location.reload(), 2000);
      });
  }, []);

  // Access code validated → remember the code (one-time gate) and load the
  // questionnaire. Persisted so future visits — chat or assessment — skip
  // the gate entirely.
  const handleAccessCodeValidated = (id: number, name: string) => {
    setReferrerId(id);
    setReferrerName(name);
    persistReferrer(id, name);
    loadQuestionnaire();
  };

  // Access-code-once: with a validated referrer stored in this browser the
  // gate never shows again — boot straight into the questionnaire. Only
  // when the wizard is actually open (ChatPage mounts it closed).
  useEffect(() => {
    if (!open || phase !== "access_code") return;
    const stored = readStoredReferrer();
    if (!stored) return;
    setReferrerId(stored.id);
    setReferrerName(stored.name);
    loadQuestionnaire();
  }, [phase, loadQuestionnaire, open]);

  // Calculate steps
  const symptomSteps = questionnaire
    ? Array.from(
        { length: Math.ceil(questionnaire.symptoms.length / SYMPTOMS_PER_STEP) },
        (_, i) => questionnaire.symptoms.slice(i * SYMPTOMS_PER_STEP, (i + 1) * SYMPTOMS_PER_STEP),
      )
    : [];
  const totalSteps = symptomSteps.length;
  const progress = ((currentStep + 1) / (totalSteps + 1)) * 100;

  // Toggle symptom
  const toggleSymptom = useCallback((symptomId: number) => {
    setResponses((prev) => {
      const next = new Map(prev);
      next.set(symptomId, !next.get(symptomId));
      return next;
    });
  }, []);

  // Calculate scores
  const handleCalculate = useCallback(async () => {
    setPhase("calculating");
    const responseArray = Array.from(responses.entries()).map(
      ([symptomId, answered]) => ({ symptomId, answered }),
    );

    try {
      const calcRes = await fetch("/api/assessment/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ responses: responseArray }),
      });
      const calcData: CalculateResponse = await calcRes.json();
      setResults(calcData);

      const saveRes = await fetch("/api/assessment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName,
          patientSex,
          patientAge: Number(patientAge),
          responses: responseArray,
          referrer_id: referrerId,
        }),
      });
      const saveData: AssessmentSaved = await saveRes.json();
      setSavedId(saveData.id);

      setPhase("results");
    } catch {
      setPhase("welcome");
    }
  }, [responses, patientName, patientSex, patientAge, referrerId]);

  // Can proceed from welcome?
  const canStart = patientName.trim().length > 0 && patientSex !== "" && patientAge !== "";

  const handleReset = () => {
    setPhase("access_code");
    setReferrerId(null);
    setReferrerName(null);
    setCurrentStep(0);
    setResponses(new Map());
    setResults(null);
    setSavedId(null);
  };

  // T6c — discovery: with a stored chat identity the results CTA reuses the
  // chat's appointment dialog; without one it links to /#booking (the landing
  // form that offers the tamizaje motive after T6a). Read per render so a
  // stale/corrupt key can never route into a dead dialog.
  const storedCustomerId = readStoredCustomerId();

  // T4 — controlled: closed means no DOM at all (the parent owns the open
  // state; the standalone floating button was removed).
  if (!open) {
    return null;
  }

  // S3 (feature ui-optimization) — the hand-rolled motion.div modal becomes
  // an accessible dialog on the existing Radix primitive (ui/dialog.tsx):
  // role="dialog", aria-modal, focus trap, Escape-to-close and focus
  // restoration to the triggering control come from Radix. Adaptations to
  // the wrapper, all class-level, keep the visible layout identical:
  // - positioning classes mirror the old motion.div (mobile inset-4,
  //   centered 500px card on sm+); the wrapper's translate is neutralized
  //   on mobile and re-applied under sm:
  // - the wrapper's built-in absolute X (English sr-only label, unstyleable
  //   tap area) is hidden via [&>button]:hidden — the header renders its own
  //   DialogClose with the Spanish label "Cerrar evaluación" and a ~44px
  //   tap area (p-3 around the 20px icon, negative margins keep the header
  //   rhythm unchanged).
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-modal="true"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Dispatched before focus moves into the dialog: document.activeElement
          // is still the control that opened the wizard.
          returnFocusRef.current = document.activeElement as HTMLElement | null;
        }}
        onCloseAutoFocus={(event) => {
          // Restore focus to the opener and skip Radix's trigger-only restore.
          returnFocusRef.current?.focus?.();
          event.preventDefault();
        }}
        className="fixed top-4 right-4 bottom-4 left-4 translate-x-0 translate-y-0 bg-white rounded-2xl shadow-2xl z-50 flex flex-col overflow-hidden p-0 gap-0 border-0 max-w-none [&>button]:hidden sm:top-1/2 sm:left-1/2 sm:right-auto sm:bottom-auto sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[500px] sm:max-h-[85vh] sm:max-w-none"
      >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b shrink-0">
              <div className="flex items-center gap-2">
                <ClipboardCheck size={20} className="text-emerald-600" aria-hidden="true" />
                <DialogTitle asChild>
                  <h2 className="font-semibold text-lg">Evaluación de Prevención</h2>
                </DialogTitle>
              </div>
              <DialogClose asChild>
                <button
                  aria-label="Cerrar evaluación"
                  className="p-3 -my-2 -mr-2 rounded-full hover:bg-stone-100 flex items-center justify-center"
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </DialogClose>
            </div>

            {/* Progress bar */}
            {phase === "symptoms" && (
              <div className="px-6 pt-4 shrink-0">
                <div className="flex justify-between text-sm text-stone-500 mb-2">
                  <span>Paso {currentStep + 1} de {totalSteps}</span>
                  <span>
                    {Array.from(responses.values()).filter(Boolean).length} /
                    {questionnaire?.symptoms.length} síntomas
                  </span>
                </div>
                <Progress value={progress} className="h-2" />
              </div>
            )}

            {/* Content */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {phase === "access_code" && (
                <AccessCodeGate onValidated={handleAccessCodeValidated} />
              )}

              {phase === "loading" && (
                <div className="flex items-center justify-center h-64">
                  <Loader2 className="animate-spin text-emerald-600" size={32} />
                </div>
              )}

              {phase === "welcome" && (
                <AssessmentWelcome
                  patientName={patientName}
                  patientSex={patientSex}
                  patientAge={patientAge}
                  onNameChange={setPatientName}
                  onSexChange={setPatientSex}
                  onAgeChange={setPatientAge}
                />
              )}

              {phase === "symptoms" && symptomSteps[currentStep] && (
                <AssessmentSymptoms
                  symptoms={symptomSteps[currentStep]}
                  responses={responses}
                  onToggle={toggleSymptom}
                />
              )}

              {phase === "calculating" && (
                <div className="flex flex-col items-center justify-center h-64 gap-4">
                  <Loader2 className="animate-spin text-emerald-600" size={40} />
                  <p className="text-stone-600">Calculando resultados...</p>
                </div>
              )}

              {phase === "results" && results && (
                <AssessmentResults
                  results={results.results}
                  recommendations={results.recommendations}
                  productRecommendations={results.productRecommendations}
                  expandedNutrient={expandedNutrient}
                  onToggleNutrient={(id) =>
                    setExpandedNutrient(expandedNutrient === id ? null : id)
                  }
                />
              )}
            </div>

            {/* Footer */}
            <AssessmentResultsFooter
              phase={phase}
              setPhase={setPhase}
              canStart={canStart}
              currentStep={currentStep}
              setCurrentStep={setCurrentStep}
              totalSteps={totalSteps}
              handleCalculate={handleCalculate}
              savedId={savedId}
              storedCustomerId={storedCustomerId}
              onReset={handleReset}
            />
      </DialogContent>
    </Dialog>
  );
}
