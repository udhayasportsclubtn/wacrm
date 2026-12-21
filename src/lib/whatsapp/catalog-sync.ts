import type { SupabaseClient } from '@supabase/supabase-js'

export const DEFAULT_PRODUCT_FEED_URL = 'https://www.udhayasportsclub.in/udhaya-sports-club-meta-catalog.csv'
const FETCH_TIMEOUT_MS = 15_000
const UPSERT_BATCH_SIZE = 100

export function getProductFeedUrl(): string {
  const configured = process.env.PRODUCT_FEED_URL?.trim()
  return configured || DEFAULT_PRODUCT_FEED_URL
}

export function getCatalogId(): string {
  return process.env.WHATSAPP_CATALOG_ID?.trim() ?? ''
}

export interface ParsedProductRow {
  retailer_id: string
  title: string
  description: string | null
  price: number | null
  sale_price: number | null
  currency: string
  availability: string | null
  image_url: string | null
  product_url: string | null
  category: string | null
  brand: string | null
  item_group_id: string | null
}

export interface ProductSyncResult {
  synced: number
  feedTotal: number
  syncedAt: string
}

/**
 * RFC-4180 CSV parser supporting quoted multiline fields, escaped quotes (""),
 * CRLF/LF newlines, and a leading UTF-8 BOM.
 */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  // Drop trailing completely empty lines.
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''))
}

/**
 * Parses Meta catalog price strings such as "134.00 INR" or "1,250.50 INR".
 */
export function parseMetaPrice(raw?: string | null): {
  amount: number | null
  currency: string
} {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return { amount: null, currency: 'INR' }

  const match = trimmed.match(/^([0-9][0-9,]*(?:\.[0-9]+)?)\s*([A-Za-z]{3})?$/)
  if (!match) return { amount: null, currency: 'INR' }

  const numeric = Number(match[1].replace(/,/g, ''))
  const currency = match[2] ? match[2].toUpperCase() : 'INR'
  return {
    amount: Number.isFinite(numeric) ? numeric : null,
    currency,
  }
}

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

/**
 * Parses a Meta product feed CSV string into normalized product rows.
 * Skips rows missing `id` or `title` and deduplicates by `retailer_id`
 * (last row wins).
 */
export function parseProductFeedCsv(csvText: string): ParsedProductRow[] {
  const rows = parseCsv(csvText)
  if (rows.length < 2) return []

  const headers = rows[0].map((h) => h.trim().toLowerCase())
  const idx = (name: string) => headers.indexOf(name)

  const idIdx = idx('id')
  const titleIdx = idx('title')
  const descIdx = idx('description')
  const priceIdx = idx('price')
  const salePriceIdx = idx('sale_price')
  const availIdx = idx('availability')
  const imgIdx = idx('image_link')
  const linkIdx = idx('link')
  const fbCatIdx = idx('fb_product_category')
  const googleCatIdx = idx('google_product_category')
  const brandIdx = idx('brand')
  const groupIdx = idx('item_group_id')

  if (idIdx === -1 || titleIdx === -1) {
    throw new Error('Product feed CSV is missing required "id" or "title" header.')
  }

  const byRetailerId = new Map<string, ParsedProductRow>()

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i]
    const retailerId = (idIdx >= 0 ? cols[idIdx] : '')?.trim()
    const title = (titleIdx >= 0 ? cols[titleIdx] : '')?.trim()
    if (!retailerId || !title) continue

    const priceParsed = parseMetaPrice(priceIdx >= 0 ? cols[priceIdx] : undefined)
    const saleParsed = parseMetaPrice(
      salePriceIdx >= 0 ? cols[salePriceIdx] : undefined
    )

    const category =
      emptyToNull(fbCatIdx >= 0 ? cols[fbCatIdx] : undefined) ??
      emptyToNull(googleCatIdx >= 0 ? cols[googleCatIdx] : undefined)

    byRetailerId.set(retailerId, {
      retailer_id: retailerId,
      title,
      description: emptyToNull(descIdx >= 0 ? cols[descIdx] : undefined),
      price: priceParsed.amount,
      sale_price: saleParsed.amount,
      currency: priceParsed.currency || saleParsed.currency || 'INR',
      availability: emptyToNull(availIdx >= 0 ? cols[availIdx] : undefined),
      image_url: emptyToNull(imgIdx >= 0 ? cols[imgIdx] : undefined),
      product_url: emptyToNull(linkIdx >= 0 ? cols[linkIdx] : undefined),
      category,
      brand: emptyToNull(brandIdx >= 0 ? cols[brandIdx] : undefined),
      item_group_id: emptyToNull(groupIdx >= 0 ? cols[groupIdx] : undefined),
    })
  }

  return Array.from(byRetailerId.values())
}

