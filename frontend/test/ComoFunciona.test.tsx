import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { ComoFunciona } from "../src/app/components/ComoFunciona";

/**
 * S6 (odd/tasks/landing-pilares.md) — artboard 01: la sección de método
 * reemplaza al tríptico. Tres pasos, en orden, alcanzables por el ancla
 * `#como`. El footer la enlaza; el hero no (su único enlace va al chat), así
 * que la cadena se prueba en LandingComposition.test.tsx, no acá
 * (advisories `R2-como-test-hero-claim` y `R3-anchor-comment-overstates`).
 */
describe("Cómo funciona", () => {
  it("expone el ancla #como que enlaza el footer", () => {
    const { container } = render(<ComoFunciona />);
    expect(container.querySelector("#como")).not.toBeNull();
  });

  it("muestra exactamente tres pasos, en orden", () => {
    render(<ComoFunciona />);
    const steps = screen.getAllByRole("heading", { level: 3 });
    expect(steps.map((s) => s.textContent)).toEqual(["Evaluación", "Plan", "Consulta"]);
  });
});
