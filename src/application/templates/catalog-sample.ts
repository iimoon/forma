import { createInvoiceDraft } from '../../domain/invoice/draft'
import { validateInvoice } from '../../domain/invoice/validation'

// Consistent synthetic content for the visible catalog only. No customer reads
// and no changes to saved records or the existing Studio sample fixtures.
export function catalogSampleInvoice() {
  const draft = createInvoiceDraft({ id: '00000000-0000-4000-8000-000000000024', invoiceNumber: 'NL-2026-024', timestamp: '2026-12-16T10:00:00.000Z' }, '2026-12-16')
  const result = validateInvoice({ ...draft, revision: 1, ...{
  "seller": {
    "name": "Northline Studio",
    "address": "28 Willow Street\nPortland, OR 97205",
    "email": "hello@northline.example"
  },
  "client": {
    "name": "Juniper Goods",
    "address": "84 Market Avenue\nSeattle, WA 98101",
    "email": "accounts@juniper.example"
  },
  "dueDate": "2026-12-30",
  "currency": "USD",
  "notes": "Project: Juniper seasonal collection.\nThank you for the collaboration.",
  "paymentInstructions": "Payment by bank transfer.\nUse the invoice number as reference.",
  "financial": {
    "calculationVersion": "currency-discount-tax-half-up-v1",
    "discount": {
      "kind": "percent",
      "input": "5"
    },
    "tax": {
      "label": "Sales tax",
      "rateInput": "10"
    }
  },
  "items": [
    {
      "id": "00000000-0000-4000-8000-000000000100",
      "description": "Brand strategy workshop",
      "quantityInput": "2",
      "unitPriceInput": "650.00"
    },
    {
      "id": "00000000-0000-4000-8000-000000000101",
      "description": "Visual identity system\nLogo suite and brand guidelines",
      "quantityInput": "1",
      "unitPriceInput": "2400.00"
    },
    {
      "id": "00000000-0000-4000-8000-000000000102",
      "description": "Packaging artwork",
      "quantityInput": "3",
      "unitPriceInput": "420.00"
    },
    {
      "id": "00000000-0000-4000-8000-000000000103",
      "description": "Website art direction\nHomepage and product page concepts",
      "quantityInput": "2",
      "unitPriceInput": "680.00"
    },
    {
      "id": "00000000-0000-4000-8000-000000000104",
      "description": "Production-ready assets",
      "quantityInput": "1",
      "unitPriceInput": "480.00"
    },
    {
      "id": "00000000-0000-4000-8000-000000000105",
      "description": "Project handover",
      "quantityInput": "1",
      "unitPriceInput": "250.00"
    }
  ]
} }, { conflictingInvoiceNumbers: [] })
  if (!result.ok) throw new Error('Invalid bundled catalog sample.')
  return result.invoice
}
