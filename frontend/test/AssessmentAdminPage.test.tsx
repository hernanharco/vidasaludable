import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AssessmentAdminPage } from "../src/app/admin/AssessmentAdminPage";

/**
 * Smoke test for the tab panels.
 *
 * This page has no other coverage, and it was split into four always-mounted
 * panels gated by an `active` prop. The failure mode that split introduces is
 * a panel that stops mounting (or stops hiding), which the typechecker and
 * every other suite cannot see — so each tab is exercised here and the
 * inactive panels are asserted to be out of the DOM.
 */
const mockFetch = vi.fn();
global.fetch = mockFetch;

const EMPTY_LISTS = { symptoms: [], nutrients: [], mappings: [], assessments: [] };

describe("AssessmentAdminPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(EMPTY_LISTS),
      }),
    );
  });

  it("mounts each tab's panel and hides the others", async () => {
    const user = userEvent.setup();
    render(<AssessmentAdminPage />);

    // Default tab.
    expect(await screen.findByPlaceholderText("Ej: Dolor de cabeza")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Nutrientes" }));
    expect(await screen.findByPlaceholderText("Ej: Vitamina A")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Ej: Dolor de cabeza")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mapeos" }));
    expect(await screen.findByText("Nuevo mapeo")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Ej: Vitamina A")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Resultados" }));
    expect(
      await screen.findByText("No hay evaluaciones completadas todavía."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nuevo mapeo")).not.toBeInTheDocument();

    // Back to the first tab: its panel must still mount.
    await user.click(screen.getByRole("button", { name: "Síntomas" }));
    expect(await screen.findByPlaceholderText("Ej: Dolor de cabeza")).toBeInTheDocument();
  });
});
