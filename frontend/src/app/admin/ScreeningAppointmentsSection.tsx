import { useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import {
  api,
  type Appointment,
  type AppointmentStatus,
} from "./api";
import { toErrorState } from "./ErrorBanner";
import {
  APPOINTMENT_STATUSES,
  formatDateTime,
  STATUS_BADGE,
  STATUS_LABEL,
} from "./screeningConstants";
import type { ScreeningData } from "./useScreeningData";

export function ScreeningAppointmentsSection({
  appointments,
  onUpdated,
}: {
  appointments: Appointment[];
  onUpdated: Dispatch<SetStateAction<ScreeningData | null>>;
}) {
  // Status changer (one select in flight at a time)
  const [savingStatusId, setSavingStatusId] = useState<number | null>(null);

  const changeStatus = async (id: number, status: AppointmentStatus) => {
    setSavingStatusId(id);
    try {
      const res = await api.updateAppointment(id, { status });
      onUpdated((prev) =>
        prev
          ? {
              ...prev,
              appointments: prev.appointments.map((a) =>
                a.id === id ? res.appointment : a,
              ),
            }
          : prev,
      );
      toast.success("Estado de la cita actualizado");
    } catch (e) {
      toast.error(`No se pudo actualizar la cita: ${toErrorState(e).detail}`);
    } finally {
      setSavingStatusId(null);
    }
  };

  return (
    <section>
      <h2 className="font-serif text-lg">Citas</h2>
      {appointments.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500">Sin citas solicitadas.</p>
      ) : (
        <ul className="mt-2 border border-stone-200 divide-y divide-stone-100">
          {appointments.map((a) => (
            <li key={a.id} className="px-4 py-3 bg-white text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="font-medium">{a.reason}</span>
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE[a.status] ?? STATUS_BADGE.pendiente}`}
                >
                  {STATUS_LABEL[a.status] ?? a.status}
                </span>
              </div>
              {a.notes && (
                <p className="mt-1 text-xs text-stone-600">{a.notes}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs text-stone-500">
                  Solicitada el {formatDateTime(a.createdAt)}
                </span>
                <label
                  htmlFor={`appt-status-${a.id}`}
                  className="text-xs text-stone-500"
                >
                  Estado
                </label>
                <select
                  id={`appt-status-${a.id}`}
                  value={a.status}
                  disabled={savingStatusId === a.id}
                  onChange={(e) =>
                    changeStatus(a.id, e.target.value as AppointmentStatus)
                  }
                  className="border border-stone-300 px-2 py-1 text-xs bg-white"
                >
                  {APPOINTMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
