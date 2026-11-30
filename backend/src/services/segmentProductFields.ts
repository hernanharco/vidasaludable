/**
 * Product-field coercion for segment writes.
 *
 * The admin wire accepts arrays OR JSON strings for `product_mentions` and
 * `product_references`; these helpers turn either shape into a plain string[]
 * and normalize a single value for storage. Pure, no DB access.
 */

/**
 * Parses the persisted JSON-array of a segment's product lists. Defensive,
 * mirroring parseGuidanceRefs: a corrupted row degrades to an empty list
 * instead of crashing the chat (never throws).
 */
export function parseSegmentProductList(raw: string | null | undefined): string[] {
  if (typeof raw !== "string" || raw === "") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

/**
 * Write-side normalization for product fields: arrays are stringified (the
 * persisted form), strings pass through, `undefined` leaves the column
 * untouched (drizzle skips it), `null` clears it.
 */
export function normalizeProductField(
  value: string[] | string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return Array.isArray(value) ? JSON.stringify(value) : value;
}
