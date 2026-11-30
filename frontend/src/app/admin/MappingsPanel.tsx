import { useState } from "react";
import { toast } from "sonner";
import { api } from "./api";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { AssessmentMapping, AssessmentSymptom, AssessmentNutrient } from "./api";
import { ConfirmActionDialog } from "./ConfirmActionDialog";

type MappingsPanelProps = {
  active: boolean;
  symptoms: AssessmentSymptom[];
  nutrients: AssessmentNutrient[];
  mappings: AssessmentMapping[];
  reloadMappings: () => Promise<void>;
  onError: (message: string | null) => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
};

export function MappingsPanel({
  active,
  symptoms,
  nutrients,
  mappings,
  reloadMappings,
  onError,
  saving,
  setSaving,
}: MappingsPanelProps) {
  const [mapForm, setMapForm] = useState<{ symptomId: string; nutrientId: string; weight: string }>({
    symptomId: "",
    nutrientId: "",
    weight: "1",
  });
  const [editingMapKey, setEditingMapKey] = useState<{
    symptomId: number;
    nutrientId: string;
  } | null>(null);
  const [mapWeight, setMapWeight] = useState<string>("1");

  const [confirmMap, setConfirmMap] = useState<{
    symptomId: number;
    nutrientId: string;
  } | null>(null);

  // ─── Mapping handlers ──────────────────────────────────────────────

  async function handleMapSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError(null);
    try {
      const symptomId = Number(mapForm.symptomId);
      const nutrientId = mapForm.nutrientId;
      const weight = Number(mapForm.weight);
      if (!Number.isInteger(symptomId)) throw new Error("Seleccione un síntoma válido");
      if (!nutrientId) throw new Error("Seleccione un nutriente");
      if (weight !== 1 && weight !== 2) throw new Error("El peso debe ser 1 o 2");

      await api.createAssessmentMapping({ symptomId, nutrientId, weight });
      setMapForm({ symptomId: "", nutrientId: "", weight: "1" });
      await reloadMappings();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  async function handleMapWeightUpdate() {
    if (!editingMapKey) return;
    const weight = Number(mapWeight);
    if (weight !== 1 && weight !== 2) {
      onError("El peso debe ser 1 o 2");
      return;
    }
    setSaving(true);
    onError(null);
    try {
      await api.updateAssessmentMapping({
        symptomId: editingMapKey.symptomId,
        nutrientId: editingMapKey.nutrientId,
        weight,
      });
      setEditingMapKey(null);
      await reloadMappings();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMap(symptomId: number, nutrientId: string) {
    try {
      await api.deleteAssessmentMapping({ symptomId, nutrientId });
      await reloadMappings();
      toast.success("Mapeo eliminado");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al eliminar");
    }
  }

  const mappingColumns: DataTableColumn<AssessmentMapping>[] = [
    {
      key: "symptomName",
      header: "Síntoma",
      sortable: true,
      render: (m) => (
        <>
          <span className="text-xs text-stone-400 mr-1">#{m.symptomId}</span>
          {m.symptomName}
        </>
      ),
    },
    {
      key: "nutrientName",
      header: "Nutriente",
      sortable: true,
      render: (m) => m.nutrientName,
    },
    {
      key: "weight",
      header: "Peso",
      align: "center",
      sortable: true,
      render: (m) => {
        const isEditing =
          editingMapKey?.symptomId === m.symptomId &&
          editingMapKey?.nutrientId === m.nutrientId;
        return isEditing ? (
          <select
            value={mapWeight}
            onChange={(e) => setMapWeight(e.target.value)}
            className="border border-stone-300 px-2 py-1 text-sm rounded"
          >
            <option value="1">1</option>
            <option value="2">2</option>
          </select>
        ) : (
          <span
            className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
              m.weight === 2 ? "bg-amber-100 text-amber-700" : "bg-stone-100 text-stone-600"
            }`}
          >
            {m.weight} — {m.weight === 2 ? "Fuerte" : "Moderado"}
          </span>
        );
      },
    },
    {
      key: "acciones",
      header: "Acciones",
      align: "right",
      cellClassName: "space-x-2",
      render: (m) => {
        const isEditing =
          editingMapKey?.symptomId === m.symptomId &&
          editingMapKey?.nutrientId === m.nutrientId;
        return isEditing ? (
          <>
            <button
              onClick={handleMapWeightUpdate}
              disabled={saving}
              className="text-xs text-emerald-600 hover:text-emerald-700 font-medium"
            >
              Guardar
            </button>
            <button
              onClick={() => setEditingMapKey(null)}
              className="text-xs text-stone-500 hover:text-stone-700"
            >
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                setEditingMapKey({ symptomId: m.symptomId, nutrientId: m.nutrientId });
                setMapWeight(String(m.weight));
              }}
              className="text-xs text-stone-500 hover:text-stone-700"
            >
              Editar peso
            </button>
            <button
              onClick={() => setConfirmMap({ symptomId: m.symptomId, nutrientId: m.nutrientId })}
              className="text-xs text-red-500 hover:text-red-700"
            >
              Eliminar
            </button>
          </>
        );
      },
    },
  ];

  return (
    <>
      {/* ─── Mappings Tab ─────────────────────────────────────────── */}
      {active && (
        <div className="space-y-4">
          <form onSubmit={handleMapSubmit} className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
            <h2 className="text-sm font-medium text-stone-700">Nuevo mapeo</h2>
            <div className="flex gap-3 items-end flex-wrap">
              <label className="text-xs text-stone-600 flex-1 min-w-[200px]">
                Síntoma
                <select
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={mapForm.symptomId}
                  onChange={(e) => setMapForm((f) => ({ ...f, symptomId: e.target.value }))}
                  required
                >
                  <option value="">Seleccionar…</option>
                  {symptoms.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.id} — {s.nameEs}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-stone-600 flex-1 min-w-[200px]">
                Nutriente
                <select
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={mapForm.nutrientId}
                  onChange={(e) => setMapForm((f) => ({ ...f, nutrientId: e.target.value }))}
                  required
                >
                  <option value="">Seleccionar…</option>
                  {nutrients.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.id})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-stone-600 w-20">
                Peso
                <select
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={mapForm.weight}
                  onChange={(e) => setMapForm((f) => ({ ...f, weight: e.target.value }))}
                >
                  <option value="1">1 — Moderado</option>
                  <option value="2">2 — Fuerte</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? "Guardando…" : "Crear"}
              </button>
            </div>
          </form>

          <DataTable
            columns={mappingColumns}
            rows={mappings}
            getRowKey={(m) => `${m.symptomId}-${m.nutrientId}`}
            emptyMessage="No hay mapeos cargados."
            // The rows used to open sorted by symptomId (no header marked);
            // the shared DataTable reproduces exactly that initial order.
            initialSort={{ key: "symptomId", dir: "asc" }}
            containerClassName="bg-white rounded-xl border border-stone-200"
            footer={
              <div className="px-4 py-2 text-xs text-stone-400 border-t border-stone-100">
                {mappings.length} mapeos
              </div>
            }
          />
        </div>
      )}

      <ConfirmActionDialog
        open={confirmMap !== null}
        title="¿Eliminar este mapeo?"
        confirmLabel="Eliminar"
        onConfirm={() => {
          const map = confirmMap;
          setConfirmMap(null);
          if (map) void handleDeleteMap(map.symptomId, map.nutrientId);
        }}
        onCancel={() => setConfirmMap(null)}
      />
    </>
  );
}
