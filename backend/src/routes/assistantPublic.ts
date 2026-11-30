import type { Hono } from "hono";
import { getCurrentConsent } from "../config/consent.js";
import type { AssistantServices } from "./assistantServices.js";

/**
 * Public chat-widget routes (no auth): consent version, enabled-segment
 * video map and the product catalog map the widget boot-fetches.
 */
export function registerAssistantPublicRoutes(app: Hono, services: AssistantServices): void {
  const { catalog, videos } = services;

  app.get("/consent", (c) => {
    return c.json(getCurrentConsent());
  });

  // Public segment map for the chat widget: ENABLED segments only, each with
  // its resolved YouTube URL (clip wins, original deep-link fallback).
  app.get("/videos", (c) => {
    const cards = videos.listEnabledSegmentCards();
    return c.json({
      videos: cards.map((card) => ({
        id: card.id, // SEGMENT id — the `[VIDEO:id]` marker the agent cites
        title: card.title,
        // segment-multi-symptom wire: the ordered symptom set + the DERIVED
        // condition (symptom names joined with " / ", null when empty).
        symptomIds: card.symptomIds,
        condition: card.condition,
        summary: card.summary,
        url: resolveSegmentUrl(card),
        speaker: card.speaker,
        // T4 Phase A: raw integer seconds — the frontend formats to mm:ss.
        startS: card.startS,
        endS: card.endS,
        // T5: valid catalog refs linked to the segment (parsed by the service),
        // for the frontend product cards that pair with `[VIDEO:id]` cites.
        productReferences: card.productReferences,
      })),
    });
  });

  // T6 — public product catalog for the chat widget's `[REF]` citations.
  // Same public surface as /assistant/videos (no auth): all products-table
  // rows, mapped to the exact ProductCard fields the frontend renders. The
  // payload deliberately exposes only the public card shape — size, dosage
  // and ingredients stay server-side.
  app.get("/products", (c) => {
    const rows = catalog.listAll();
    return c.json({
      products: rows.map((p) => ({
        reference: p.reference, // the `[ref]` citation token the agent writes
        name: p.name,
        price: p.price, // number on the wire; the card formats to es-ES currency
        category: p.category,
        benefits: p.benefits,
        disclaimer: p.disclaimer,
      })),
    });
  });
}

/**
 * URL resolution (ODD contract, exact rule): a physical clip on the owner's
 * channel wins — `watch?v=<clip>`; otherwise a deep link into the ORIGINAL
 * video at the segment start: `watch?v=<original>&t=<startS>` with INTEGER
 * seconds and no `s` suffix. The fallback is the pre-permission deep link
 * (docs/video-permissions.md) — the chat never depends on a clip existing.
 */
function resolveSegmentUrl(card: {
  clipYoutubeId: string | null;
  youtubeId: string;
  startS: number;
}): string {
  if (card.clipYoutubeId) {
    return `https://www.youtube.com/watch?v=${card.clipYoutubeId}`;
  }
  return `https://www.youtube.com/watch?v=${card.youtubeId}&t=${card.startS}`;
}

