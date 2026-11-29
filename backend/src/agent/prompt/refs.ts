/**
 * Marker scanners for the model's reply.
 *
 * Both return unique values in first-appearance order, so a repeated marker
 * never duplicates a card in the frontend.
 */

/** Scans a reply for catalog references written as `[REF]` and returns them. */
export function extractProductRefs(reply: string): string[] {
  const matches = reply.match(/\[(\d{4,6})\]/g) ?? [];
  return [...new Set(matches.map((m) => m.replace(/[\[\]]/g, "")))];
}

/**
 * Scans a reply for video markers written as `[VIDEO:id]` and returns the
 * unique numeric ids in first-appearance order (mirrors extractProductRefs;
 * non-numeric or empty ids like `[VIDEO:abc]` never match).
 */
export function extractVideoRefs(reply: string): number[] {
  const matches = reply.match(/\[VIDEO:(\d+)\]/g) ?? [];
  return [...new Set(matches.map((m) => Number(m.replace("[VIDEO:", "").replace("]", ""))))];
}
