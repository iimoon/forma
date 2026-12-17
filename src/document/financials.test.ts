import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { realDraft } from '../../tests/fixtures/real-invoices'
import { validateInvoice } from '../domain/invoice/validation'
import { resolveInvoice } from '../application/invoices/render-input'
import { createTextMeasurer } from './text'
import { exportPdf } from './pdf'
import { financialResultSchema } from '../domain/invoice/financials'
import { invoiceRenderInput } from '../application/invoices/render-input'
import { documentInputSchema } from './input'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { formatCurrencyMinor } from '../domain/invoice/financials'

it.each(['USD', 'JPY', 'KWD'] as const)('renders %s totals from the approved financial calculation', async currency => {
  const draft = realDraft(50)
  const result = validateInvoice({ ...draft, currency,
    items: draft.items.map(item => ({ ...item, unitPriceInput: currency === 'JPY' ? '85' : '84.99' })),
    financial: { calculationVersion: 'currency-discount-tax-half-up-v1', discount: { kind: 'percent', input: '10' }, tax: { label: 'GST', rateInput: '7.5' } },
  }, { conflictingInvoiceNumbers: [] })
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  const font = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  const document = resolveInvoice(result.invoice, createTextMeasurer(font))
  expect(document.diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
  const text = document.pages.flatMap(page => page.primitives.flatMap(primitive => primitive.kind === 'text' ? [primitive.text] : [])).join(' ')
  expect(text).toContain('GST (7.5%)')
  expect(text).toContain(`TOTAL DUE · ${currency}`)
  const pdf = await exportPdf(document, font, { revision: draft.revision, acknowledgedRevision: draft.revision, documentKey: document.exportKey, acknowledgedDocumentKey: document.exportKey })
  expect(pdf.length).toBeGreaterThan(1000)
  const task = getDocument({ data: pdf, useSystemFonts: false })
  try {
    const parsed = await task.promise
    let selectable = ''
    for (let number = 1; number <= parsed.numPages; number++) {
      const content = await (await parsed.getPage(number)).getTextContent()
      selectable += content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ') + ' '
    }
    expect(selectable).toContain('GST (7.5%)')
    expect(selectable).toContain(formatCurrencyMinor(result.invoice.totalMinor, currency))
    expect(parsed.numPages).toBe(document.pages.length)
  } finally { await task.destroy() }
  expect(financialResultSchema.safeParse({ ...result.invoice.financial, totalMinor: '1' }).success).toBe(false)
})

it('admits the full three-decimal rate range while retaining legacy limits', () => {
  const draft = realDraft(1)
  const result = validateInvoice({ ...draft, currency: 'KWD', items: [{ ...draft.items[0], quantityInput: '0.001', unitPriceInput: '9999999999.999' }],
    financial: { calculationVersion: 'currency-discount-tax-half-up-v1', discount: { kind: 'none' }, tax: { label: 'Tax', rateInput: '0' } } }, { conflictingInvoiceNumbers: [] })
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  const input = invoiceRenderInput(result.invoice)
  expect(input.items[0]?.rateMinor).toBe('9999999999999')
  const { financial, ...legacyInvoice } = input.invoice!
  void financial
  expect(documentInputSchema.safeParse({ ...input, invoice: legacyInvoice }).success).toBe(false)
})
