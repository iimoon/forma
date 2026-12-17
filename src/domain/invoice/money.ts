import Decimal from 'decimal.js'

// Maximum supported operands have 22 significant digits before line rounding;
// 200 rounded lines need at most 21 integer digits. Local precision avoids both
// lost cents and changing Decimal's global configuration used by the spike.
const MoneyDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })
const quantityPattern = /^\d{1,6}(?:\.\d{1,4})?$/
const pricePattern = /^\d{1,10}(?:\.\d{1,2})?$/
const minorPattern = /^\d{1,12}$/

export function parseQuantity(input: string): string {
  const value = input.trim()
  if (!quantityPattern.test(value) || new MoneyDecimal(value).lte(0)) throw new RangeError('Use a positive quantity with up to 6 whole and 4 decimal digits.')
  return new MoneyDecimal(value).toFixed()
}

export function parseUnitPriceMinor(input: string): string {
  const value = input.trim()
  if (!pricePattern.test(value)) throw new RangeError('Use a nonnegative USD price with up to 10 whole and 2 decimal digits.')
  return new MoneyDecimal(value).mul(100).toFixed(0)
}

export function calculateLineMinor(quantity: string, rateMinor: string): string {
  const canonicalQuantity = parseQuantity(quantity)
  if (!minorPattern.test(rateMinor)) throw new RangeError('Rate must be a nonnegative integer-cent string of up to 12 digits.')
  return new MoneyDecimal(canonicalQuantity).mul(rateMinor).toDecimalPlaces(0, MoneyDecimal.ROUND_HALF_UP).toFixed(0)
}

export function calculateTotalMinor(items: readonly { quantity: string; rateMinor: string }[]): string {
  if (items.length > 200) throw new RangeError('An invoice supports at most 200 items.')
  return items.reduce((total, item) => total.plus(calculateLineMinor(item.quantity, item.rateMinor)), new MoneyDecimal(0)).toFixed(0)
}
