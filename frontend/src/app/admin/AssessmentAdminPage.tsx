import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type {
  AssessmentSymptom,
  AssessmentNutrient,
  AssessmentMapping,
  AssessmentResult,
} from "./api";
import { SymptomsPanel } from "./SymptomsPanel";
import { NutrientsPanel } from "./NutrientsPanel";
import { MappingsPanel } from "./MappingsPanel";
import { ResultsPanel } from "./ResultsPanel";

type Tab = "symptoms" | "nutrients" | "mappings" | "results";

const TABS: { key: Tab; label: string }[] = [
  { key: "symptoms", label: "Síntomas" },
  { key: "nutrients", label: "Nutrientes" },
  { key: "mappings", label: "Mapeos" },
  { key: "results", label: "Resultados" },
];

/**
 * Admin CRUD for the assessment system:
 * symptoms, nutrients, symptom↔nutrient mappings, and completed results.
 */
export function AssessmentAdminPage() {
  const [tab, setTab] = useState<Tab>("symptoms");

  // Shared state
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Symptoms
  const [symptoms, setSymptoms] = useState<AssessmentSymptom[]>([]);

  // Nutrients
  const [nutrients, setNutrients] = useState<AssessmentNutrient[]>([]);

  // Mappings
  const [mappings, setMappings] = useState<AssessmentMapping[]>([]);

  // Results
  const [results, setResults] = useState<AssessmentResult[]>([]);

  // ─── Loaders ───────────────────────────────────────────────────────

  const loadSymptoms = useCallback(async () => {
    try {
      const data = await api.listAssessmentSymptoms();
      setSymptoms(data.symptoms);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error loading symptoms");
    }
  }, []);

  const loadNutrients = useCallback(async () => {
    try {
      const data = await api.listAssessmentNutrients();
      setNutrients(data.nutrients);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error loading nutrients");
    }
  }, []);

  const loadMappings = useCallback(async () => {
    try {
      const data = await api.listAssessmentMappings();
      setMappings(data.mappings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error loading mappings");
    }
  }, []);

  const loadResults = useCallback(async () => {
    try {
      const data = await api.listAssessmentResults();
      setResults(data.assessments);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error loading results");
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    await Promise.all([loadSymptoms(), loadNutrients(), loadMappings(), loadResults()]);
    setLoading(false);
  }, [loadSymptoms, loadNutrients, loadMappings, loadResults]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // ─── Render helpers ────────────────────────────────────────────────

  const symptomName = (id: number) =>
    symptoms.find((s) => s.id === id)?.nameEs ?? `#${id}`;

  const nutrientLabel = (id: string) =>
    nutrients.find((n) => n.id === id)?.name ?? id;

  if (loading) return <p className="text-stone-500">Cargando…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">Evaluación Preventiva</h1>
        <p className="text-sm text-stone-500 mt-1">
          Gestión de síntomas, nutrientes y mapeos clínicos del cuestionario de prevención.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 text-red-500 hover:text-red-700 underline"
          >
            cerrar
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-stone-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setError(null); }}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === t.key
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <SymptomsPanel
        active={tab === "symptoms"}
        symptoms={symptoms}
        reloadSymptoms={loadSymptoms}
        reloadMappings={loadMappings}
        onError={setError}
        saving={saving}
        setSaving={setSaving}
      />
      <NutrientsPanel
        active={tab === "nutrients"}
        nutrients={nutrients}
        reloadNutrients={loadNutrients}
        reloadMappings={loadMappings}
        onError={setError}
        saving={saving}
        setSaving={setSaving}
      />
      <MappingsPanel
        active={tab === "mappings"}
        symptoms={symptoms}
        nutrients={nutrients}
        mappings={mappings}
        reloadMappings={loadMappings}
        onError={setError}
        saving={saving}
        setSaving={setSaving}
      />
      <ResultsPanel
        active={tab === "results"}
        results={results}
        onError={setError}
      />
    </div>
  );
}
