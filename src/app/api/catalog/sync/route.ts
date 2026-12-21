import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { syncProductsFromFeed } from '@/lib/whatsapp/catalog-sync'

/**
 * Manual "Sync now" trigger for the read-only local products cache.
 * Authenticated for `agent+`; writes via service-role because the
 * `products` table is read-only under RLS.
 */
export async function POST() {
  try {
    const { accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`catalog-sync:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) {
      return rateLimitResponse(limit)
    }

    const result = await syncProductsFromFeed(supabaseAdmin(), accountId)
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    console.error('[catalog/sync] failed:', error instanceof Error ? error.message : error)
    // Preserve clean 401/403 from requireRole; return safe message otherwise.
    if (
      error &&
      typeof error === 'object' &&
      'name' in error &&
      (error.name === 'UnauthorizedError' || error.name === 'ForbiddenError')
    ) {
      return toErrorResponse(error)
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Product sync failed' },
      { status: 502 }
    )
  }
}
