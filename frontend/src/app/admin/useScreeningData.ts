import { useEffect, useState } from "react";
import {
  api,
  type Appointment,
  type BodyMetric,
  type CustomerImage,
} from "./api";
import { toErrorState, type ErrorState } from "./ErrorBanner";

export interface ScreeningData {
  images: CustomerImage[];
  bodyMetrics: BodyMetric[];
  appointments: Appointment[];
}

/**
 * Loads the three per-customer screening lists together; appointments come
 * from the GLOBAL endpoint and are filtered client-side (see the component
 * docblock). Returns the lists, the load error, the reload counter and its
 * setter, plus the data setter (the status changer patches the list in place).
 */
export function useScreeningData(customerId: number) {
  const [data, setData] = useState<ScreeningData | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [reload, setReload] = useState(0);

  // All three lists together; appointments filtered client-side (see docblock).
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.listCustomerImages(customerId),
      api.listCustomerBodyMetrics(customerId),
      api.listAppointments(),
    ])
      .then(([images, metrics, appointments]) => {
        if (cancelled) return;
        setData({
          images: [...images.images].sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
          ),
          // Newest measured_at first (the wire may send any order).
          bodyMetrics: [...metrics.bodyMetrics].sort(
            (a, b) => b.measuredAt.localeCompare(a.measuredAt) || b.id - a.id,
          ),
          appointments: appointments.appointments
            .filter((a) => a.customerId === customerId)
            .sort((a, b) => b.id - a.id),
        });
        setError(null);
      })
      .catch((e) => {
        if (!cancelled) setError(toErrorState(e));
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, reload]);

  return { data, error, reload, setReload, setData };
}
