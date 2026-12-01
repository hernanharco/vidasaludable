import React, { useState } from "react";
import { motion } from "motion/react";
import { Calendar as CalendarIcon, Clock, ChevronDown } from "lucide-react";

/** Display labels for the reason select values sent to POST /appointments. */
const REASON_LABELS: Record<string, string> = {
  // T6a discovery: first among the concrete motives — the in-person
  // body-composition screening (Tanita) the landing must surface.
  tamizaje: "Tamizaje corporal (Tanita)",
  vitaminas: "Plan de Vitaminas y Suplementos",
  habitos: "Coaching de Hábitos",
  integral: "Evaluación Integral",
  otro: "Otro motivo",
};

/**
 * Humanizes the backend failures of the PUBLIC booking endpoint:
 * 429 (per-IP rate limit, 5/10 min) gets its own friendly copy, every other
 * failure surfaces the server message inside a generic apology.
 */
function submitErrorMessage(status: number, serverError: string | null): string {
  if (status === 429) {
    return "Has enviado varias solicitudes en poco tiempo. Espera unos minutos y vuelve a intentarlo.";
  }
  if (serverError) return `No pudimos enviar tu solicitud. (${serverError})`;
  return "No pudimos enviar tu solicitud. Inténtalo de nuevo en unos segundos.";
}

/** reason select value (+ optional preferred date) → the free-text the CRM stores. */
function buildReason(reasonCode: string, date: string): string {
  const label = REASON_LABELS[reasonCode] ?? reasonCode;
  return date ? `${label} — Fecha preferida: ${date}` : label;
}

