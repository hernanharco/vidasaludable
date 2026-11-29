import type { CatalogContext, GuidanceContext, PurchaseContext } from "../types.js";

/**
 * Catalog, purchase history and doctor guidance blocks.
 *
 * Convention shared with every other block: an empty knowledge base renders
 * "" (no stale header) — except the catalog, which must always say that it is
 * empty so the model never recommends an invented product.
 */

export function catalogBlock(ctx: CatalogContext): string {
  if (ctx.products.length === 0) {
    return "CATÁLOGO DISPONIBLE: (vacío en este momento — no recomiendes ningún producto).";
  }
  const lines = ctx.products.map(
    (p) =>
      `- [${p.reference}] ${p.name} — ${p.category}. Dosis: ${p.dosage}. Beneficios: ${p.benefits}. ${p.disclaimer}`,
  );
  return `CATÁLOGO DISPONIBLE (referencias válidas):\n${lines.join("\n")}`;
}

export function purchasesBlock(purchases: PurchaseContext | null): string {
  if (!purchases || purchases.refs.length === 0) {
    return "HISTORIAL DE COMPRAS DEL USUARIO: (sin compras registradas).";
  }
  return `HISTORIAL DE COMPRAS DEL USUARIO (referencias compradas, para personalizar sugerencias preventivas): ${purchases.refs.join(", ")}`;
}

/**
 * Doctor-authored guidance block. Omitted entirely when no guidance is
 * enabled — an empty knowledge base must never look like an empty context.
 */
export function guidanceBlock(ctx: GuidanceContext): string {
  if (ctx.items.length === 0) {
    return "";
  }
  const lines = ctx.items.map(
    (g) => `- [${g.title}]: ${g.content} (productos: [${g.productReferences.join(", ")}])`,
  );
  return `GUÍAS DE LA DOCTORA (conocimiento clínico del profesional — úsalas para enriquecer las recomendaciones preventivas):\n${lines.join("\n")}`;
}
