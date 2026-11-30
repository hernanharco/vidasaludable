import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  api,
  type BodyMetric,
  type BodyMetricField,
  type BodyMetricInput,
} from "./api";
import { toErrorState } from "./ErrorBanner";
import {
  emptyMetricForm,
  formatDateTime,
  INPUT,
  METRIC_FIELDS,
  PRIMARY_BUTTON,
} from "./screeningConstants";

export function ScreeningMetricsSection({
  metrics,
  customerId,
  onChanged,
}: {
  metrics: BodyMetric[];
  customerId: number;
  onChanged: () => void;
}) {
  // Quick metrics form
  const [metricDate, setMetricDate] = useState("");
  const [metricForm, setMetricForm] = useState<Record<BodyMetricField, string>>(
    emptyMetricForm,
  );
  const [savingMetric, setSavingMetric] = useState(false);

  const handleMetricSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload: BodyMetricInput = { measured_at: metricDate };
    for (const { field } of METRIC_FIELDS) {
      const raw = metricForm[field].trim();
      if (raw === "") continue; // partial records are valid by design
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        toast.error(`No se pudo guardar la medición: ${field} debe ser un número`);
        return;
      }
      payload[field] = num;
    }
    setSavingMetric(true);
    try {
      await api.createCustomerBodyMetric(customerId, payload);
      toast.success("Medición guardada");
      setMetricDate("");
      setMetricForm(emptyMetricForm());
      onChanged();
    } catch (e) {
      toast.error(`No se pudo guardar la medición: ${toErrorState(e).detail}`);
    } finally {
      setSavingMetric(false);
    }
  };

  return (
    <section>
      <h2 className="font-serif text-lg">Métricas corporales</h2>
      {metrics.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500">
          Sin métricas registradas.
        </p>
      ) : (
        <ul className="mt-2 space-y-3">
          {metrics.map((metric, index) => (
            <li
              key={metric.id}
              className="p-3 bg-white border border-stone-200"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <span className="text-sm font-medium">
                  {formatDateTime(metric.measuredAt)}
                  {index === 0 && (
                    <span className="ml-2 inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                      Última
                    </span>
                  )}
                </span>
                <span className="text-xs text-stone-500">
                  Fuente: {metric.source}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {METRIC_FIELDS.map(({ key, label, unit }) => {
                  const value = metric[key];
                  if (value == null) return null; // nulls skipped by design
                  return (
                    <span
                      key={key}
                      className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-xs font-medium"
                    >
                      {label}
                      {unit ? ` (${unit})` : ""}: {value}
                    </span>
                  );
                })}
                {METRIC_FIELDS.every(({ key }) => metric[key] == null) && (
                  <span className="text-xs text-stone-500">
                    Sin datos numéricos en este registro.
                  </span>
                )}
              </div>
              {metric.notes && (
                <p className="mt-1 text-xs text-stone-600">{metric.notes}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleMetricSubmit}
        noValidate
        className="mt-3 p-4 border border-stone-200 bg-stone-50 space-y-3"
      >
        <h3 className="text-sm font-semibold text-stone-700">
          Registrar medición
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="block text-xs font-medium text-stone-600">
            Fecha de medición
            <input
              type="date"
              required
              value={metricDate}
              onChange={(e) => setMetricDate(e.target.value)}
              className={INPUT}
            />
          </label>
          {METRIC_FIELDS.map(({ field, label, unit }) => (
            <label
              key={field}
              className="block text-xs font-medium text-stone-600"
            >
              {label}
              {unit ? ` (${unit})` : ""}
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={metricForm[field]}
                onChange={(e) =>
                  setMetricForm((f) => ({ ...f, [field]: e.target.value }))
                }
                placeholder="—"
                className={INPUT}
              />
            </label>
          ))}
        </div>
        <button
          type="submit"
          disabled={savingMetric}
          className={PRIMARY_BUTTON}
        >
          {savingMetric ? "Guardando…" : "Guardar medición"}
        </button>
      </form>
    </section>
  );
}