export function Booking() {
  const [formState, setFormState] = useState({
    name: "",
    email: "",
    phone: "",
    date: "",
    reason: "",
  });

  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Real submit (tamizaje-images T3): POST /appointments (public, no auth).
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formState.name.trim(),
          phone: formState.phone.trim(),
          email: formState.email.trim(),
          reason: buildReason(formState.reason, formState.date),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setSubmitError(submitErrorMessage(res.status, body.error ?? null));
        return;
      }
      setSubmitted(true);
      setFormState({ name: "", email: "", phone: "", date: "", reason: "" });
    } catch {
      setSubmitError(submitErrorMessage(0, null));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="booking" className="py-16 md:py-20 bg-landing-surface-2 text-landing-text border-t border-landing-line overflow-hidden relative">
      {/* One soft accent bloom replaces the two emerald blurs: the booking
          block now shares the landing's light surface, so the bloom is the
          accent green at low opacity rather than a dark-theme glow. */}
      <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-landing-accent/15 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-6 md:px-12 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
        
        {/* Text */}
        <motion.div 
          initial={{ opacity: 0, x: -50 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
          className="max-w-xl"
        >
          <p className="text-landing-accent font-semibold tracking-widest text-sm uppercase mb-3">
            Da el primer paso
          </p>
          <h2 className="text-4xl lg:text-5xl font-bold leading-tight mb-6">
            Elige el motivo y pide tu turno.
          </h2>
          <p className="text-landing-text-soft mb-10 leading-relaxed text-lg">
            Solicita una evaluación inicial. Revisamos tus hábitos, tus requerimientos
            vitamínicos y en qué frente conviene empezar: salud preventiva, cabello o
            cuidado de la piel. También puedes hacerte el
            tamizaje de composición corporal presencial con una báscula Tanita —mide peso, grasa
            corporal, masa muscular, agua y más—, opcional y sin compromiso.
          </p>
          
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center shrink-0">
                <CalendarIcon className="w-5 h-5 text-landing-accent" />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-landing-text">Disponibilidad</h3>
                <p className="text-landing-text-soft text-sm">Martes a Jueves, 9:00 AM - 4:00 PM</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-landing-accent" />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-landing-text">Duración</h3>
                <p className="text-landing-text-soft text-sm">Consultas iniciales de 60 minutos</p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Form */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, delay: 0.2 }}
          className="bg-white rounded-2xl p-8 md:p-12 shadow-2xl relative z-10 text-stone-900"
        >
          {submitted ? (
            <div className="text-center py-16">
              <div className="w-20 h-20 bg-landing-surface-2 text-landing-text rounded-2xl flex items-center justify-center mx-auto mb-6">
                <CalendarIcon className="w-10 h-10" />
              </div>
              <h3 className="text-3xl font-bold text-landing-text mb-4">Solicitud Recibida</h3>
              <p className="text-stone-600 mb-8">
                Nuestro equipo se pondrá en contacto contigo en las próximas 24 horas para confirmar tu cita.
              </p>
              <button
                onClick={() => setSubmitted(false)}
                className="text-landing-accent underline font-medium hover:text-landing-accent"
              >
                Solicitar otra cita
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <h3 className="text-2xl font-bold text-landing-text mb-6">Agenda tu Consulta</h3>
              <div className="space-y-4">
                <div>
                  <label htmlFor="name" className="block text-sm font-medium text-stone-700 mb-1">
                    Nombre Completo
                  </label>
                  <input
                    type="text"
                    id="name"
                    required
                    value={formState.name}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                    className="w-full px-4 py-3 border border-stone-200 rounded-xl bg-stone-50 focus:outline-none focus:ring-2 focus:ring-landing-accent focus:border-transparent transition-all"
                    placeholder="Tu nombre completo"
                  />
                </div>

                <div>
                  <label htmlFor="phone" className="block text-sm font-medium text-stone-700 mb-1">
                    Teléfono
                  </label>
                  <input
                    type="tel"
                    id="phone"
                    required
                    value={formState.phone}
                    onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                    className="w-full px-4 py-3 border border-stone-200 rounded-xl bg-stone-50 focus:outline-none focus:ring-2 focus:ring-landing-accent focus:border-transparent transition-all"
                    placeholder="+34 600 000 000"
                  />
                </div>
                
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-stone-700 mb-1">
                    Correo Electrónico
                  </label>
                  <input
                    type="email"
                    id="email"
                    required
                    value={formState.email}
                    onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                    className="w-full px-4 py-3 border border-stone-200 rounded-xl bg-stone-50 focus:outline-none focus:ring-2 focus:ring-landing-accent focus:border-transparent transition-all"
                    placeholder="correo@ejemplo.com"
                  />
                </div>

                <div>
                  <label htmlFor="date" className="block text-sm font-medium text-stone-700 mb-1">
                    Fecha Preferida (Tentativa)
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      id="date"
                      required
                      value={formState.date}
                      onChange={(e) => setFormState({ ...formState, date: e.target.value })}
                      className="w-full px-4 py-3 border border-stone-200 rounded-xl bg-stone-50 focus:outline-none focus:ring-2 focus:ring-landing-accent focus:border-transparent transition-all appearance-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reason" className="block text-sm font-medium text-stone-700 mb-1">
                    Motivo de Consulta
                  </label>
                  <div className="relative">
                    <select
                      id="reason"
                      required
                      value={formState.reason}
                      onChange={(e) => setFormState({ ...formState, reason: e.target.value })}
                      className="w-full px-4 py-3 border border-stone-200 rounded-xl bg-stone-50 focus:outline-none focus:ring-2 focus:ring-landing-accent focus:border-transparent transition-all appearance-none"
                    >
                      <option value="" disabled>Selecciona una opción...</option>
                      <option value="tamizaje">Tamizaje corporal (Tanita)</option>
                      <option value="vitaminas">Plan de Vitaminas y Suplementos</option>
                      <option value="habitos">Coaching de Hábitos</option>
                      <option value="integral">Evaluación Integral</option>
                      <option value="otro">Otro motivo</option>
                    </select>
                    <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500 pointer-events-none" />
                  </div>
                </div>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-4 bg-landing-accent-deep text-white font-semibold tracking-wide uppercase text-sm hover:bg-landing-accent transition-colors mt-4 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submitting ? "Enviando…" : "Solicitar Cita"}
              </button>
            </form>
          )}
        </motion.div>
      </div>
    </section>
  );
}
