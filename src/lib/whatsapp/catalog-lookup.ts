import type { SupabaseClient } from '@supabase/supabase-js'

// Match the Graph API version used in meta-api.ts.
const GRAPH_VERSION = 'v21.0'
const META_LOOKUP_TIMEOUT_MS = 4_000

export interface CatalogProductDetails {
  retailer_id: string
  name: string | null
  description: string | null
  image_url: string | null
  product_url: string | null
  category: string | null
  source: 'db' | 'meta'
}

export interface WhatsAppOrderItemInput {
  product_retailer_id: string
  quantity: number
  item_price: number
  currency: string
}

export interface OrderItemSnapshot {
  product_retailer_id: string
  quantity: number
  item_price: number
  currency: string
  line_total: number
  name: string | null
  description: string | null
  image_url: string | null
  product_url: string | null
  category: string | null
  source: 'db' | 'meta' | 'none'
}

export interface OrderPayload {
  catalog_id: string | null
  currency: string
  total_amount: number
  customer_note: string | null
  items: OrderItemSnapshot[]
}

/**
 * Looks up full product details for the retailer IDs in a WhatsApp order:
 *   1. Queries the account-scoped Supabase `products` cache first.
 *   2. Falls back to the Meta Graph API catalog endpoint for any IDs missing
 *      locally, using the `Authorization: Bearer` header (never a query param).
 *
 * Strictly best-effort: failures warn and return partial/empty results so
 * inbound webhook processing never fails.
 */
export async function lookupProductsForOrder(args: {
  db: SupabaseClient
  accountId: string
  catalogId: string
  retailerIds: string[]
  accessToken: string
}): Promise<Record<string, CatalogProductDetails>> {
  const { db, accountId, catalogId, retailerIds, accessToken } = args
  const found: Record<string, CatalogProductDetails> = {}

  const uniqueIds = Array.from(
    new Set(retailerIds.map((id) => id?.trim()).filter(Boolean))
  )
  if (uniqueIds.length === 0) return found

  // 1. Local Supabase `products` table lookup (synced from CSV feed).
  try {
    const { data, error } = await db
      .from('products')
      .select('retailer_id, title, description, image_url, product_url, category')
      .eq('account_id', accountId)
      .in('retailer_id', uniqueIds)

    if (error) {
      console.warn('[catalog] products DB lookup failed:', error.message)
    } else {
      for (const row of data ?? []) {
        const rid = String(row.retailer_id ?? '').trim()
        if (!rid) continue
        found[rid] = {
          retailer_id: rid,
          name: (row.title as string | null) ?? null,
          description: (row.description as string | null) ?? null,
          image_url: (row.image_url as string | null) ?? null,
          product_url: (row.product_url as string | null) ?? null,
          category: (row.category as string | null) ?? null,
          source: 'db',
        }
      }
    }
  } catch (e) {
    console.warn('[catalog] products DB lookup error:', e instanceof Error ? e.message : e)
  }

  // 2. Meta Graph API fallback for any retailer IDs not found in Supabase.
  const missingIds = uniqueIds.filter((id) => !found[id])
  const effectiveCatalogId =
    catalogId?.trim() || process.env.WHATSAPP_CATALOG_ID?.trim() || ''

  if (missingIds.length === 0 || !effectiveCatalogId || !accessToken) {
    return found
  }

  await Promise.all(
    missingIds.map(async (rid) => {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), META_LOOKUP_TIMEOUT_MS)
      try {
        const params = new URLSearchParams({
          fields: 'retailer_id,name,description,image_url,url',
          filter: JSON.stringify({ retailer_id: { eq: rid } }),
        })
        const res = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(effectiveCatalogId)}/products?${params}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: ctrl.signal,
          }
        )
        const json = await res.json().catch(() => null)
        if (!res.ok) {
          console.warn(
            '[catalog] Meta fallback lookup failed:',
            json?.error?.message ?? res.status
          )
          return
        }
        const product = json?.data?.[0]
        if (!product) return
        found[rid] = {
          retailer_id: rid,
          name: typeof product.name === 'string' ? product.name : null,
          description:
            typeof product.description === 'string' ? product.description : null,
          image_url: typeof product.image_url === 'string' ? product.image_url : null,
          product_url: typeof product.url === 'string' ? product.url : null,
          category: null,
          source: 'meta',
        }
      } catch (e) {
        console.warn('[catalog] Meta fallback lookup error:', e instanceof Error ? e.message : e)
      } finally {
        clearTimeout(timer)
      }
    })
  )

  return found
}

/**
 * Builds the structured OrderPayload stored on `messages.order_payload` and
 * mirrored into `orders`.
 */
export function buildOrderPayload(args: {
  catalogId?: string | null
  customerNote?: string | null
  items: WhatsAppOrderItemInput[]
  detailsByRetailerId: Record<string, CatalogProductDetails>
}): OrderPayload {
  const { catalogId, customerNote, items, detailsByRetailerId } = args

  const enrichedItems: OrderItemSnapshot[] = items.map((item) => {
    const qty = Number(item.quantity) || 0
    const unitPrice = Number(item.item_price) || 0
    const lineTotal = Math.round(unitPrice * qty * 100) / 100
    const detail = detailsByRetailerId[item.product_retailer_id]
    return {
      product_retailer_id: item.product_retailer_id,
      quantity: qty,
      item_price: unitPrice,
      currency: item.currency || 'INR',
      line_total: lineTotal,
      name: detail?.name ?? null,
      description: detail?.description ?? null,
      image_url: detail?.image_url ?? null,
      product_url: detail?.product_url ?? null,
      category: detail?.category ?? null,
      source: detail?.source ?? 'none',
    }
  })

  const currency = enrichedItems[0]?.currency || 'INR'
  const totalAmount =
    Math.round(enrichedItems.reduce((sum, i) => sum + i.line_total, 0) * 100) / 100

  return {
    catalog_id: catalogId?.trim() || null,
    currency,
    total_amount: totalAmount,
    customer_note: customerNote?.trim() || null,
    items: enrichedItems,
  }
}

/**
 * Plain-text summary used as `messages.content_text`, conversation list
 * previews, and Android push notification bodies.
 */
export function buildOrderSummaryText(order: OrderPayload): string {
  if (order.items.length === 0) return '🛒 Order received'
  const fmt = (n: number) => n.toLocaleString('en-IN')
  const lines = order.items.map(
    (i) =>
      `• ${i.name ?? i.product_retailer_id} × ${i.quantity} — ${i.currency} ${fmt(i.line_total)}`
  )
  const note = order.customer_note ? `\nNote: ${order.customer_note}` : ''
  return `🛒 Order received\n${lines.join('\n')}\nTotal: ${order.currency} ${fmt(order.total_amount)}${note}`
}
