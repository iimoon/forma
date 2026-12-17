import type { InvoiceDraft } from '../../domain/invoice/model'
import { calculateTotalMinor, parseQuantity, parseUnitPriceMinor } from '../../domain/invoice/money'
import { calculateFinancials } from '../../domain/invoice/financials'

export function workspaceSummary(draft: InvoiceDraft) {
  let totalMinor: string | null = null
  if (draft.items.length) {
    try {
      totalMinor = draft.financial ? calculateFinancials(draft.currency, draft.items, draft.financial).totalMinor : calculateTotalMinor(draft.items.map(item => ({ quantity: parseQuantity(item.quantityInput), rateMinor: parseUnitPriceMinor(item.unitPriceInput) })))
    } catch { /* Invalid/incomplete financial input is not a zero or partial sum. */ }
  }
  return { number: draft.invoiceNumber.trim() || 'Untitled invoice', client: draft.client.name.trim() || 'Client not added', totalMinor }
}
