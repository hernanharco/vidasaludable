import { ErrorBanner } from "./ErrorBanner";
import { ScreeningAppointmentsSection } from "./ScreeningAppointmentsSection";
import { ScreeningImagesSection } from "./ScreeningImagesSection";
import { ScreeningMetricsSection } from "./ScreeningMetricsSection";
import { useScreeningData } from "./useScreeningData";

/**
 * T3 (tamizaje-images, S2/S3) — the three screening sections appended to the
 * customer ficha: Cloudinary image history (grid + lightbox + base64 upload),
 * body-metrics (latest/newest-first record + quick form) and the appointment
 * requests with their CRM status machine.
 *
 * Loading precedent: the per-customer lists come from their own endpoints and
 * the appointments from the GLOBAL `GET /admin/appointments` filtered here by
 * customerId — the same client-side filtering the ficha uses for
 * recommendations/purchases/conversations (there is no per-customer
 * appointments endpoint).
 */

export function CustomerScreening({ customerId }: { customerId: number }) {
  const { data, error, setReload, setData } = useScreeningData(customerId);

  if (error) {
    return (
      <div className="mt-6">
        <ErrorBanner
          status={error.status}
          detail={error.detail}
          title={error.title}
          onRetry={() => setReload((n) => n + 1)}
        />
      </div>
    );
  }
  if (!data) {
    return <p className="mt-6 text-sm text-stone-500">Cargando tamizaje…</p>;
  }

  return (
    <div className="mt-6 space-y-6">
      {/* S2 — Cloudinary history: thumbnails + lightbox + base64 upload */}
      <ScreeningImagesSection
        images={data.images}
        customerId={customerId}
        onChanged={() => setReload((n) => n + 1)}
      />
      {/* S1 — optional, never-blocking record: newest-first list + alta rápida */}
      <ScreeningMetricsSection
        metrics={data.bodyMetrics}
        customerId={customerId}
        onChanged={() => setReload((n) => n + 1)}
      />
      {/* S3 — global list filtered here + the CRM status machine */}
      <ScreeningAppointmentsSection
        appointments={data.appointments}
        onUpdated={setData}
      />
    </div>
  );
}
