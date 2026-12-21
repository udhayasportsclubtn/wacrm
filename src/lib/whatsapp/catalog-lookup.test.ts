import { describe, expect, it } from 'vitest'
import { buildOrderPayload, buildOrderSummaryText } from './catalog-lookup'

describe('buildOrderPayload', () => {
  it('enriches order items with catalog details and computes totals', () => {
    const payload = buildOrderPayload({
      catalogId: '1023733033397915',
      customerNote: 'Morning delivery please',
      items: [
        {
          product_retailer_id: 'p1',
          quantity: 2,
          item_price: 134,
          currency: 'INR',
        },
        {
          product_retailer_id: 'missing',
          quantity: 1,
          item_price: 500,
          currency: 'INR',
        },
      ],
      detailsByRetailerId: {
        p1: {
          retailer_id: 'p1',
          name: 'Fresh Indian Green Grapes',
          description: '500 g Box',
          image_url: 'https://img.test/grapes.png',
          product_url: 'https://www.tesoco.in/product/p1',
          category: 'Native Indian Fruits',
          source: 'db',
        },
      },
    })

    expect(payload.total_amount).toBe(768)
    expect(payload.customer_note).toBe('Morning delivery please')
    expect(payload.items[0].name).toBe('Fresh Indian Green Grapes')
    expect(payload.items[0].source).toBe('db')
    expect(payload.items[0].line_total).toBe(268)
    expect(payload.items[1].name).toBeNull()
    expect(payload.items[1].source).toBe('none')

    const text = buildOrderSummaryText(payload)
    expect(text).toContain('Fresh Indian Green Grapes × 2')
    expect(text).toContain('missing × 1')
    expect(text).toContain('Total: INR 768')
    expect(text).toContain('Note: Morning delivery please')
  })
})
