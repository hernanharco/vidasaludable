import { useEffect, useState } from "react";

import { ProductCardInfo, VideoCardInfo } from "./types";

/**
 * useChatCatalogs — the two deferred catalog lists (videos + products) moved
 * verbatim out of ChatSession.tsx (T16, odd/tasks/file-size-refactor.md).
 *
 * The orchestrator passes `enabled` = `phase === "chat"`, so a visit that
 * never clears the access-code gate never pays for these requests — the
 * deferred-fetch behaviour of the original `[phase]` effects is unchanged.
 * Best-effort / fail-open contract unchanged: a failure leaves an empty map
 * and never blocks consent, gates, or chat.
 */
export function useChatCatalogs({ enabled }: { enabled: boolean }) {
  // ENABLED video segments for `[VIDEO:<id>]` cards — fetched once the
  // access-code gate is cleared (see the catalog effect below).
  const [videos, setVideos] = useState<Map<number, VideoCardInfo>>(() => new Map());

  // T6 — Catalog products for `[REF]` citations — same deferred load as the
  // videos. Best-effort contract unchanged: failure → empty map, never blocks chat.
  const [products, setProducts] = useState<Map<string, ProductCardInfo>>(() => new Map());

  // T1/S2d — resolve the persisted `[VIDEO:<id>]` markers in assistant replies
  // (live and reloaded history) into clickable cards. Deferred until
  // `phase === "chat"`: a visit that never clears the access-code gate must not
  // pay for this request. Best-effort only — a failure here must never block
  // consent, gates, or chat.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/assistant/videos");
        if (!res.ok) return;
        const data = (await res.json()) as { videos?: unknown };
        const list = Array.isArray(data?.videos) ? data.videos : [];
        const map = new Map<number, VideoCardInfo>();
        for (const item of list) {
          if (item == null || typeof item !== "object") continue;
          const v = item as Partial<VideoCardInfo>;
          if (typeof v.id !== "number" || typeof v.title !== "string" || typeof v.url !== "string") {
            continue;
          }
          map.set(v.id, {
            id: v.id,
            title: v.title,
            condition: typeof v.condition === "string" ? v.condition : null,
            summary: typeof v.summary === "string" ? v.summary : "",
            url: v.url,
            speaker: typeof v.speaker === "string" ? v.speaker : "",
            // T4 Phase A: optional raw seconds (numbers only; the card
            // formats them to mm:ss; absent times → no chip, no crash).
            ...(typeof v.startS === "number" ? { startS: v.startS } : {}),
            ...(typeof v.endS === "number" ? { endS: v.endS } : {}),
          });
        }
        if (!cancelled) setVideos(map);
      } catch {
        // Video cards are best-effort; chat keeps working without them
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  // T1/S2d — resolve the `[REF]` citations in agent replies into ProductCards,
  // deferred to `phase === "chat"` for the same reason as the videos.
  // Best-effort only — a failure here must never block consent, gates, or chat.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/assistant/products");
        if (!res.ok) return;
        const data = (await res.json()) as { products?: unknown };
        const list = Array.isArray(data?.products) ? data.products : [];
        const map = new Map<string, ProductCardInfo>();
        for (const item of list) {
          if (item == null || typeof item !== "object") continue;
          const p = item as Partial<ProductCardInfo>;
          if (
            typeof p.reference !== "string" ||
            typeof p.name !== "string" ||
            typeof p.price !== "number"
          ) {
            continue;
          }
          map.set(p.reference, {
            reference: p.reference,
            name: p.name,
            price: p.price,
            category: typeof p.category === "string" ? p.category : "",
            benefits: typeof p.benefits === "string" ? p.benefits : "",
            disclaimer: typeof p.disclaimer === "string" ? p.disclaimer : "",
          });
        }
        if (!cancelled) setProducts(map);
      } catch {
        // Product cards are best-effort; chat keeps working without them
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { videos, products };
}
