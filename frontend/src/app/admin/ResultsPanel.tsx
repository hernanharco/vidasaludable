import { DataTable, type DataTableColumn } from "./DataTable";
import type { AssessmentResult } from "./api";

type ResultsPanelProps = {
  active: boolean;
  results: AssessmentResult[];
  onError: (message: string | null) => void;
};

export function ResultsPanel({ active, results }: ResultsPanelProps) {
  const resultColumns: DataTableColumn<AssessmentResult>[] = [
    {
      key: "patientName",
      header: "Paciente",
      sortable: true,
      render: (r) => r.patientName,
    },
    {
      key: "patientSex",
      header: "Sexo",
      sortable: true,
      render: (r) => (
        <span
          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
            r.patientSex === "F" ? "bg-pink-100 text-pink-700" : "bg-blue-100 text-blue-700"
          }`}
        >
          {r.patientSex}
        </span>
      ),
    },
    {
      key: "patientAge",
      header: "Edad",
      align: "center",
      sortable: true,
      render: (r) => r.patientAge,
    },
    {
      key: "status",
      header: "Estado",
      sortable: true,
      render: (r) => (
        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
          {r.status}
        </span>
      ),
    },
    {
      key: "createdAt",
      header: "Creada",
      sortable: true,
      cellClassName: "text-xs text-stone-500",
      render: (r) => r.createdAt,
    },
    {
      key: "completedAt",
      header: "Completada",
      sortable: true,
      cellClassName: "text-xs text-stone-500",
      render: (r) => r.completedAt ?? "—",
    },
  ];

  return (
    <>
      {/* ─── Results Tab (read-only) ──────────────────────────────── */}
      {active && (
        <div>
          <DataTable
            columns={resultColumns}
            rows={results}
            getRowKey={(r) => r.id}
            emptyMessage="No hay evaluaciones completadas todavía."
            initialSort={{ key: "createdAt", dir: "desc" }}
            containerClassName="bg-white rounded-xl border border-stone-200"
            footer={
              <div className="px-4 py-2 text-xs text-stone-400 border-t border-stone-100">
                {results.length} evaluaciones completadas
              </div>
            }
          />
        </div>
      )}
    </>
  );
}
