import { expect, it } from 'vitest'
import { calculateFinancials, formatCurrencyMinor, parseCurrencyAmount, type FinancialSettings } from './financials'
import { calculateTotalMinor, parseUnitPriceMinor } from './money'

const settings: FinancialSettings = { calculationVersion: 'currency-discount-tax-half-up-v1', discount: { kind: 'none' }, tax: { label: 'Tax', rateInput: '0' } }

it('calculates the approved discount then tax example at explicit rounding boundaries', () => {
  const result = calculateFinancials('USD', [{ quantityInput: '1', unitPriceInput: '100.05' }], {
    ...settings, discount: { kind: 'percent', input: '10' }, tax: { label: 'VAT', rateInput: '7.5' },
  })
  expect([result.subtotalMinor, result.discountMinor, result.taxableMinor, result.taxMinor, result.totalMinor]).toEqual(['10005', '1001', '9004', '675', '9679'])
})

it('rounds each line before summing and respects zero and three decimal currencies', () => {
  const items = [{ quantityInput: '0.5', unitPriceInput: '1' }, { quantityInput: '0.5', unitPriceInput: '1' }]
  expect(calculateFinancials('JPY', items, settings).totalMinor).toBe('2')
  expect(calculateFinancials('KWD', [{ quantityInput: '0.5', unitPriceInput: '0.001' }], settings).totalMinor).toBe('1')
  expect(formatCurrencyMinor('1', 'KWD')).toBe('KWD 0.001')
  expect(formatCurrencyMinor('1234567', 'JPY')).toBe('JPY 1,234,567')
  expect(formatCurrencyMinor('9999999999999999999', 'USD')).toBe('USD 99,999,999,999,999,999.99')
})

it('rejects excess precision, unsupported currencies, invalid rates and oversized discounts', () => {
  expect(() => parseCurrencyAmount('1.0', 'JPY')).toThrow()
  expect(() => parseCurrencyAmount('1.0001', 'KWD')).toThrow()
  expect(() => calculateFinancials('USD', [], { ...settings, tax: { label: 'Tax', rateInput: '101' } })).toThrow()
  expect(() => calculateFinancials('USD', [], { ...settings, discount: { kind: 'fixed', input: '0.01' } })).toThrow('exceeds')
  expect(() => calculateFinancials('USD', [], { ...settings, tax: { label: 'x'.repeat(41), rateInput: '0' } })).toThrow()
})

it('agrees with legacy USD arithmetic within existing export bounds', () => {
  const items = Array.from({ length: 200 }, () => ({ quantityInput: '1.25', unitPriceInput: '84.99' }))
  const legacy = calculateTotalMinor(items.map(item => ({ quantity: item.quantityInput, rateMinor: parseUnitPriceMinor(item.unitPriceInput) })))
  expect(calculateFinancials('USD', items, settings).totalMinor).toBe(legacy)
  expect(legacy).toBe('2124800')
})

// Hand-calculated minor units, independent of decimal.js and the renderer.
// 106.24 + 39.98 = 146.22; discount 14.62; net 131.60; tax 9.87.
it.each(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR'] as const)('matches the independent two-line %s release oracle', currency => {
  const result = calculateFinancials(currency, [
    { quantityInput: '1.25', unitPriceInput: '84.99' },
    { quantityInput: '2', unitPriceInput: '19.99' },
  ], { ...settings, discount: { kind: 'percent', input: '10' }, tax: { label: 'VAT', rateInput: '7.5' } })
  expect(result.lines.map(line => line.lineMinor)).toEqual(['10624', '3998'])
  expect([result.subtotalMinor, result.discountMinor, result.taxableMinor, result.taxMinor, result.totalMinor]).toEqual(['14622', '1462', '13160', '987', '14147'])
})

it.each([
  { currency: 'JPY' as const, quantity: '3', price: '101', expected: ['303', '30', '273', '20', '293'] },
  { currency: 'KWD' as const, quantity: '1.25', price: '1.999', expected: ['2499', '250', '2249', '169', '2418'] },
])('matches independent zero/three-decimal $currency adjustment expectations', ({ currency, quantity, price, expected }) => {
  const result = calculateFinancials(currency, [{ quantityInput: quantity, unitPriceInput: price }], {
    ...settings, discount: { kind: 'percent', input: '10' }, tax: { label: 'VAT', rateInput: '7.5' },
  })
  expect([result.subtotalMinor, result.discountMinor, result.taxableMinor, result.taxMinor, result.totalMinor]).toEqual(expected)
})

it('retains independent expectations for fixed, full and four-decimal percentage adjustments', () => {
  const items = [{ quantityInput: '1', unitPriceInput: '1.00' }]
  expect(calculateFinancials('USD', items, { ...settings, discount: { kind: 'fixed', input: '0.01' }, tax: { label: 'VAT', rateInput: '50' } }).totalMinor).toBe('149')
  expect(calculateFinancials('USD', items, { ...settings, discount: { kind: 'percent', input: '100' }, tax: { label: 'VAT', rateInput: '100' } }).totalMinor).toBe('0')
  const fractional = calculateFinancials('USD', items, { ...settings, discount: { kind: 'percent', input: '0.5000' }, tax: { label: 'VAT', rateInput: '0.5000' } })
  expect([fractional.discountMinor, fractional.taxableMinor, fractional.taxMinor, fractional.totalMinor]).toEqual(['1', '99', '0', '99'])
})
