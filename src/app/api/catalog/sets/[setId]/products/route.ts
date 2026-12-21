import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { listProductSetProducts } from '@/lib/whatsapp/meta-api'
import { isNumericMetaId } from '@/lib/whatsapp/waba-pairing'

/**
 * Read-only proxy for products inside a live Meta catalog product set
 * (`/{product_set_id}/products`).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ setId: string }> }
) {
  try {
    const { setId } = await context.params
    if (!setId || !isNumericMetaId(setId)) {
      return NextResponse.json({ error: 'Invalid product set ID.' }, { status: 400 })
    }

    const { supabase, accountId } = await requireRole('viewer')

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
    const products = await listProductSetProducts({
      productSetId: setId,
      accessToken,
    })
    return NextResponse.json({ set_id: setId, products })
  } catch (error) {
    console.error(
      '[catalog/sets/products] failed:',
      error instanceof Error ? error.message : error
    )
    if (
      error &&
      typeof error === 'object' &&
      'name' in error &&
      (error.name === 'UnauthorizedError' || error.name === 'ForbiddenError')
    ) {
      return toErrorResponse(error)
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load set products' },
      { status: 502 }
    )
  }
}
