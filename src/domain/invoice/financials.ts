import Decimal from 'decimal.js'
import { z } from 'zod'
import { parseQuantity } from './money'

// A reviewed, offline currency list. Its exponent is part of the calculation
// contract and is never inferred from the host's Intl implementation.
export const CURRENCIES = { USD: 2, EUR: 2, GBP: 2, CAD: 2, AUD: 2, INR: 2, JPY: 0, KWD: 3 } as const
export const currencySchema = z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'KWD'])
export type Currency = z.infer<typeof currencySchema>
export const financialSettingsSchema = z.strictObject({
  calculationVersion: z.literal('currency-discount-tax-half-up-v1'),
  discount: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('none') }),
    z.strictObject({ kind: z.literal('fixed'), input: z.string().max(32) }),
    z.strictObject({ kind: z.literal('percent'), input: z.string().max(32) }),
  ]),
  tax: z.strictObject({ label: z.string().max(40), rateInput: z.string().max(32) }),
})
export type FinancialSettings = z.infer<typeof financialSettingsSchema>
export const defaultFinancialSettings: FinancialSettings = { calculationVersion: 'currency-discount-tax-half-up-v1', discount: { kind: 'none' }, tax: { label: 'Tax', rateInput: '0' } }
const Exact = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })
const minor = /^\d{1,19}$/
export const financialResultSchema = z.strictObject({
  calculationVersion: z.literal('currency-discount-tax-half-up-v1'), currency: currencySchema,
  precision: z.number().int().min(0).max(3),
  lines: z.array(z.strictObject({ quantity: z.string(), rateMinor: z.string().regex(minor), lineMinor: z.string().regex(minor) })).max(200),
  subtotalMinor: z.string().regex(minor), discountMinor: z.string().regex(minor), taxableMinor: z.string().regex(minor),
  taxMinor: z.string().regex(minor), taxLabel: z.string().min(1).max(40), taxRate: z.string(), totalMinor: z.string().regex(minor),
}).superRefine((result, context) => {
  try {
    const subtotal = result.lines.reduce((sum, line) => {
      const amount = new Exact(parseQuantity(line.quantity)).mul(line.rateMinor).toDecimalPlaces(0)
      if (!amount.eq(line.lineMinor)) throw new Error('Line mismatch')
      return sum.plus(amount)
    }, new Exact(0))
    const net = subtotal.minus(result.discountMinor)
    const tax = net.mul(percent(result.taxRate)).div(100).toDecimalPlaces(0)
    if (result.precision !== CURRENCIES[result.currency] || net.lt(0) || !subtotal.eq(result.subtotalMinor) ||
      !net.eq(result.taxableMinor) || !tax.eq(result.taxMinor) || !net.plus(tax).eq(result.totalMinor)) throw new Error('Breakdown mismatch')
  } catch { context.addIssue({ code: 'custom', message: 'Financial breakdown integrity check failed.' }) }
})

export function parseCurrencyAmount(input: string, currency: Currency): string {
  const digits = CURRENCIES[currencySchema.parse(currency)]
  const pattern = digits ? new RegExp(`^\\d{1,10}(?:\\.\\d{1,${digits}})?$`) : /^\d{1,10}$/
  if (!pattern.test(input.trim())) throw new RangeError(`Use a nonnegative ${currency} amount with up to ${digits} decimal places and 10 whole digits.`)
  return new Exact(input.trim()).mul(new Exact(10).pow(digits)).toFixed(0)
}

function percent(input: string) {
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(input.trim())) throw new RangeError('Use a percentage from 0 to 100 with up to four decimal places.')
  const value = new Exact(input.trim())
  if (value.gt(100)) throw new RangeError('Percentage must be between 0 and 100.')
  return value
}

function checked(value: Decimal) {
  const result = value.toFixed(0)
  if (!minor.test(result)) throw new RangeError('The financial result exceeds the supported amount limit.')
  return result
}

export function calculateFinancials(currency: Currency, items: readonly { quantityInput: string; unitPriceInput: string }[], input: FinancialSettings) {
  currencySchema.parse(currency)
  const settings = financialSettingsSchema.parse(input)
  if (!settings.tax.label.trim()) throw new RangeError('Enter a tax label.')
  if (items.length > 200) throw new RangeError('An invoice supports at most 200 items.')
  const lines = items.map(item => {
    const quantity = parseQuantity(item.quantityInput)
    const rateMinor = parseCurrencyAmount(item.unitPriceInput, currency)
    const product = new Exact(quantity).mul(rateMinor)
    if (product.gte('10000000000000000')) throw new RangeError('The exact line product must be below 10000000000000000 minor units.')
    return Object.freeze({ quantity, rateMinor, lineMinor: checked(product.toDecimalPlaces(0)) })
  })
  const subtotal = lines.reduce((sum, line) => sum.plus(line.lineMinor), new Exact(0))
  const discount = settings.discount.kind === 'none' ? new Exact(0) : settings.discount.kind === 'fixed'
    ? new Exact(parseCurrencyAmount(settings.discount.input, currency))
    : subtotal.mul(percent(settings.discount.input)).div(100).toDecimalPlaces(0)
  if (discount.gt(subtotal)) throw new RangeError('The discount exceeds the subtotal.')
  const taxable = subtotal.minus(discount)
  const rate = percent(settings.tax.rateInput)
  const tax = taxable.mul(rate).div(100).toDecimalPlaces(0)
  return Object.freeze({ calculationVersion: settings.calculationVersion, currency, precision: CURRENCIES[currency],
    lines: Object.freeze(lines), subtotalMinor: checked(subtotal), discountMinor: checked(discount),
    taxableMinor: checked(taxable), taxMinor: checked(tax), taxLabel: settings.tax.label,
    taxRate: rate.toFixed(), totalMinor: checked(taxable.plus(tax)) })
}

// Stable ASCII document formatting supports the bundled Latin faces. BigInt
// grouping avoids conversion through Number even for large historical amounts.
export function formatCurrencyMinor(value: string, currency: Currency) {
  if (!minor.test(value)) throw new RangeError('Expected a nonnegative integer minor-unit amount.')
  const digits = CURRENCIES[currencySchema.parse(currency)]
  const padded = value.padStart(digits + 1, '0')
  const whole = digits ? padded.slice(0, -digits) : padded
  const grouped = BigInt(whole).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${currency} ${grouped}${digits ? `.${padded.slice(-digits)}` : ''}`
}
