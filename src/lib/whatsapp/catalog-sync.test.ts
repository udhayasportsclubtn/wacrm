import { describe, expect, it } from 'vitest'
import {
  parseCsv,
  parseMetaPrice,
  parseProductFeedCsv,
} from './catalog-sync'

describe('parseCsv', () => {
  it('handles quoted multiline fields, escaped quotes, and BOM', () => {
    const csv =
      '\uFEFF"id","title","description"\r\n' +
      '"abc","Green ""Sweet"" Grapes","Line 1\n• Bullet 2\r\n• Bullet 3"\r\n'
    const rows = parseCsv(csv)
    expect(rows).toEqual([
      ['id', 'title', 'description'],
      ['abc', 'Green "Sweet" Grapes', 'Line 1\n• Bullet 2\r\n• Bullet 3'],
    ])
  })
})

describe('parseMetaPrice', () => {
  it('parses standard Meta price strings with commas and currency', () => {
    expect(parseMetaPrice('134.00 INR')).toEqual({ amount: 134, currency: 'INR' })
    expect(parseMetaPrice('1,250.50 inr')).toEqual({ amount: 1250.5, currency: 'INR' })
    expect(parseMetaPrice('299')).toEqual({ amount: 299, currency: 'INR' })
    expect(parseMetaPrice('')).toEqual({ amount: null, currency: 'INR' })
    expect(parseMetaPrice('free')).toEqual({ amount: null, currency: 'INR' })
  })
})

describe('parseProductFeedCsv', () => {
  it('maps Meta CSV columns and deduplicates by retailer id', () => {
    const csv = [
      '"id","title","description","availability","price","sale_price","link","image_link","brand","google_product_category","fb_product_category","item_group_id"',
      '"p1","Guava – 500 g","Fresh\nCrisp","in stock","78.00 INR","","https://www.tesoco.in/product/p1","https://img.test/p1.png","TESOCO","Google Cat","Native Indian Fruits","g1"',
      '"p1","Guava – 500 g Updated","Updated","in stock","85.00 INR","79.00 INR","https://www.tesoco.in/product/p1","https://img.test/p1.png","TESOCO","","Native Indian Fruits","g1"',
      '"","Missing ID","","in stock","10.00 INR","","","","","","",""',
    ].join('\n')

    const parsed = parseProductFeedCsv(csv)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toEqual({
      retailer_id: 'p1',
      title: 'Guava – 500 g Updated',
      description: 'Updated',
      price: 85,
      sale_price: 79,
      currency: 'INR',
      availability: 'in stock',
      image_url: 'https://img.test/p1.png',
      product_url: 'https://www.tesoco.in/product/p1',
      category: 'Native Indian Fruits',
      brand: 'TESOCO',
      item_group_id: 'g1',
    })
  })

  it('throws if required id or title headers are missing', () => {
    expect(() => parseProductFeedCsv('"sku","name"\n"1","Mango"')).toThrow()
  })
})
