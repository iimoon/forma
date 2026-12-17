import { createInvoiceDraft } from '../../domain/invoice/draft'
import { validateInvoice } from '../../domain/invoice/validation'

// Synthetic, deterministic preview only. No database/customer reads.
export function sampleInvoice(count = 1) {
  const draft = createInvoiceDraft({ id: '00000000-0000-4000-8000-000000000001', invoiceNumber: 'SAMPLE-001', timestamp: '2026-12-03T00:00:00.000Z' }, '2026-12-03')
  const result = validateInvoice({ ...draft, revision: 1, dueDate: '2026-12-17',
    seller: { name: 'North Studio', address: '25 Garden Street\nPortland', email: 'hello@example.com' },
    client: { name: 'Willow Publishing', address: '81 River Road\nSalem', email: '' },
    notes: 'Thank you for the opportunity to work together.', paymentInstructions: 'Bank transfer · Reference SAMPLE-001',
    items: Array.from({ length: count }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`, description: `Editorial design service ${index + 1}`, quantityInput: '1.25', unitPriceInput: '84.99' })),
  }, { conflictingInvoiceNumbers: [] })
  if (!result.ok) throw new Error('Invalid bundled sample content.')
  return result.invoice
}
