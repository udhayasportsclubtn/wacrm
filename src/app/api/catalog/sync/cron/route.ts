import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { syncProductsForAllConnectedAccounts } from '@/lib/whatsapp/catalog-sync'

/**
 * Hourly scheduled sync of the website CSV product feed into Supabase
 * `products`. Protected by the same `x-cron-secret` header /
 * `AUTOMATION_CRON_SECRET` env var used by `/api/automations/cron`.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await syncProductsForAllConnectedAccounts(supabaseAdmin())
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    console.error(
      '[catalog/sync/cron] failed:',
      error instanceof Error ? error.message : error
    )
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron product sync failed' },
      { status: 502 }
    )
  }
}
