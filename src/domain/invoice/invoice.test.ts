import { describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import { BUILT_IN_DESIGN, designSnapshotSchema } from './design'
import { createInvoiceDraft, duplicateInvoiceDraft } from './draft'
import { invoiceDraftSchema, type InvoiceDraft } from './model'
import { calculateLineMinor, calculateTotalMinor, parseQuantity, parseUnitPriceMinor } from './money'
import { nextInvoiceNumber, normalizeInvoiceNumber } from './numbering'
import { isCalendarDate, validateInvoice } from './validation'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const identity = { id: uuid(1), invoiceNumber: 'FM-2026-0001', timestamp: '2026-11-18T09:00:00.000Z' }
const validDraft = (): InvoiceDraft => ({
  ...createInvoiceDraft(identity, '2026-11-18'), revision: 1,
  seller: { name: 'Studio North', address: '48 Garden Street', email: 'studio@example.com' },
  client: { name: 'Good Company', address: '', email: '' }, dueDate: '2026-12-01',
  items: [{ id: uuid(2), description: 'Design work', quantityInput: '1.005', unitPriceInput: '1.00' }],
})
const validate = (input: unknown) => validateInvoice(input, { conflictingInvoiceNumbers: [] })

describe('draft storage contracts', () => {
  it('retains empty and intermediate input without treating it as export-ready', () => {
    const draft = createInvoiceDraft(identity, '2026-11-')
    draft.items = [{ id: uuid(2), description: '', quantityInput: '1.', unitPriceInput: '-' }]
    expect(invoiceDraftSchema.parse(JSON.parse(JSON.stringify(draft)))).toEqual(draft)
    expect(validate(draft).ok).toBe(false)
  })
  it.each([
    { schemaVersion: 2 }, { status: 'issued' }, { currency: 'EUR' }, { revision: -1 },
    { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 }, { id: 'unstable-id' },
    { createdAt: 'yesterday' }, { updatedAt: '2025-01-01T00:00:00.000Z' },
    { unexpected: 'reject unknown fields' }, { notes: 'x'.repeat(20001) },
  ])('rejects unsafe or unsupported structure: %j', change => {
    expect(invoiceDraftSchema.safeParse({ ...validDraft(), ...change }).success).toBe(false)
  })
  it('rejects duplicate IDs and more than 200 items', () => {
    const draft = validDraft()
    expect(invoiceDraftSchema.safeParse({ ...draft, items: [draft.items[0], draft.items[0]] }).success).toBe(false)
    expect(invoiceDraftSchema.safeParse({ ...draft, items: Array.from({ length: 201 }, (_, index) => ({ ...draft.items[0], id: uuid(index + 10) })) }).success).toBe(false)
  })
  it('rejects unsupported design versions and freezes built-in settings', () => {
    expect(designSnapshotSchema.safeParse({ ...BUILT_IN_DESIGN, version: 2 }).success).toBe(false)
    expect(Object.isFrozen(BUILT_IN_DESIGN)).toBe(true)
    expect(Object.isFrozen(BUILT_IN_DESIGN.sectionOrder)).toBe(true)
  })
})

describe('USD arithmetic', () => {
  it('rounds each line HALF_UP before summing', () => {
    expect(calculateLineMinor('1.005', '100')).toBe('101')
    expect(calculateTotalMinor([{ quantity: '1.005', rateMinor: '100' }, { quantity: '1.005', rateMinor: '100' }])).toBe('202')
    expect(calculateLineMinor('0.0001', '5000')).toBe('1')
    expect(calculateLineMinor('0.0001', '4999')).toBe('0')
  })
  it('accepts zero rates and normalizes exact decimal input without floats', () => {
    expect(parseUnitPriceMinor(' 000001.01 ')).toBe('101')
    expect(parseQuantity('000001.5000')).toBe('1.5')
    expect(calculateLineMinor('999999.9999', '0')).toBe('0')
    expect(calculateTotalMinor([])).toBe('0')
  })
  it.each(['NaN', 'Infinity', '-1', '+1', '1e3', '1,000', '', '1.', '.5', '1.00001', '1000000'])('rejects unsupported quantity %s', input => {
    expect(() => parseQuantity(input)).toThrow(RangeError)
  })
  it.each(['0', '0.0000'])('rejects zero quantity %s', input => {
    expect(() => parseQuantity(input)).toThrow(RangeError)
  })
  it.each(['-1', '1e2', '$1', '1,000', '1.005', '10000000000', '', 'Infinity'])('rejects unsupported USD price %s', input => {
    expect(() => parseUnitPriceMinor(input)).toThrow(RangeError)
  })
  it.each(['-1', '1.5', '1000000000000', 'NaN'])('rejects unsafe minor-unit rate %s', rate => {
    expect(() => calculateLineMinor('1', rate)).toThrow(RangeError)
  })
  it('is exact at maximum supported ranges without altering global Decimal settings', () => {
    const precision = Decimal.precision
    const item = { quantity: '999999.9999', rateMinor: '999999999999' }
    // Independent integer arithmetic at quantity scale 10,000, including HALF_UP.
    const expectedLine = ((9999999999n * 999999999999n + 5000n) / 10000n).toString()
    expect(calculateLineMinor(item.quantity, item.rateMinor)).toBe(expectedLine)
    expect(calculateTotalMinor(Array.from({ length: 200 }, () => item))).toBe((BigInt(expectedLine) * 200n).toString())
    expect(() => calculateTotalMinor(Array.from({ length: 201 }, () => item))).toThrow(RangeError)
    expect(Decimal.precision).toBe(precision)
  })
  it('avoids the default-precision double-rounding case reserved for the Phase 2C gate', () => {
    expect(calculateLineMinor('999999.1234', '999999990158')).toBe('999999113558008627')
  })
})

describe('export revision validation', () => {
  it('produces a detached, deeply frozen domain revision with exact amounts', () => {
    const draft = validDraft(), result = validate(draft)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Expected valid invoice')
    expect(result.invoice.totalMinor).toBe('101')
    expect(result.invoice.revision).toBe(1)
    if (result.invoice.schemaVersion !== 1) throw new Error('Legacy validation must preserve the legacy schema.')
    for (const object of [result.invoice, result.invoice.seller, result.invoice.client, result.invoice.items, result.invoice.items[0], result.invoice.design, result.invoice.design.sectionOrder]) expect(Object.isFrozen(object)).toBe(true)
    draft.items[0]!.unitPriceInput = '500'
    draft.seller.name = 'Changed'
    expect(result.invoice.totalMinor).toBe('101')
    expect(result.invoice.seller.name).toBe('Studio North')
  })
  it('requires a committed revision, names, dates, an invoice number and items', () => {
    const draft = createInvoiceDraft({ ...identity, invoiceNumber: ' ' }, '')
    const result = validate(draft)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected errors')
    expect(result.issues.map(issue => issue.path.join('.'))).toEqual(expect.arrayContaining(['revision', 'invoiceNumber', 'seller.name', 'client.name', 'issueDate', 'dueDate', 'items']))
  })
  it('reports errors against field/item paths without changing the draft', () => {
    const draft = validDraft(); draft.items[0]!.quantityInput = '0'; draft.items[0]!.description = ' '; draft.client.email = 'invalid'
    const before = JSON.stringify(draft), result = validate(draft)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected errors')
    expect(result.issues.map(issue => issue.path.join('.'))).toEqual(expect.arrayContaining(['items.0.quantityInput', 'items.0.description', 'client.email']))
    expect(JSON.stringify(draft)).toBe(before)
  })
  it('allows duplicate-number drafts but blocks export with explicit conflict context', () => {
    const draft = validDraft()
    expect(invoiceDraftSchema.safeParse(draft).success).toBe(true)
    expect(validateInvoice(draft, { conflictingInvoiceNumbers: [' fm-2026-0001 '] }).ok).toBe(false)
  })
  it.each(['2026-02-29', '2024-02-30', '1900-02-29', '0000-01-01', '2026-13-01', '2026-01-00', '2026-1-01', '2026-11-18T00:00:00Z'])('rejects impossible/non-date-only dates: %s', date => {
    expect(isCalendarDate(date)).toBe(false)
  })
  it.each(['2000-02-29', '2024-02-29', '0001-01-01', '9999-12-31'])('accepts valid calendar date %s', date => {
    expect(isCalendarDate(date)).toBe(true)
  })
  it('allows same-day payment and rejects due dates preceding issue', () => {
    expect(validate({ ...validDraft(), dueDate: '2026-11-18' }).ok).toBe(true)
    expect(validate({ ...validDraft(), dueDate: '2026-11-17' }).ok).toBe(false)
  })
})

describe('numbering and independent duplication', () => {
  it('formats deterministic sequences, including year rollover and more than four digits', () => {
    expect(nextInvoiceNumber(2026, 0)).toEqual({ invoiceNumber: 'FM-2026-0001', sequence: 1 })
    expect(nextInvoiceNumber(2027, 0).invoiceNumber).toBe('FM-2027-0001')
    expect(nextInvoiceNumber(2026, 9999).invoiceNumber).toBe('FM-2026-10000')
    expect(normalizeInvoiceNumber(' fm-2026-0001 ')).toBe('FM-2026-0001')
  })
  it.each([[0, 0], [10000, 0], [2026, -1], [2026, 0.5], [2026, Number.MAX_SAFE_INTEGER], [NaN, 0], [2026, Infinity]])('rejects invalid/exhausted counter (%s, %s)', (year, sequence) => {
    expect(() => nextInvoiceNumber(year!, sequence!)).toThrow(RangeError)
  })
  it('duplicates content with new IDs/number and no shared mutable fields', () => {
    const source = validDraft(), before = JSON.stringify(source)
    const copy = duplicateInvoiceDraft(source, { ...identity, id: uuid(3), invoiceNumber: 'FM-2026-0002' }, [uuid(4)])
    expect(copy.revision).toBe(0)
    expect(copy.id).not.toBe(source.id)
    expect(copy.items[0]!.id).not.toBe(source.items[0]!.id)
    expect(copy.issueDate).toBe(source.issueDate)
    copy.seller.name = 'Independent'; copy.items[0]!.description = 'Changed'
    expect(JSON.stringify(source)).toBe(before)
    expect(copy.design).toEqual(source.design)
  })
  it('rejects reused identity, number or item IDs and uncommitted sources', () => {
    const source = validDraft()
    expect(() => duplicateInvoiceDraft(source, identity, [uuid(4)])).toThrow()
    expect(() => duplicateInvoiceDraft(source, { ...identity, id: uuid(3) }, [uuid(4)])).toThrow()
    expect(() => duplicateInvoiceDraft(source, { ...identity, id: uuid(3), invoiceNumber: 'FM-2026-0002' }, [uuid(2)])).toThrow()
    expect(() => duplicateInvoiceDraft({ ...source, revision: 0 }, { ...identity, id: uuid(3), invoiceNumber: 'FM-2026-0002' }, [uuid(4)])).toThrow()
  })
})
