import { useState } from "react";
import { toast } from "sonner";
import { api } from "./api";
import { DataTable, type DataTableColumn } from "./DataTable";
import type { AssessmentSymptom } from "./api";
import { ConfirmActionDialog } from "./ConfirmActionDialog";

type SymptomsPanelProps = {
  active: boolean;
  symptoms: AssessmentSymptom[];
  reloadSymptoms: () => Promise<void>;
  reloadMappings: () => Promise<void>;
  onError: (message: string | null) => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
};

export function SymptomsPanel({
  active,
  symptoms,
  reloadSymptoms,
  reloadMappings,
  onError,
  saving,
  setSaving,
}: SymptomsPanelProps) {
  const [symForm, setSymForm] = useState<{ id: string; nameEs: string }>({ id: "", nameEs: "" });
  const [editingSymId, setEditingSymId] = useState<number | null>(null);

  const [confirmSymId, setConfirmSymId] = useState<number | null>(null);

  // ─── Symptom handlers ──────────────────────────────────────────────

  async function handleSymSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError(null);
    try {
      if (editingSymId !== null) {
        await api.updateAssessmentSymptom(editingSymId, { nameEs: symForm.nameEs });
      } else {
        const id = Number(symForm.id);
        if (!Number.isInteger(id) || id < 1) throw new Error("El ID debe ser un número entero positivo");
        await api.createAssessmentSymptom({ id, nameEs: symForm.nameEs });
      }
      setSymForm({ id: "", nameEs: "" });
      setEditingSymId(null);
      await reloadSymptoms();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  function startEditSym(s: AssessmentSymptom) {
    setEditingSymId(s.id);
    setSymForm({ id: String(s.id), nameEs: s.nameEs });
    onError(null);
  }

  async function handleDeleteSym(id: number) {
    try {
      await api.deleteAssessmentSymptom(id);
      await reloadSymptoms();
      await reloadMappings();
      toast.success("Síntoma eliminado");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al eliminar");
    }
  }

  // ─── DataTable columns (S4: shared DataTable replaces the local
  // mouse-only useTableSort/SortableTh; sort is now keyboard-accessible) ──

  const symptomColumns: DataTableColumn<AssessmentSymptom>[] = [
    {
      key: "id",
      header: "ID",
      sortable: true,
      cellClassName: "font-mono text-xs",
      render: (s) => s.id,
    },
    { key: "nameEs", header: "Nombre", sortable: true, truncate: true, render: (s) => s.nameEs },
    {
      key: "acciones",
      header: "Acciones",
      align: "right",
      cellClassName: "space-x-2",
      render: (s) => (
        <>
          <button
            onClick={() => startEditSym(s)}
            className="text-xs text-stone-500 hover:text-stone-700"
          >
            Editar
          </button>
          <button
            onClick={() => setConfirmSymId(s.id)}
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
      {/* ─── Symptoms Tab ─────────────────────────────────────────── */}
      {active && (
        <div className="space-y-4">
          <form onSubmit={handleSymSubmit} className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
            <h2 className="text-sm font-medium text-stone-700">
              {editingSymId !== null ? `Editar síntoma #${editingSymId}` : "Nuevo síntoma"}
            </h2>
            <div className="flex gap-3 items-end">
              <label className="text-xs text-stone-600 w-24">
                ID
                <input
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={symForm.id}
                  onChange={(e) => setSymForm((f) => ({ ...f, id: e.target.value }))}
                  placeholder="Ej: 1"
                  disabled={editingSymId !== null}
                  required
                />
              </label>
              <label className="text-xs text-stone-600 flex-1">
                Nombre (ES)
                <input
                  className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm rounded-lg"
                  value={symForm.nameEs}
                  onChange={(e) => setSymForm((f) => ({ ...f, nameEs: e.target.value }))}
                  placeholder="Ej: Dolor de cabeza"
                  required
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? "Guardando…" : editingSymId !== null ? "Actualizar" : "Crear"}
              </button>
              {editingSymId !== null && (
                <button
                  type="button"
                  onClick={() => { setEditingSymId(null); setSymForm({ id: "", nameEs: "" }); }}
                  className="px-4 py-2 text-sm text-stone-500 hover:text-stone-700"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          <DataTable
            columns={symptomColumns}
            rows={symptoms}
            getRowKey={(s) => String(s.id)}
            emptyMessage="No hay síntomas cargados."
            searchable
            searchText={(s) => `${s.nameEs} ${s.id}`}
            initialSort={{ key: "id", dir: "asc" }}
            containerClassName="bg-white rounded-xl border border-stone-200"
            footer={
              <div className="px-4 py-2 text-xs text-stone-400 border-t border-stone-100">
                {symptoms.length} síntomas
              </div>
            }
          />
        </div>
      )}

      <ConfirmActionDialog
        open={confirmSymId !== null}
        title="¿Eliminar este síntoma? Se verificará que no esté en uso."
        confirmLabel="Eliminar"
        onConfirm={() => {
          const id = confirmSymId;
          setConfirmSymId(null);
          if (id !== null) void handleDeleteSym(id);
        }}
        onCancel={() => setConfirmSymId(null)}
      />
    </>
  );
}
