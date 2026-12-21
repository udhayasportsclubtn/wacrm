export const PRODUCT_LIST_LIMITS = {
  maxSections: 10,
  maxProductsTotal: 30,
  sectionTitleMaxLength: 24,
  headerMaxLength: 60,
  bodyMaxLength: 1024,
  footerMaxLength: 60,
} as const

export interface ProductListSection {
  /** Visible section heading (≤ 24 chars per Meta). */
  title: string
  /** Product retailer IDs from the Meta catalog. */
  product_retailer_ids: string[]
}

export interface ProductListPayload {
  kind: 'product_list'
  catalog_id: string
  /** Required plain-text header (≤ 60 chars). */
  header: string
  /** Required body text (≤ 1024 chars). */
  body: string
  /** Optional footer text (≤ 60 chars). */
  footer?: string
  /** 1–10 sections, 1–30 unique product retailer IDs total. */
  sections: ProductListSection[]
}

export type ProductListValidation =
  | { ok: true }
  | { ok: false; error: string }

/**
 * Truncates a Meta product set name cleanly to fit WhatsApp's 24-character
 * section title limit (e.g. "Native Indian Fruit Baskets" → 24 chars).
 */
export function truncateSectionTitle(name: string): string {
  const cleaned = name.trim()
  if (cleaned.length <= PRODUCT_LIST_LIMITS.sectionTitleMaxLength) return cleaned
  return cleaned.slice(0, PRODUCT_LIST_LIMITS.sectionTitleMaxLength).trimEnd()
}

export function isProductListPayload(
  payload: unknown
): payload is ProductListPayload {
  return (
    Boolean(payload) &&
    typeof payload === 'object' &&
    (payload as { kind?: unknown }).kind === 'product_list'
  )
}

export function validateProductListPayload(
  payload: unknown
): ProductListValidation {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Catalog message payload is required.' }
  }
  const p = payload as Partial<ProductListPayload>
  if (p.kind !== 'product_list') {
    return { ok: false, error: 'Invalid catalog message kind.' }
  }
  if (typeof p.catalog_id !== 'string' || p.catalog_id.trim() === '') {
    return {
      ok: false,
      error: 'Catalog ID is missing. Configure WHATSAPP_CATALOG_ID on the server.',
    }
  }
  if (typeof p.header !== 'string' || p.header.trim() === '') {
    return { ok: false, error: 'Catalog message header is required.' }
  }
  if (p.header.length > PRODUCT_LIST_LIMITS.headerMaxLength) {
    return {
      ok: false,
      error: `Header exceeds the ${PRODUCT_LIST_LIMITS.headerMaxLength}-character limit.`,
    }
  }
  if (typeof p.body !== 'string' || p.body.trim() === '') {
    return { ok: false, error: 'Catalog message body text is required.' }
  }
  if (p.body.length > PRODUCT_LIST_LIMITS.bodyMaxLength) {
    return {
      ok: false,
      error: `Body text exceeds the ${PRODUCT_LIST_LIMITS.bodyMaxLength}-character limit.`,
    }
  }
  if (p.footer && p.footer.length > PRODUCT_LIST_LIMITS.footerMaxLength) {
    return {
      ok: false,
      error: `Footer exceeds the ${PRODUCT_LIST_LIMITS.footerMaxLength}-character limit.`,
    }
  }
  if (!Array.isArray(p.sections) || p.sections.length < 1) {
    return { ok: false, error: 'Select at least one category section.' }
  }
  if (p.sections.length > PRODUCT_LIST_LIMITS.maxSections) {
    return {
      ok: false,
      error: `A catalog message allows at most ${PRODUCT_LIST_LIMITS.maxSections} sections.`,
    }
  }

  const seenIds = new Set<string>()
  let totalProducts = 0

  for (const section of p.sections) {
    if (!section || typeof section.title !== 'string' || section.title.trim() === '') {
      return { ok: false, error: 'Every section needs a title.' }
    }
    if (section.title.length > PRODUCT_LIST_LIMITS.sectionTitleMaxLength) {
      return {
        ok: false,
        error: `Section title "${section.title}" exceeds the ${PRODUCT_LIST_LIMITS.sectionTitleMaxLength}-character limit.`,
      }
    }
    if (
      !Array.isArray(section.product_retailer_ids) ||
      section.product_retailer_ids.length < 1
    ) {
      return {
        ok: false,
        error: `Section "${section.title}" must include at least one product.`,
      }
    }
    for (const rawId of section.product_retailer_ids) {
      const rid = typeof rawId === 'string' ? rawId.trim() : ''
      if (!rid) {
        return { ok: false, error: `Section "${section.title}" contains an empty product ID.` }
      }
      if (seenIds.has(rid)) {
        return {
          ok: false,
          error: `Product "${rid}" appears more than once. Each product can only be in one section.`,
        }
      }
      seenIds.add(rid)
      totalProducts++
    }
  }

  if (totalProducts < 1) {
    return { ok: false, error: 'Select at least one product.' }
  }
  if (totalProducts > PRODUCT_LIST_LIMITS.maxProductsTotal) {
    return {
      ok: false,
      error: `A catalog message allows at most ${PRODUCT_LIST_LIMITS.maxProductsTotal} products in total.`,
    }
  }

  return { ok: true }
}

export function productListPreviewText(payload: ProductListPayload): string {
  const total = payload.sections.reduce(
    (sum, s) => sum + s.product_retailer_ids.length,
    0
  )
  const label = payload.header?.trim() || payload.body?.trim() || 'Product catalog'
  return `🛍️ ${label} (${total} ${total === 1 ? 'item' : 'items'})`
}
