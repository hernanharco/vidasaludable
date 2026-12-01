import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { Hero } from "../src/app/components/Hero";

/**
 * S1 (odd/tasks/chat-intake-ux.md) — el CTA del hero abre la ruta de chat
 * dedicada, no el ancla de reserva. Se mantiene aunque el artboard 01 lo
 * apuntara a #turno: S5 dijo que el chat es el punto de entrada prioritario.
 *
 * The landing-wide properties (no navbar, section order, anchor chain) live in
 * LandingComposition.test.tsx: rendering Hero alone cannot prove them.
 */
describe("Hero CTA", () => {
  it("links 'Empezar la evaluación' to the chat URL", () => {
    render(<Hero />);
    const link = screen.getByRole("link", { name: /Empezar la evaluación/ });
    expect(link).toHaveAttribute("href", "https://vidasaludable.rincom.es/chat");
  });

  it("keeps the CTA label and the arrow affordance", () => {
    render(<Hero />);
    const link = screen.getByRole("link", { name: /Empezar la evaluación/ });
    expect(link).toHaveTextContent("Empezar la evaluación");
    expect(link.querySelector("svg")).not.toBeNull();
  });
});

/**
 * S6 (odd/tasks/landing-pilares.md) — artboard 01: el hero queda en una sola
 * columna y nombra los tres frentes sin listarlos.
 */
describe("Hero del artboard 01", () => {
  it("nombra los tres frentes en el kicker, aunque no los liste", () => {
    render(<Hero />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText(/Salud preventiva · Cabello · Piel/i)).toBeInTheDocument();
  });

  it("no lleva un índice propio de frentes", () => {
    render(<Hero />);
    expect(screen.queryByRole("list")).toBeNull();
  });
});
