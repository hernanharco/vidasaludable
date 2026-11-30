import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AssessmentWidget } from "../src/app/components/assessment/AssessmentWidget";
import { AssessmentResultsFooter } from "../src/app/components/assessment/AssessmentResultsFooter";

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

const mockQuestionnaire = {
  symptoms: Array.from({ length: 13 }, (_, i) => ({
    id: i + 1,
    nameEs: `Síntoma ${i + 1}`,
  })),
  nutrients: [
    { id: "vitamina_a", name: "Vitamina A", type: "vitamin" },
    { id: "vitamina_b1", name: "Vitamina B1", type: "vitamin" },
    { id: "magnesio", name: "Magnesio", type: "mineral" },
  ],
};

const mockCalculateResponse = {
  results: [
    { nutrientId: "vitamina_a", nutrientName: "Vitamina A", nutrientType: "vitamin", matchedWeight: 1, maxWeight: 9, ratio: 0.11, status: "deficient" },
    { nutrientId: "vitamina_b1", nutrientName: "Vitamina B1", nutrientType: "vitamin", matchedWeight: 0, maxWeight: 18, ratio: 0, status: "OK" },
    { nutrientId: "magnesio", nutrientName: "Magnesio", nutrientType: "mineral", matchedWeight: 0, maxWeight: 15, ratio: 0, status: "OK" },
  ],
  recommendations: [
    { nutrientId: "vitamina_a", nutrientName: "Vitamina A", nutrientType: "vitamin", matchedWeight: 1, maxWeight: 9, ratio: 0.11, status: "deficient" },
  ],
  // Required by CalculateResponse (types.ts) and read by AssessmentResults
  // (productRecommendations.length > 0) — must be an array, not undefined.
  productRecommendations: [],
};

// Access-code gate: POST /api/referrer/validate → { valid, referrerId, referrerName }
const mockReferrerValidateResponse = {
  valid: true,
  referrerId: 1,
  referrerName: "Ana Referidora",
};

// Access-code-once persists vr_referrer_* — jsdom under vitest runs with an
// opaque origin (window.localStorage is undefined here), so install an
// in-memory storage like AccessCodeAlways.test.tsx does.
function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const impl = {
    getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(window, "localStorage", { configurable: true, value: impl });
}

installMemoryLocalStorage();

function setupDefaultMocks() {
  mockFetch.mockImplementation((url: string) => {
    if (url.includes("/referrer/validate")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(mockReferrerValidateResponse) });
    }
    if (url.includes("/questionnaire")) {
      return Promise.resolve({ json: () => Promise.resolve(mockQuestionnaire) });
    }
    if (url.includes("/calculate")) {
      return Promise.resolve({ json: () => Promise.resolve(mockCalculateResponse) });
    }
    if (url === "/api/assessment" || url === "/assessment") {
      return Promise.resolve({ json: () => Promise.resolve({ id: "test-uuid-123", status: "completed" }) });
    }
    return Promise.resolve({ json: () => Promise.resolve({}) });
  });
}

async function waitForLoadingToFinish() {
  await waitFor(() => {
    expect(screen.queryByText(/Cargando/i)).not.toBeInTheDocument();
  }, { timeout: 3000 });
}

/**
 * Controlled widget: T4 removed the internal `isOpen` state and the floating
 * "Prevenición" button — the parent decides when the wizard is open.
 * Returns the onClose spy so tests can assert the close contract.
 */
function renderWidget() {
  const onClose = vi.fn();
  const result = render(<AssessmentWidget open={true} onClose={onClose} />);
  return { ...result, onClose };
}

/**
 * Traverse the access-code gate (AssessmentWidget starts in phase "access_code").
 * Types a code, submits POST /api/referrer/validate (mocked in setupDefaultMocks),
 * confirms via "Continuar", and waits for the questionnaire to load (phase
 * "welcome" → AssessmentWelcome heading).
 */
async function enterAccessCode(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByPlaceholderText("Ej: 7023369988"), "12345");
  await user.click(screen.getByText("Validar código"));
  await waitFor(() => {
    expect(screen.getByText("Código válido")).toBeInTheDocument();
  });
  await user.click(screen.getByText("Continuar"));
  await waitFor(() => {
    expect(screen.getByText("Evaluación de Deficiencias")).toBeInTheDocument();
  });
}

