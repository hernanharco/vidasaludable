// Pure sorting / filtering / pagination logic for the shared admin
// DataTable. Extracted verbatim from DataTable.tsx (T10, file-size-refactor):
// no component hooks, no shared state. DataTable.tsx re-exports this module, so
// every consumer keeps importing these helpers from "./DataTable".

export type SortDir = "asc" | "desc";

export type SortValue = string | number | boolean | null | undefined;

// ─── Pure logic (tested in S4c) ────────────────────────────────────

const COLLATOR = new Intl.Collator("es");

/** Strips diacritics via NFD so "Ácido" and "acido" compare equal. */
const stripDiacritics = (value: string): string =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Pure client-side row filter (S3a). Case- and accent-insensitive substring
 * match over `getText(row)`. The query is trimmed; an empty or blank query
 * returns the same `rows` array (identity, order unchanged). Matching rows
 * keep their input order (stable).
 */
export function filterRows<T>(
  rows: T[],
  query: string,
  getText: (row: T) => string,
): T[] {
  const needle = stripDiacritics(query.trim()).toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) =>
    stripDiacritics(getText(row)).toLowerCase().includes(needle),
  );
}

/**
 * Compares two sort values. Numbers compare numerically, booleans as 0/1,
 * everything else as locale strings. null/undefined always sort last,
 * regardless of direction.
 */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDir): number {
  const aNull = a == null;
  const bNull = b == null;
  if (aNull || bNull) {
    if (aNull && bNull) return 0;
    return aNull ? 1 : -1;
  }
  const factor = dir === "asc" ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * factor;
  if (typeof a === "boolean" && typeof b === "boolean") {
    return ((a ? 1 : 0) - (b ? 1 : 0)) * factor;
  }
  return COLLATOR.compare(String(a), String(b)) * factor;
}

/**
 * Returns a new array sorted by `key` (or the extracted value). Stable:
 * rows with equal sort values keep their input order in both directions.
 */
export function sortRows<T>(
  rows: readonly T[],
  key: string,
  dir: SortDir,
  getSortValue?: (row: T) => SortValue,
): T[] {
  const extract =
    getSortValue ??
    ((row: T) => (row as Record<string, unknown>)[key] as SortValue);
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (x, y) =>
        compareSortValues(extract(x.row), extract(y.row), dir) || x.index - y.index,
    )
    .map(({ row }) => row);
}

/** One page of rows. Out-of-range pages yield an empty slice; pageSize <= 0 disables pagination. */
export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): T[] {
  if (pageSize <= 0) return [...rows];
  if (!Number.isFinite(page) || page < 0) return [];
  const start = Math.floor(page) * pageSize;
  return rows.slice(start, start + pageSize);
}

/** Clamps a page index into [0, totalPages - 1]; 0 when there are no pages. */
export function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || totalPages <= 0) return 0;
  const last = Math.max(Math.floor(totalPages) - 1, 0);
  return Math.min(Math.max(Math.floor(page), 0), last);
}

/** Total pages for a row count; never fewer than one (the empty-state page). */
export function totalPagesFor(rowCount: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(Math.max(rowCount, 0) / pageSize));
}
