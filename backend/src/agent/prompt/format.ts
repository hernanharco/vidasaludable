/**
 * Display formatting for the prompt blocks.
 *
 * One rule for every formatter: a non-numeric stored value degrades to the
 * raw trimmed string instead of NaN (defensive, never "undefined" or "NaN"
 * in the prompt).
 */

/**
 * Normalizes a profile field for display: null/undefined/blank-string all
 * degrade to null so empty intake answers never render a label.
 */
export function presentProfileField(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

/**
 * intake-health-data S5 — renders height meters with two decimals and the
 * Spanish decimal comma (1.7 → "1,70 m"). A non-numeric stored value
 * degrades to the raw trimmed string instead of NaN (defensive, mirroring
 * presentProfileField).
 */
export function formatMeters(value: string | number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return `${value} m`;
  return `${n.toFixed(2).replace(".", ",")} m`;
}

/**
 * Formats one stored metric for display: integers stay bare, non-integers
 * gain the Spanish decimal comma (same display rule as formatMeters);
 * a non-numeric stored value degrades to the raw string (defensive, mirroring
 * presentProfileField — never "NaN").
 */
export function formatMetric(value: number | string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
}

/**
 * Local YouTube-style timestamp for the prompt's human-readable segment
 * lines (T4 Phase A). Storage and API payloads keep integer seconds; only
 * display layers format. Invalid input degrades to 0:00 (mirrors the
 * frontend `formatTime` in frontend/src/app/lib/format.ts).
 */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Segment time range in YouTube style: `0:05–1:49` (no spaces). */
export function formatTimeRange(startS: number, endS: number): string {
  return `${formatTime(startS)}–${formatTime(endS)}`;
}
