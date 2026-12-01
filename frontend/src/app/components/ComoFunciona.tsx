import React from "react";

/**
 * S6 (odd/tasks/landing-pilares.md) — artboard 01 replaces the three-column
 * triptych with a method section. Only the three things the repository can
 * actually back are stated: the 95-symptom check, the catalog with its list
 * price, and the two consultation formats. The artboard's "quince minutos",
 * "sin laboratorio" and "revisión a las seis semanas" are not supported
 * anywhere, so they stay out.
 */
const STEPS = [
  {
    id: "evaluacion",
    label: "Paso 01",
    title: "Evaluación",
    body: "95 síntomas y, si quieres, tamizaje de composición corporal con báscula Tanita: peso, grasa, masa muscular y agua.",
  },
  {
    id: "plan",
    label: "Paso 02",
    title: "Plan",
    body: "Qué producto del catálogo corresponde a lo que te falta, en qué orden tomarlo y con el precio de lista a la vista.",
  },
  {
    id: "consulta",
    label: "Paso 03",
    title: "Consulta",
    body: "Asesoría virtual personalizada o consulta presencial de 60 minutos, siempre con cita previa.",
  },
];

export function ComoFunciona() {
  return (
    <section
      id="como"
      aria-labelledby="como-title"
      className="bg-landing-surface text-landing-text py-16 md:py-20"
    >
      <div className="mx-auto max-w-7xl px-6 md:px-12">
        <h2
          id="como-title"
          className="font-serif text-3xl md:text-4xl leading-tight tracking-tight mb-12 max-w-2xl"
        >
          Cómo funciona
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-landing-line border-y border-landing-line">
          {STEPS.map((step) => (
            <div key={step.id} className="bg-landing-surface py-8 md:px-8 md:first:pl-0">
              <p className="text-xs uppercase tracking-[0.16em] text-landing-accent mb-4">
                {step.label}
              </p>
              <h3 className="font-serif text-2xl leading-tight mb-3">
                {step.title}
              </h3>
              <p className="text-sm text-landing-text-soft max-w-[38ch] leading-relaxed">
                {step.body}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