describe("AssessmentWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Access-code-once persists vr_referrer_* in the widget under test —
    // clear it so each case starts with a fresh (gate-showing) browser.
    window.localStorage.clear();
    setupDefaultMocks();
  });

  it("renders nothing when closed", () => {
    const { container } = render(<AssessmentWidget open={false} onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText("Evaluación de Prevención")).not.toBeInTheDocument();
    // The standalone floating button is gone for good (single-button chat)
    expect(screen.queryByText("Prevenición")).not.toBeInTheDocument();
  });

  it("renders the modal when open", () => {
    renderWidget();
    expect(screen.getByText("Evaluación de Prevención")).toBeInTheDocument();
  });

  it("calls onClose when the X button is clicked", async () => {
    const user = userEvent.setup();
    const { onClose } = renderWidget();
    await user.click(screen.getByRole("button", { name: "Cerrar evaluación" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when the backdrop is clicked", async () => {
    const user = userEvent.setup();
    // S3a: the modal now renders through the Radix dialog primitive, so the
    // backdrop (overlay) portals to document.body — query the baseElement,
    // not the render container.
    const { baseElement, onClose } = renderWidget();
    const backdrop = baseElement.querySelector("[data-slot='dialog-overlay']");
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows patient form after loading", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    expect(screen.getByLabelText("Nombre")).toBeInTheDocument();
  });

  it("disables start button when form is incomplete", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    expect(screen.getByText("Comenzar Evaluación")).toBeDisabled();
  });

  it("enables start button when form is complete", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    await user.type(screen.getByLabelText("Nombre"), "María");
    await user.click(screen.getByText("Femenino"));
    await user.type(screen.getByLabelText("Edad"), "35");
    expect(screen.getByText("Comenzar Evaluación")).not.toBeDisabled();
  });

  it("shows symptoms after clicking start", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    await user.type(screen.getByLabelText("Nombre"), "María");
    await user.click(screen.getByText("Femenino"));
    await user.type(screen.getByLabelText("Edad"), "35");
    await user.click(screen.getByText("Comenzar Evaluación"));
    await waitFor(() => {
      expect(screen.getByText("Paso 1 de 2")).toBeInTheDocument();
    });
    expect(screen.getByText("Síntoma 1")).toBeInTheDocument();
  });

  it("navigates between steps", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    await user.type(screen.getByLabelText("Nombre"), "María");
    await user.click(screen.getByText("Femenino"));
    await user.type(screen.getByLabelText("Edad"), "35");
    await user.click(screen.getByText("Comenzar Evaluación"));
    await waitFor(() => {
      expect(screen.getByText("Paso 1 de 2")).toBeInTheDocument();
    });
    await user.click(screen.getByText("Siguiente"));
    expect(screen.getByText("Paso 2 de 2")).toBeInTheDocument();
    await user.click(screen.getByText("Anterior"));
    expect(screen.getByText("Paso 1 de 2")).toBeInTheDocument();
  });

  it("shows results after calculation", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    await user.type(screen.getByLabelText("Nombre"), "María");
    await user.click(screen.getByText("Femenino"));
    await user.type(screen.getByLabelText("Edad"), "35");
    await user.click(screen.getByText("Comenzar Evaluación"));
    await waitFor(() => {
      expect(screen.getByText("Paso 1 de 2")).toBeInTheDocument();
    });
    await user.click(screen.getByText("Siguiente"));
    await user.click(screen.getByText("Ver Resultados"));
    await waitFor(() => {
      expect(screen.getByText("Recomendaciones")).toBeInTheDocument();
    });
  });

  it("shows summary cards", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);
    await user.type(screen.getByLabelText("Nombre"), "María");
    await user.click(screen.getByText("Femenino"));
    await user.type(screen.getByLabelText("Edad"), "35");
    await user.click(screen.getByText("Comenzar Evaluación"));
    await waitFor(() => {
      expect(screen.getByText("Paso 1 de 2")).toBeInTheDocument();
    });
    await user.click(screen.getByText("Siguiente"));
    await user.click(screen.getByText("Ver Resultados"));
    await waitFor(() => {
      expect(screen.getByText("PDF")).toBeInTheDocument();
    });
  });
});

describe("AssessmentWidget access-code-once", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    setupDefaultMocks();
  });

  it("persists the validated referrer so the gate becomes one-time", async () => {
    const user = userEvent.setup();
    renderWidget();
    await enterAccessCode(user);

    expect(window.localStorage.getItem("vr_referrer_id")).toBe(String(mockReferrerValidateResponse.referrerId));
    expect(window.localStorage.getItem("vr_referrer_name")).toBe(mockReferrerValidateResponse.referrerName);
  });

  it("skips the gate entirely when a validated referrer is already stored", async () => {
    window.localStorage.setItem("vr_referrer_id", String(mockReferrerValidateResponse.referrerId));
    window.localStorage.setItem("vr_referrer_name", mockReferrerValidateResponse.referrerName);

    renderWidget();

    expect(await screen.findByText("Evaluación de Deficiencias")).toBeInTheDocument();
    expect(screen.queryByText("Validar código")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Ej: 7023369988")).not.toBeInTheDocument();
  });
});

/**
 * The results footer owns the email state, so "Nueva Evaluación" has to clear
 * it here as well as resetting the wizard. Without that, a second evaluation
 * would render the stale "Reporte enviado a <old address>" banner and hide
 * the email input, leaving the new report unsendable. Nothing else pins this
 * path, so the test targets the footer directly.
 */
describe("AssessmentResultsFooter reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockImplementation(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) }),
    );
  });

  function renderFooter(onReset: () => void) {
    const noop = () => {};
    return render(
      <AssessmentResultsFooter
        phase="results"
        setPhase={noop}
        canStart={false}
        currentStep={0}
        setCurrentStep={noop}
        totalSteps={1}
        handleCalculate={noop}
        savedId="test-uuid-123"
        storedCustomerId={null}
        onReset={onReset}
      />,
    );
  }

  it("clears the sent-email state so the next report can be sent", async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    renderFooter(onReset);

    await user.type(
      screen.getByPlaceholderText("Su email para recibir el reporte"),
      "maria@example.com",
    );
    await user.click(screen.getByLabelText("Enviar reporte"));
    await waitFor(() => {
      expect(screen.getByText(/Reporte enviado a/)).toBeInTheDocument();
    });

    await user.click(screen.getByText("Nueva Evaluación"));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Reporte enviado a/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Su email para recibir el reporte")).toBeInTheDocument();
  });
});
