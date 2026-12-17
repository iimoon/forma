export function normalizeInvoiceNumber(input: string): string {
  return input.trim().toUpperCase()
}

// Pure proposal only: Phase 2B must allocate/check this inside one transaction.
// Padding is a minimum; sequence 10000 is valid. Numbers are never recycled.
export function nextInvoiceNumber(year: number, lastSequence: number): Readonly<{ invoiceNumber: string; sequence: number }> {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new RangeError('Year must be between 1 and 9999.')
  if (!Number.isSafeInteger(lastSequence) || lastSequence < 0 || lastSequence === Number.MAX_SAFE_INTEGER) throw new RangeError('Invalid or exhausted invoice sequence.')
  const sequence = lastSequence + 1
  return Object.freeze({ invoiceNumber: `FM-${String(year).padStart(4, '0')}-${String(sequence).padStart(4, '0')}`, sequence })
}
