import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { listCatalogProductSets } from '@/lib/whatsapp/meta-api'
import { getCatalogId } from '@/lib/whatsapp/catalog-sync'

/**
 * Read-only proxy for live Meta catalog product sets (`/{catalog_id}/product_sets`).
 * Any authenticated account member (viewer+) can read; editing remains in Meta.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')

    const catalogId = getCatalogId()
    if (!catalogId) {
      return NextResponse.json(
        { error: 'WHATSAPP_CATALOG_ID is not configured on the server.' },
        { status: 503 }
      )
    }

    const { data: config, error: cfgErr } = await supabase
      .from('whatsapp_config')
      .select('access_token')
      .eq('account_id', accountId)
      .single()

    if (cfgErr || !config?.access_token) {
      return NextResponse.json(
        { error: 'WhatsApp is not configured for this account.' },
        { status: 400 }
      )
    }

    const accessToken = decrypt(config.access_token)
    const sets = await listCatalogProductSets({ catalogId, accessToken })
    return NextResponse.json({ catalog_id: catalogId, sets })
  } catch (error) {
    console.error('[catalog/sets] failed:', error instanceof Error ? error.message : error)
    if (
      error &&
      typeof error === 'object' &&
      'name' in error &&
      (error.name === 'UnauthorizedError' || error.name === 'ForbiddenError')
    ) {
      return toErrorResponse(error)
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load product sets' },
      { status: 502 }
    )
  }
}
