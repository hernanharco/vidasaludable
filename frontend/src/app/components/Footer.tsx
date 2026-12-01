import React from "react";
import { Leaf, Instagram, Facebook, Mail, Phone, MapPin } from "lucide-react";

/**
 * S2 (odd/tasks/landing-pilares.md) — the footer lists the three fronts.
 *
 * The phone and the email below are still the ones the page carried before
 * (template data: "+1 (555) 123-4567" and "consultas@saludpreventiva.com").
 * L10 of the feature document decided not to change them in this task, so they
 * stay exactly as they were; they are a separate defect from this redesign.
 */
export function Footer() {
  return (
    <footer className="bg-landing-surface text-landing-text-soft pt-16 pb-10 border-t border-landing-line">
      <div className="max-w-7xl mx-auto px-6 md:px-12 grid grid-cols-1 md:grid-cols-4 gap-12">
        {/* Brand */}
        <div>
          <div className="flex items-center gap-2 mb-6">
            <Leaf className="w-5 h-5 text-landing-accent" aria-hidden="true" />
            <span className="font-medium text-base tracking-wide text-landing-text">
              Vida Saludable
            </span>
          </div>
          <p className="text-sm leading-relaxed mb-6">
            Salud preventiva, cabello y cuidado de la piel. Consultas
            presenciales y virtuales con cita previa.
          </p>
          <div className="flex items-center gap-4">
            <span>
              <Instagram className="w-5 h-5" aria-hidden="true" />
            </span>
            <span>
              <Facebook className="w-5 h-5" aria-hidden="true" />
            </span>
          </div>
        </div>

        {/* Links */}
        <div>
          <h2 className="text-landing-text font-medium uppercase text-xs tracking-widest mb-5">
            Explorar
          </h2>
          <ul className="space-y-3 text-sm">
            <li>
              <a href="#como" className="hover:text-landing-text transition-colors">
                Cómo funciona
              </a>
            </li>
            <li>
              <a href="#booking" className="hover:text-landing-text transition-colors">
                Pedir turno
              </a>
            </li>
          </ul>
        </div>

        {/* Contact */}
        <div className="col-span-1 md:col-span-2">
          <h2 className="text-landing-text font-medium uppercase text-xs tracking-widest mb-5">
            Contacto
          </h2>
          <ul className="space-y-4 text-sm">
            <li className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-landing-accent shrink-0" aria-hidden="true" />
              <span>Consultas presenciales y virtuales con cita previa</span>
            </li>
            <li className="flex items-center gap-3">
              <Phone className="w-5 h-5 text-landing-accent shrink-0" aria-hidden="true" />
              <span>+1 (555) 123-4567</span>
            </li>
            <li className="flex items-center gap-3">
              <Mail className="w-5 h-5 text-landing-accent shrink-0" aria-hidden="true" />
              <span>consultas@saludpreventiva.com</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 md:px-12 mt-14 pt-8 border-t border-landing-line text-xs flex flex-col md:flex-row justify-between items-center gap-4">
        <p>© {new Date().getFullYear()} Vida Saludable. Todos los derechos reservados.</p>
        <div className="flex gap-4">
          <span>Términos de servicio</span>
          <span>Política de privacidad</span>
        </div>
      </div>
    </footer>
  );
}
