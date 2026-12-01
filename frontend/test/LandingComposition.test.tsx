import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import App from "../src/app/App";

/**
 * S6 (odd/tasks/landing-pilares.md) — the landing ships without a navbar and
 * in the documented section order.
 *
 * This replaces the assertion that used to live in HeroCta.test.tsx: rendering
 * `Hero` alone could never fail if a navbar came back, because the navbar was
 * always a sibling component. Review advisories `R2-hero-nav-vacuous-assertion`
 * and `R3-landing-composition-uncovered` name exactly that gap.
 */

// Services uses framer-motion `whileInView`, which needs IntersectionObserver;
// jsdom does not ship it. Same no-op stub as Booking.test.tsx.
class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
Object.defineProperty(globalThis, "IntersectionObserver", {
  configurable: true,
  value: NoopIntersectionObserver,
});
Object.defineProperty(window, "IntersectionObserver", {
  configurable: true,
  value: NoopIntersectionObserver,
});

// framer-motion's reduced-motion check reads matchMedia, which jsdom omits.
Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  }),
});

function renderLanding() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
  );
}

describe("landing composition", () => {
  it("ships without any navigation landmark", () => {
    renderLanding();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("renders its sections in the documented order", () => {
    const { container } = renderLanding();
    const ids = Array.from(container.querySelectorAll("section[id]")).map(
      (section) => section.id,
    );
    expect(ids).toEqual(["inicio", "como", "servicios", "booking"]);
  });

  it("places the agent chat entry between the method and the services", () => {
    const { container } = renderLanding();
    const method = container.querySelector("#como");
    const services = container.querySelector("#servicios");
    const chatButton = screen.getByRole("button", { name: "Hablar con el agente" });

    expect(method).not.toBeNull();
    expect(services).not.toBeNull();
    // Node.DOCUMENT_POSITION_FOLLOWING === 4: the button comes after the method.
    expect(method!.compareDocumentPosition(chatButton) & 4).toBe(4);
    expect(services!.compareDocumentPosition(chatButton) & 2).toBe(2);
  });

  it("links the footer to the method anchor it actually names", () => {
    renderLanding();
    const footer = screen.getByRole("contentinfo");
    const link = footer.querySelector('a[href="#como"]');
    expect(link).not.toBeNull();
    expect(link).toHaveTextContent("Cómo funciona");
  });

  it("keeps the booking form reachable from the footer", () => {
    renderLanding();
    const footer = screen.getByRole("contentinfo");
    expect(footer.querySelector('a[href="#booking"]')).not.toBeNull();
  });
});
