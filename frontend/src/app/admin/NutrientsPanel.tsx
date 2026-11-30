import { useState } from "react";
import { toast } from "sonner";
import { api } from "./api";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { AssessmentNutrient } from "./api";
import { ConfirmActionDialog } from "./ConfirmActionDialog";

const NUTRIENT_TYPES = ["vitamin", "mineral", "fatty_acid", "supplement"] as const;

const TYPE_LABELS: Record<string, string> = {
  vitamin: "Vitamina",
  mineral: "Mineral",
  fatty_acid: "Ácido graso",
  supplement: "Suplemento",
};

type NutrientsPanelProps = {
  active: boolean;
  nutrients: AssessmentNutrient[];
  reloadNutrients: () => Promise<void>;
  reloadMappings: () => Promise<void>;
  onError: (message: string | null) => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
};

export function NutrientsPanel({
  active,
  nutrients,
  reloadNutrients,
  reloadMappings,
  onError,
  saving,
  setSaving,
}: NutrientsPanelProps) {
  const [nutForm, setNutForm] = useState<{ id: string; name: string; type: string }>({
    id: "",
    name: "",
    type: "vitamin",
  });
  const [editingNutId, setEditingNutId] = useState<string | null>(null);

  const [confirmNutId, setConfirmNutId] = useState<string | null>(null);

  // ─── Nutrient handlers ─────────────────────────────────────────────

  async function handleNutSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError(null);
    try {
      if (editingNutId !== null) {
        await api.updateAssessmentNutrient(editingNutId, {
          name: nutForm.name,
          type: nutForm.type,
        });
      } else {
        await api.createAssessmentNutrient({
          id: nutForm.id,
          name: nutForm.name,
          type: nutForm.type,
        });
      }
      setNutForm({ id: "", name: "", type: "vitamin" });
      setEditingNutId(null);
      await reloadNutrients();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  function startEditNut(n: AssessmentNutrient) {
    setEditingNutId(n.id);
    setNutForm({ id: n.id, name: n.name, type: n.type });
    onError(null);
  }

  async function handleDeleteNut(id: string) {
    try {
      await api.deleteAssessmentNutrient(id);
      await reloadNutrients();
      await reloadMappings();
      toast.success("Nutriente eliminado");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al eliminar");
    }
  }

  const nutrientColumns: DataTableColumn<AssessmentNutrient>[] = [
    {
      key: "id",
      header: "ID",
      sortable: true,
      cellClassName: "font-mono text-xs",
      render: (n) => n.id,
    },
    { key: "name", header: "Nombre", sortable: true, truncate: true, render: (n) => n.name },
    {
      key: "type",
      header: "Tipo",
      sortable: true,
      render: (n) => (
        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-600">
          {TYPE_LABELS[n.type] ?? n.type}
        </span>
      ),
    },
    {
      key: "acciones",
      header: "Acciones",
      align: "right",
      cellClassName: "space-x-2",
      render: (n) => (
        <>
          <button
            onClick={() => startEditNut(n)}
            className="text-xs text-stone-500 hover:text-stone-700"
          >
            Editar
          </button>
          <button
            onClick={() => setConfirmNutId(n.id)}
            className="text-xs text-red-500 hover:text-red-700"
          >
            Eliminar
          </button>
        </>
      ),
    },
  ];

  return (
    <>
      {/* ─── Nutrients Tab ────────────────────────────────────────── */}
      {active && (
        <div className="space-y-4">
          <form onSubmit={handleNutSubmit} className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
            <h2 className="text-sm font-medium text-stone-700">
              {editingNutId !== null ? `Editar nutriente: ${editingNutId}` : "Nuevo nutriente"}
            </h2>
            <div className="flex gap-3 items-end flex-wrap">
              <label className="text-xs text-stone-600 w-40">
                ID
                <input
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={nutForm.id}
                  onChange={(e) => setNutForm((f) => ({ ...f, id: e.target.value }))}
                  placeholder="Ej: vitamina_a"
                  disabled={editingNutId !== null}
                  required
                />
              </label>
              <label className="text-xs text-stone-600 flex-1">
                Nombre
                <input
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={nutForm.name}
                  onChange={(e) => setNutForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej: Vitamina A"
                  required
                />
              </label>
              <label className="text-xs text-stone-600 w-40">
                Tipo
                <select
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={nutForm.type}
                  onChange={(e) => setNutForm((f) => ({ ...f, type: e.target.value }))}
                >
                  {NUTRIENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? "Guardando…" : editingNutId !== null ? "Actualizar" : "Crear"}
              </button>
              {editingNutId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNutId(null);
                    setNutForm({ id: "", name: "", type: "vitamin" });
                  }}
                  className="px-4 py-2 text-sm text-stone-500 hover:text-stone-700"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          <DataTable
            columns={nutrientColumns}
            rows={nutrients}
            getRowKey={(n) => n.id}
            emptyMessage="No hay nutrientes cargados."
            searchable
            searchText={(n) => `${n.name} ${n.id}`}
            initialSort={{ key: "id", dir: "asc" }}
            containerClassName="bg-white rounded-xl border border-stone-200"
            footer={
              <div className="px-4 py-2 text-xs text-stone-400 border-t border-stone-100">
                {nutrients.length} nutrientes
              </div>
            }
          />
        </div>
      )}

      <ConfirmActionDialog
        open={confirmNutId !== null}
        title="¿Eliminar este nutriente? Se verificará que no esté en uso."
        confirmLabel="Eliminar"
        onConfirm={() => {
          const id = confirmNutId;
          setConfirmNutId(null);
          if (id !== null) void handleDeleteNut(id);
        }}
        onCancel={() => setConfirmNutId(null)}
      />
    </>
  );
}
