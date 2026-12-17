import { invoiceDraftSchema, type InvoiceDraft } from '../../domain/invoice/model'
import { normalizeInvoiceNumber } from '../../domain/invoice/numbering'

// Storage-only derived index key. It never replaces raw draft input or becomes
// part of the domain/export model. Legacy v1 rows remain readable for migration.
export function storedInvoice(draft: InvoiceDraft) {
  return { ...draft, invoiceNumberKey: normalizeInvoiceNumber(draft.invoiceNumber) }
}

export function readStoredInvoice(raw: unknown): InvoiceDraft {
  let content = raw, key: unknown, hasKey = false
  if (typeof raw === 'object' && raw !== null && 'invoiceNumberKey' in raw) {
    const { invoiceNumberKey, ...draft } = raw
    content = draft; key = invoiceNumberKey; hasKey = true
  }
  const draft = invoiceDraftSchema.parse(content)
  if (draft.revision < 1 || (hasKey && key !== normalizeInvoiceNumber(draft.invoiceNumber))) throw new RangeError('Stored invoice revision or number index is invalid.')
  return draft
}
