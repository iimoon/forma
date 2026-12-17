import { BUILT_IN_DESIGN } from './design'
import { invoiceDraftSchema, type InvoiceDraft } from './model'
import { normalizeInvoiceNumber } from './numbering'

export type DraftIdentity = Readonly<{ id: string; invoiceNumber: string; timestamp: string }>

// Clock, UUID generation and transactional number allocation belong to callers.
export function createInvoiceDraft(identity: DraftIdentity, issueDate: string): InvoiceDraft {
  return invoiceDraftSchema.parse({
    schemaVersion: 1, id: identity.id, revision: 0, status: 'draft',
    createdAt: identity.timestamp, updatedAt: identity.timestamp, invoiceNumber: identity.invoiceNumber,
    seller: { name: '', address: '', email: '' }, client: { name: '', address: '', email: '' },
    issueDate, dueDate: '', currency: 'USD', items: [], notes: '', paymentInstructions: '', design: BUILT_IN_DESIGN,
  })
}

export function duplicateInvoiceDraft(sourceInput: InvoiceDraft, identity: DraftIdentity, itemIds: readonly string[]): InvoiceDraft {
  const source = invoiceDraftSchema.parse(sourceInput)
  if (source.revision < 1) throw new RangeError('Duplicate a committed source revision.')
  if (identity.id === source.id || itemIds.length !== source.items.length || itemIds.some(id => source.items.some(item => item.id === id))) {
    throw new RangeError('Duplication requires a new invoice ID and a new ID for every item.')
  }
  if (!identity.invoiceNumber.trim() || normalizeInvoiceNumber(identity.invoiceNumber) === normalizeInvoiceNumber(source.invoiceNumber)) {
    throw new RangeError('Duplication requires a new invoice number.')
  }
  return invoiceDraftSchema.parse({
    ...source, id: identity.id, revision: 0, invoiceNumber: identity.invoiceNumber,
    createdAt: identity.timestamp, updatedAt: identity.timestamp,
    ...(source.schemaVersion === 2 ? { design: { ...source.design, id: `invoice-${identity.id}` } } : {}),
    items: source.items.map((item, index) => ({ ...item, id: itemIds[index] })),
  })
}
