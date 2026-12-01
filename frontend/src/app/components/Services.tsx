import React from "react";
import { motion } from "motion/react";
import { MonitorPlay, Pill, Sun } from "lucide-react";

/**
 * S1/S2 (odd/tasks/landing-pilares.md) — the service block belongs to all
 * three fronts, so it no longer claims health outcomes. The previous copy
 * promised "optimización de energía", "refuerzo del sistema inmune" and
 * "antienvejecimiento celular"; nothing in the repository supports those
 * claims, so this version describes what the service does instead.
 */
const SERVICES = [
  {
    id: "asesoria",
    title: "Asesoría Virtual Personalizada",
    icon: <MonitorPlay className="w-6 h-6" aria-hidden="true" />,
    description:
      "Consulta en línea para revisar tu evaluación inicial y armar el plan de suplementación.",
  },
  {
    id: "vitaminas",
    title: "Planificación con Vitaminas",
    icon: <Pill className="w-6 h-6" aria-hidden="true" />,
    description:
      "Qué tomar, en qué orden y con qué no conviene mezclarlo, con el catálogo y el precio de lista a la vista.",
  },
  {
    id: "habitos",
    title: "Coaching de Hábitos",
    icon: <Sun className="w-6 h-6" aria-hidden="true" />,
    description:
      "Acompañamiento para sostener los cambios de rutina que el plan necesita para funcionar.",
  },
];

export function Services() {
  return (
    <section
      id="servicios"
      aria-labelledby="servicios-title"
      className="bg-landing-surface text-landing-text py-16 md:py-20"
    >
      <div className="max-w-7xl mx-auto px-6 md:px-12">
        <div className="max-w-2xl mb-12">
          <h2
            id="servicios-title"
            className="font-serif text-3xl md:text-4xl leading-tight tracking-tight mb-4"
          >
            Cómo te acompañamos
          </h2>
          <p className="text-landing-text-soft">
            Los tres frentes pasan por el mismo equipo y las mismas tres formas
            de acompañarte.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-landing-line border border-landing-line">
          {SERVICES.map((service, index) => (
            <motion.div
              key={service.id}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
              className="bg-landing-surface p-7 md:p-8"
            >
              <div className="inline-flex p-3 rounded-lg bg-landing-surface-2 text-landing-accent mb-6">
                {service.icon}
              </div>
              <h3 className="text-lg font-medium mb-3">{service.title}</h3>
              <p className="text-sm text-landing-text-soft leading-relaxed">
                {service.description}
              </p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
