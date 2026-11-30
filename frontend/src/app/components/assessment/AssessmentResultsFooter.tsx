import { useState, useCallback } from "react";
import { ChevronRight, ChevronLeft, Check, Loader2, Mail, Calendar } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { CheckCircle2 } from "lucide-react";
import { CitaAppointmentButton } from "../chat/CitaAppointmentButton";
import { readStoredCustomerId, readServerError, CONNECTION_ERROR } from "./storage";

type Phase = "access_code" | "loading" | "welcome" | "symptoms" | "calculating" | "results";

/**
 * Footer of the assessment dialog — one block per wizard phase (welcome,
 * symptoms, results). Owns the email reply state (`email`/`emailSending`/
 * `emailSent`) and the `handleSendEmail`/`handleRequestAppointment` actions;
 * everything that resets or advances the wizard itself stays in the widget
 * and crosses the boundary as a prop.
 */
export interface AssessmentResultsFooterProps {
  phase: Phase;
  setPhase: (next: Phase) => void;
  canStart: boolean;
  currentStep: number;
  setCurrentStep: (updater: (current: number) => number) => void;
  totalSteps: number;
  handleCalculate: () => void;
  savedId: string | null;
  storedCustomerId: number | null;
  /** Widget-owned reset: clears phase, referrer, step, responses, results and savedId. */
  onReset: () => void;
}

export function AssessmentResultsFooter({
  phase,
  setPhase,
  canStart,
  currentStep,
  setCurrentStep,
  totalSteps,
  handleCalculate,
  savedId,
  storedCustomerId,
  onReset,
}: AssessmentResultsFooterProps) {
  const [email, setEmail] = useState("");
  const [emailSending, setEmailSending] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  // Send email
  const handleSendEmail = useCallback(async () => {
    if (!savedId || !email.includes("@")) return;
    setEmailSending(true);
    try {
      const res = await fetch(`/api/assessment/${savedId}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.ok) setEmailSent(true);
    } catch {
      // ignore
    } finally {
      setEmailSending(false);
    }
  }, [savedId, email]);

  /**
   * T6c — appointment POST behind the results CTA: same endpoint, payload
   * ({customer_id, reason}) and toast copy as ChatSession's lifted `[CITA]`
   * handler (chat behavior untouched). The wizard owns its own fetches, so
   * the request lives here with a fresh identity read at click time.
   * Resolves true on 2xx — the card flips to its confirmed state.
   */
  const handleRequestAppointment = useCallback(async (reason: string): Promise<boolean> => {
    const customerId = readStoredCustomerId();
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
  }, []);

  // Resets the wizard (onReset) plus the state this footer owns. Both must run
  // in the same synchronous handler, in this order: the wizard reset does not
  // know about the email state that now lives here.
  const reset = () => {
    onReset();
    setEmail("");
    setEmailSent(false);
  };

  return (
    <div className="px-6 py-4 border-t bg-stone-50 shrink-0">
      {phase === "welcome" && (
        <Button
          onClick={() => setPhase("symptoms")}
          disabled={!canStart}
          className="w-full bg-emerald-600 hover:bg-emerald-700"
        >
          Comenzar Evaluación
          <ChevronRight size={16} className="ml-2" />
        </Button>
      )}

      {phase === "symptoms" && (
        <div className="flex gap-2">
          {currentStep > 0 && (
            <Button
              variant="outline"
              onClick={() => setCurrentStep((s) => s - 1)}
              className="flex-1"
            >
              <ChevronLeft size={16} className="mr-2" />
              Anterior
            </Button>
          )}
          {currentStep < totalSteps - 1 ? (
            <Button
              onClick={() => setCurrentStep((s) => s + 1)}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700"
            >
              Siguiente
              <ChevronRight size={16} className="ml-2" />
            </Button>
          ) : (
            <Button
              onClick={handleCalculate}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700"
            >
              <Check size={16} className="mr-2" />
              Ver Resultados
            </Button>
          )}
        </div>
      )}

      {phase === "results" && (
        <div className="space-y-3">
          {savedId && !emailSent && (
            <div className="flex gap-2">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Su email para recibir el reporte"
                aria-label="Su email para recibir el reporte"
                className="flex-1"
              />
              <Button
                onClick={handleSendEmail}
                disabled={emailSending || !email.includes("@")}
                variant="outline"
                size="sm"
                aria-label={emailSending ? "Enviando reporte" : "Enviar reporte"}
              >
                {emailSending ? (
                  <Loader2 className="animate-spin" size={14} />
                ) : (
                  <Mail size={14} />
                )}
              </Button>
            </div>
          )}
          {emailSent && (
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <CheckCircle2 size={14} />
              <span>Reporte enviado a {email}</span>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={reset}
              className="flex-1"
            >
              Nueva Evaluación
            </Button>
            {savedId && (
              <Button
                variant="outline"
                onClick={() => window.open(`/api/assessment/${savedId}/pdf`, "_blank")}
                className="flex-1"
              >
                PDF
              </Button>
            )}
          </div>
          {/* T6c — discovery channel: the in-person body-composition
              screening, next to the PDF/email actions. With a stored
              chat identity the CTA opens the chat's OWN appointment
              dialog (shared CitaAppointmentButton → POST
              /assistant/appointments); without one it links to the
              landing booking form (T6a added the tamizaje motive).
              The assessment dialog STAYS open behind the nested cita
              dialog — cancelling returns to these results with no
              state loss. */}
          <div className="space-y-2">
            <p className="text-sm font-medium text-stone-700">
              ¿Querés medir tu composición corporal en persona?
            </p>
            {storedCustomerId != null ? (
              <CitaAppointmentButton onRequestAppointment={handleRequestAppointment} />
            ) : (
              <a
                href="/#booking"
                className="mt-1 w-full flex items-center gap-3 rounded-xl border border-emerald-600 bg-emerald-50 px-3 py-2.5 text-left transition-colors hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              >
                <Calendar className="w-5 h-5 shrink-0 text-emerald-700" aria-hidden="true" />
                <span className="flex flex-col">
                  <span className="text-sm font-semibold text-emerald-800">
                    Solicitar cita para tamizaje
                  </span>
                  <span className="text-xs text-emerald-700">
                    Agenda presencial con un especialista
                  </span>
                </span>
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
