import { describe, expect, it } from 'vitest'
import {
  truncateSectionTitle,
  validateProductListPayload,
  type ProductListPayload,
} from './product-list'

const base: ProductListPayload = {
  kind: 'product_list',
  catalog_id: '1023733033397915',
  header: 'Fresh Fruits & Baskets',
  body: 'Browse our categories and tap to order.',
  footer: 'TESOCO Chennai',
  sections: [
    { title: 'Native Indian Fruits', product_retailer_ids: ['p1', 'p2'] },
    { title: 'Imported Fruits', product_retailer_ids: ['p3'] },
  ],
}

describe('truncateSectionTitle', () => {
  it('truncates titles longer than 24 characters cleanly', () => {
    expect(truncateSectionTitle('Imported Fruits')).toBe('Imported Fruits')
    expect(truncateSectionTitle('Native Indian Fruit Baskets').length).toBeLessThanOrEqual(24)
  })
})

describe('validateProductListPayload', () => {
  it('accepts a valid multi-product message payload', () => {
    expect(validateProductListPayload(base)).toEqual({ ok: true })
  })

  it('rejects duplicate products across sections', () => {
    const res = validateProductListPayload({
      ...base,
      sections: [
        { title: 'Section A', product_retailer_ids: ['p1'] },
        { title: 'Section B', product_retailer_ids: ['p1'] },
      ],
    })
    expect(res.ok).toBe(false)
  })

  it('rejects more than 10 sections', () => {
    const res = validateProductListPayload({
      ...base,
      sections: Array.from({ length: 11 }, (_, i) => ({
        title: `Sec ${i + 1}`,
        product_retailer_ids: [`p${i + 1}`],
      })),
    })
    expect(res.ok).toBe(false)
  })

  it('rejects more than 30 total products', () => {
    const res = validateProductListPayload({
      ...base,
      sections: [
        {
          title: 'Big section',
          product_retailer_ids: Array.from({ length: 31 }, (_, i) => `p${i}`),
        },
      ],
    })
    expect(res.ok).toBe(false)
  })

  it('rejects missing header or section title > 24 chars', () => {
    expect(validateProductListPayload({ ...base, header: '' }).ok).toBe(false)
    expect(
      validateProductListPayload({
        ...base,
        sections: [{ title: 'A'.repeat(25), product_retailer_ids: ['p1'] }],
      }).ok
    ).toBe(false)
  })
})
