import { createInvoiceDraft } from '../../src/domain/invoice/draft'
import { invoiceDraftSchema, type InvoiceDraft } from '../../src/domain/invoice/model'
import { validateInvoice } from '../../src/domain/invoice/validation'

export function realDraft(count = 1, overrides: Partial<InvoiceDraft> = {}): InvoiceDraft {
  return invoiceDraftSchema.parse({
    ...createInvoiceDraft({ id: '00000000-0000-4000-8000-000000000001', invoiceNumber: 'REAL-2026-001', timestamp: '2026-11-18T09:00:00.000Z' }, '2026-11-18'),
    revision: 7, seller: { name: 'Harbor Design Studio', address: '25 Market Lane\nPortland 97035', email: 'hello@harbor.example' },
    client: { name: 'Willow Publishing', address: '81 River Road\nSalem 97301', email: 'billing@willow.example' },
    dueDate: '2026-12-02', notes: 'Editorial project delivery. Thank you.',
    paymentInstructions: 'Payment by bank transfer\nAccount ending 9876\nReference REAL-2026-001',
    items: Array.from({ length: count }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
      description: `Design service ${index + 1}`, quantityInput: '1.25', unitPriceInput: '84.99' })), ...overrides,
  })
}

export function realInvoice(count = 1, overrides: Partial<InvoiceDraft> = {}) {
  const result = validateInvoice(realDraft(count, overrides), { conflictingInvoiceNumbers: [] })
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result.invoice
}
