import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentChatCta } from "../src/app/components/AgentChatCta";

/**
 * S5 / T13 (odd/tasks/landing-pilares.md) — la sección de los tres frentes
 * tiene su propio punto de entrada al chat del agente, no solo el
 * ChatLauncher flotante.
 *
 * Mocking style: `vi.mock("react-router", ...)` exposing `useNavigate: () =>
 * navigate`, the same factory style the repo uses for `vi.mock("motion/react",
 * ...)` in ChatLauncher.test.tsx. The factory only builds the object, so the
 * `navigate` binding is dereferenced at render time (no TDZ).
 */
const navigate = vi.fn();

vi.mock("react-router", () => ({
  useNavigate: () => navigate,
}));

describe("S5 — punto de entrada al chat dentro de la sección de los tres frentes", () => {
  beforeEach(() => {
    navigate.mockClear();
  });

  it("renderiza el encabezado, el párrafo y la etiqueta del botón, exactamente", () => {
    render(<AgentChatCta />);

    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "No tienes que decidir solo",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "El agente te ofrece el chequeo de 95 síntomas, lee tu caso y te dice qué producto del catálogo corresponde a cada frente.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hablar con el agente" }),
    ).toBeInTheDocument();
  });

  it("el botón es una acción (type=button, sin aria-label añadido)", () => {
    render(<AgentChatCta />);

    const button = screen.getByRole("button", {
      name: "Hablar con el agente",
    });
    expect(button).toHaveAttribute("type", "button");
    // Accessible name === visible label, so no extra aria-label is allowed.
    expect(button).not.toHaveAttribute("aria-label");
    // An action, not a document link: no <a> in the block.
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("al hacer clic navega exactamente a /chat", async () => {
    const user = userEvent.setup();
    render(<AgentChatCta />);

    await user.click(screen.getByRole("button", { name: "Hablar con el agente" }));

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/chat");
  });
});