async function fetchProductFeedRows(feedUrl?: string): Promise<ParsedProductRow[]> {
  const url = feedUrl?.trim() || getProductFeedUrl()
  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  } catch {
    throw new Error('PRODUCT_FEED_URL is not a valid URL.')
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('PRODUCT_FEED_URL must use http or https.')
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(parsedUrl.toString(), {
      signal: ctrl.signal,
      cache: 'no-store',
    })
    if (!res.ok) {
      throw new Error(`Product feed fetch failed: HTTP ${res.status}`)
    }
    const csvText = await res.text()
    const parsed = parseProductFeedCsv(csvText)
    if (parsed.length === 0) {
      throw new Error('Product feed returned 0 valid products; sync aborted.')
    }
    return parsed
  } finally {
    clearTimeout(timer)
  }
}

async function upsertProductRows(
  db: SupabaseClient,
  accountId: string,
  rows: ParsedProductRow[],
  syncedAt: string
): Promise<number> {
  let synced = 0
  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + UPSERT_BATCH_SIZE).map((row) => ({
      account_id: accountId,
      ...row,
      synced_at: syncedAt,
    }))
    const { error } = await db
      .from('products')
      .upsert(batch, { onConflict: 'account_id,retailer_id' })
    if (error) {
      throw new Error(`Failed to upsert products batch: ${error.message}`)
    }
    synced += batch.length
  }
  return synced
}

/**
 * Fetches the CSV feed and upserts all products for one account.
 * Must be called with a service-role Supabase client (clients have read-only RLS).
 */
export async function syncProductsFromFeed(
  db: SupabaseClient,
  accountId: string,
  feedUrl?: string
): Promise<ProductSyncResult> {
  const rows = await fetchProductFeedRows(feedUrl)
  const syncedAt = new Date().toISOString()
  const synced = await upsertProductRows(db, accountId, rows, syncedAt)
  return { synced, feedTotal: rows.length, syncedAt }
}

/**
 * Fetches the CSV feed once and upserts products for every account with a
 * connected WhatsApp config. Used by the hourly cron endpoint.
 */
export async function syncProductsForAllConnectedAccounts(
  db: SupabaseClient,
  feedUrl?: string
): Promise<{
  accounts: number
  feedTotal: number
  syncedAt: string
  results: Array<{ accountId: string; synced: number; error?: string }>
}> {
  const rows = await fetchProductFeedRows(feedUrl)
  const syncedAt = new Date().toISOString()

  const { data: configs, error } = await db
    .from('whatsapp_config')
    .select('account_id')
    .eq('status', 'connected')

  if (error) {
    throw new Error(`Failed to load connected WhatsApp accounts: ${error.message}`)
  }

  const accountIds = Array.from(
    new Set((configs ?? []).map((c) => c.account_id as string).filter(Boolean))
  )

  const results: Array<{ accountId: string; synced: number; error?: string }> = []
  for (const accountId of accountIds) {
    try {
      const synced = await upsertProductRows(db, accountId, rows, syncedAt)
      results.push({ accountId, synced })
    } catch (err) {
      results.push({
        accountId,
        synced: 0,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return {
    accounts: accountIds.length,
    feedTotal: rows.length,
    syncedAt,
    results,
  }
}
