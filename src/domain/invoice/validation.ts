import { z } from 'zod'
import { invoiceDraftSchema, type InvoiceDraft, type InvoiceParty, type ValidatedInvoice, type ValidatedInvoiceItem } from './model'
import { calculateLineMinor, calculateTotalMinor, parseQuantity, parseUnitPriceMinor } from './money'
import { normalizeInvoiceNumber } from './numbering'
import { calculateFinancials } from './financials'

export type InvoiceValidationIssue = Readonly<{ path: readonly (string | number)[]; message: string }>
export type InvoiceValidationResult =
  | Readonly<{ ok: true; invoice: ValidatedInvoice }>
  | Readonly<{ ok: false; issues: readonly InvoiceValidationIssue[] }>

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= days[month - 1]!
}

const partySnapshot = (party: InvoiceParty): Readonly<InvoiceParty> => Object.freeze({
  name: party.name.trim(), address: party.address.trim(), email: party.email.trim(),
})

// Domain/content validation only. Phase 2B must supply fresh number-conflict
// context; Phase 2C must still validate glyphs, resolved layout and export review.
export function validateInvoice(draftInput: unknown, context: { conflictingInvoiceNumbers: readonly string[] }): InvoiceValidationResult {
  const parsed = invoiceDraftSchema.safeParse(draftInput)
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map(issue => ({
    path: issue.path.map(part => typeof part === 'number' ? part : String(part)), message: issue.message,
  })) }
  const draft: InvoiceDraft = parsed.data
  const issues: InvoiceValidationIssue[] = []
  const add = (path: (string | number)[], message: string) => { issues.push({ path, message }) }
  if (draft.revision < 1) add(['revision'], 'Save this draft before preparing an export revision.')
  const invoiceNumber = draft.invoiceNumber.trim()
  if (!invoiceNumber) add(['invoiceNumber'], 'Enter an invoice number.')
  else if (context.conflictingInvoiceNumbers.some(number => normalizeInvoiceNumber(number) === normalizeInvoiceNumber(invoiceNumber))) add(['invoiceNumber'], 'This invoice number is used by another invoice.')
  for (const key of ['seller', 'client'] as const) {
    if (!draft[key].name.trim()) add([key, 'name'], 'Enter a name.')
    if (draft[key].email.trim() && !z.string().email().safeParse(draft[key].email.trim()).success) add([key, 'email'], 'Enter a valid email address or leave it empty.')
  }
  for (const key of ['issueDate', 'dueDate'] as const) {
    if (!isCalendarDate(draft[key])) add([key], 'Enter a valid date in YYYY-MM-DD format.')
  }
  if (isCalendarDate(draft.issueDate) && isCalendarDate(draft.dueDate) && draft.dueDate < draft.issueDate) add(['dueDate'], 'Due date cannot precede issue date.')
  if (!draft.items.length) add(['items'], 'Add at least one line item.')
  const items: ValidatedInvoiceItem[] = []
  let financial: ReturnType<typeof calculateFinancials> | undefined
  if (draft.financial) {
    try { financial = calculateFinancials(draft.currency, draft.items, draft.financial) }
    catch (error) { add(['financial'], error instanceof Error ? error.message : 'Invalid financial settings.') }
  } else if (draft.currency !== 'USD') add(['currency'], 'Select versioned financial settings for this currency.')
  for (const [index, item] of draft.items.entries()) {
    if (!item.description.trim()) add(['items', index, 'description'], 'Enter a description.')
    let quantity: string | undefined, rateMinor: string | undefined
    try { quantity = parseQuantity(item.quantityInput) } catch { add(['items', index, 'quantityInput'], 'Enter a positive quantity with up to 4 decimal places and 6 whole digits.') }
    try { rateMinor = draft.financial ? financial?.lines[index]?.rateMinor : parseUnitPriceMinor(item.unitPriceInput) } catch { add(['items', index, 'unitPriceInput'], 'Enter a nonnegative USD price with up to 2 decimal places and 10 whole digits.') }
    if (quantity !== undefined && rateMinor !== undefined) items.push(Object.freeze({
      id: item.id, description: item.description.trim(), quantity, rateMinor, lineMinor: financial?.lines[index]?.lineMinor ?? calculateLineMinor(quantity, rateMinor),
    }))
  }
  if (issues.length) return { ok: false, issues }
  const designVersion = draft.schemaVersion === 1 ? { schemaVersion: 1 as const, design: draft.design } : { schemaVersion: 2 as const, design: draft.design }
  const freeze = (value: unknown): void => { if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value) } }
  freeze(designVersion.design)
  const invoice: ValidatedInvoice = Object.freeze({
    ...designVersion, id: draft.id, revision: draft.revision, status: 'draft',
    createdAt: draft.createdAt, updatedAt: draft.updatedAt, invoiceNumber,
    seller: partySnapshot(draft.seller), client: partySnapshot(draft.client),
    issueDate: draft.issueDate, dueDate: draft.dueDate, currency: draft.currency,
    ...(financial ? { financial } : {}),
    items: Object.freeze(items), totalMinor: financial?.totalMinor ?? calculateTotalMinor(items),
    notes: draft.notes, paymentInstructions: draft.paymentInstructions,
    calculationVersion: financial?.calculationVersion ?? 'usd-line-half-up-v1',
  })
  return { ok: true, invoice }
}
