import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { realDraft, realInvoice } from '../../tests/fixtures/real-invoices'
import { validateInvoice } from '../domain/invoice/validation'
import { lineMinor, totalMinor } from '../domain/model'
import { calculateLineMinor, calculateTotalMinor } from '../domain/invoice/money'
import { invoiceRenderInput, resolveInvoice } from '../application/invoices/render-input'
import { canExport } from '../editor/review'
import { createTextMeasurer } from './text'
import { resolveDocument } from './layout'
import { exportPdf } from './pdf'
import { financialCompatibilityErrors } from './input'
import { PT_PER_MM, type ResolvedDocument } from './model'

const bytes = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
const measurer = createTextMeasurer(bytes)
const allText = (document: ResolvedDocument) => document.pages.flatMap(page => page.primitives).filter(p => p.kind === 'text').map(p => p.text).join('\n')
async function inspectPdf(document: ResolvedDocument, revision = 7) {
  const task = getDocument({ data: await exportPdf(document, bytes, { revision, acknowledgedRevision: revision }), useSystemFonts: false })
  const pdf = await task.promise
  const pages = []
  for (let index = 1; index <= pdf.numPages; index++) {
    const page = await pdf.getPage(index), text = (await page.getTextContent()).items.filter(item => 'str' in item)
    pages.push({ view: page.view, text })
  }
  const info = (await pdf.getMetadata()).info
  await task.destroy()
  return { pages, info }
}

describe('real-content compatibility', () => {
  it.each([1, 50, 200])('renders %i items with selectable text, exact totals and shared PDF geometry', async count => {
    const invoice = realInvoice(count), before = JSON.stringify(invoice), document = resolveInvoice(invoice, measurer)
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(canExport(document, { revision: 7, acknowledgedRevision: 7 })).toBe(true)
    expect(JSON.stringify(invoice)).toBe(before)
    if (count >= 50) expect(document.pages.length).toBeGreaterThan(1)
    const text = allText(document)
    for (const field of ['Harbor Design Studio', 'Willow Publishing', '25 Market Lane', '81 River Road', 'hello@harbor.example', 'billing@willow.example', 'REAL-2026-001', '2026-11-18', '2026-12-02', 'Account ending 9876', `Design service ${count}`]) expect(text).toContain(field)
    expect(text).not.toContain('Account 1234 5678')
    const total = document.pages.flatMap(page => page.primitives).find(p => p.kind === 'text' && p.sourceId === 'totals' && p.fontSize === 18)
    const expectedDollars = `${invoice.totalMinor.slice(0, -2) || '0'}.${invoice.totalMinor.slice(-2).padStart(2, '0')}`
    expect(total?.kind === 'text' && total.text).toBe(`$${expectedDollars}`)
    const pdf = await inspectPdf(document)
    expect(pdf.pages).toHaveLength(document.pages.length)
    expect(pdf.info).toMatchObject({ Title: 'Invoice REAL-2026-001', Author: invoice.seller.name, Subject: `Invoice for ${invoice.client.name}`, Creator: 'Forma' })
    for (const [index, page] of document.pages.entries()) {
      const actual = pdf.pages[index]!
      expect(actual.view[2]).toBeCloseTo(210 * PT_PER_MM, 6)
      expect(actual.view[3]).toBeCloseTo(297 * PT_PER_MM, 6)
      for (const run of page.primitives.filter(p => p.kind === 'text' && p.text.trim())) {
        if (run.kind !== 'text') continue
        const matched = actual.text.find(item => item.str === run.text && Math.abs(item.transform[4]! / PT_PER_MM - run.x) < 0.001 && Math.abs(297 - item.transform[5]! / PT_PER_MM - run.baseline) < 0.001)
        expect(matched, `Selectable run missing: ${run.text}`).toBeDefined()
      }
    }
  })

  it('flows long seller/client addresses, names, invoice numbers, notes and payment without clipping', async () => {
    const invoice = realInvoice(50, {
      invoiceNumber: 'REAL-LONG-'.repeat(10),
      seller: { name: 'Harbor '.repeat(25).trim(), address: 'Seller address line\n'.repeat(100), email: '' },
      client: { name: 'Willow '.repeat(25).trim(), address: 'Client address line\n'.repeat(100), email: '' },
      notes: 'Detailed notes line\n'.repeat(150), paymentInstructions: 'Payment instructions line\n'.repeat(150),
    })
    const document = resolveInvoice(invoice, measurer)
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(document.pages.length).toBeGreaterThan(8)
    expect(allText(document)).toContain('Payment instructions line')
    expect(document.pages.flatMap(page => page.sections).filter(section => section.sectionId === 'seller').length).toBeGreaterThan(1)
    for (const page of document.pages) for (const run of page.primitives.filter(p => p.kind === 'text')) {
      expect(run.x).toBeGreaterThanOrEqual(18)
      expect(run.x + run.width).toBeLessThanOrEqual(192.01)
      expect(run.y + run.height).toBeLessThanOrEqual(297)
    }
    const pdf = await inspectPdf(document)
    expect(pdf.pages).toHaveLength(document.pages.length)
    const content = pdf.pages.flatMap(page => page.text.map(item => item.str)).join('\n')
    expect(content.match(/Detailed notes line/g)).toHaveLength(150)
    expect(content.match(/Payment instructions line/g)).toHaveLength(150)
    expect(content.match(/Seller address line/g)).toHaveLength(100)
    expect(content.match(/Client address line/g)).toHaveLength(100)
  })

  it('retains unsupported glyphs in the revision and blocks export', async () => {
    const invoice = realInvoice(1, { notes: 'Unsupported 漢字 🧾' }), document = resolveInvoice(invoice, measurer)
    expect(invoice.notes).toContain('漢字')
    expect(document.diagnostics.some(d => d.severity === 'error' && ['missing-glyph', 'unsupported-shaping'].includes(d.code))).toBe(true)
    await expect(exportPdf(document, bytes, { revision: 7, acknowledgedRevision: 7 })).rejects.toThrow()
  })

  it('retains zero-item drafts but cannot turn them into an export revision', () => {
    const draft = realDraft(0)
    expect(draft.items).toHaveLength(0)
    expect(validateInvoice(draft, { conflictingInvoiceNumbers: [] }).ok).toBe(false)
    const input = invoiceRenderInput(realInvoice())
    expect(resolveDocument({ ...input, items: [] }, measurer).pages).toHaveLength(0)
  })

  it('does not invent payment instructions when optional content is blank', () => {
    const document = resolveInvoice(realInvoice(1, { paymentInstructions: '', notes: '' }), measurer)
    expect(allText(document)).not.toContain('Account')
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([])
  })

  it('binds export and critical acknowledgement to the resolved invoice revision', async () => {
    const document = resolveInvoice(realInvoice(), measurer)
    expect(canExport(document, { revision: 6, acknowledgedRevision: 6 })).toBe(false)
    await expect(exportPdf(document, bytes, { revision: 6, acknowledgedRevision: 6 })).rejects.toThrow()
  })

  it('rejects tampered totals, unsupported design and USD substitution rather than rewriting them', () => {
    const invoice = realInvoice()
    expect(() => invoiceRenderInput({ ...invoice, totalMinor: '1' })).toThrow()
    expect(() => invoiceRenderInput({ ...invoice, currency: 'EUR' } as unknown as typeof invoice)).toThrow()
    expect(() => invoiceRenderInput({ ...invoice, design: { ...invoice.design, version: 2 } } as unknown as typeof invoice)).toThrow()
    const input = invoiceRenderInput(invoice)
    expect(resolveDocument({ ...input, invoice: { ...input.invoice!, totalMinor: '1' } }, measurer).diagnostics[0]?.code).toBe('TOTAL_MISMATCH')
  })
})

describe('financial compatibility bound', () => {
  it('documents the precision-20 double-rounding mechanism and rejects the unsafe real invoice', () => {
    const quantity = '999999.1234', rateMinor = '999999990158'
    expect(lineMinor({ id: 'edge', description: 'Edge', quantity, rateMinor }).toFixed(0)).toBe('999999113558008628')
    expect(calculateLineMinor(quantity, rateMinor)).toBe('999999113558008627')
    const invoice = realInvoice(1, { items: [{ id: realDraft().items[0]!.id, description: 'Edge', quantityInput: quantity, unitPriceInput: '9999999901.58' }] })
    const before = JSON.stringify(invoice), document = resolveInvoice(invoice, measurer)
    expect(document.diagnostics.some(d => d.code === 'FINANCIAL_COMPATIBILITY')).toBe(true)
    expect(document.pages).toHaveLength(0)
    expect(JSON.stringify(invoice)).toBe(before)
  })

  it('accepts just below and rejects exactly at the declared product limit', () => {
    const item = { id: 'edge', description: 'Edge', quantity: '10000', rateMinor: '999999999999' }
    expect(financialCompatibilityErrors([item])).toEqual([])
    expect(financialCompatibilityErrors([{ ...item, quantity: '10001' }])).not.toEqual([])
    expect(financialCompatibilityErrors([{ ...item, quantity: '100000', rateMinor: '100000000000' }])).not.toEqual([])
  })

  it('preserves 19-digit aggregate cents in a 200-item near-bound export', async () => {
    const draft = realDraft(200)
    const invoice = realInvoice(200, { items: draft.items.map(item => ({ ...item, quantityInput: '10000', unitPriceInput: '9999999999.99' })) })
    expect(invoice.totalMinor).toBe('1999999999998000000')
    const document = resolveInvoice(invoice, measurer)
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(allText(document)).toContain('$19999999999980000.00')
    const pdf = await inspectPdf(document)
    expect(pdf.pages.flatMap(page => page.text.map(item => item.str))).toContain('$19999999999980000.00')
  })

  it('matches independent integer arithmetic, domain and legacy amounts across 10000 safe cases and 200-line sums', () => {
    let seed = 17n
    let group: { quantity: string; rateMinor: string }[] = []
    let expectedTotal = 0n
    for (let index = 0; index < 10000; index++) {
      seed = (seed * 1664525n + 1013904223n) % 4294967296n
      const quantityScaled = seed % 9999999999n + 1n
      seed = (seed * 1664525n + 1013904223n) % 4294967296n
      const ceiling = (10n ** 20n - 1n) / quantityScaled
      const rate = seed % (ceiling < 999999999999n ? ceiling : 999999999999n)
      const item = { id: 'safe', description: 'Safe', quantity: `${quantityScaled / 10000n}.${String(quantityScaled % 10000n).padStart(4, '0')}`, rateMinor: String(rate) }
      const expected = (quantityScaled * rate + 5000n) / 10000n
      expect(financialCompatibilityErrors([item])).toEqual([])
      expect(lineMinor(item).toFixed(0)).toBe(String(expected))
      expect(calculateLineMinor(item.quantity, item.rateMinor)).toBe(String(expected))
      group.push(item); expectedTotal += expected
      if (group.length === 200) {
        expect(totalMinor(group.map((line, i) => ({ ...line, id: String(i), description: 'Safe' }))).toFixed(0)).toBe(String(expectedTotal))
        expect(calculateTotalMinor(group)).toBe(String(expectedTotal))
        group = []; expectedTotal = 0n
      }
    }
  })

  it('fails closed if external code reduces the global precision below the proven bound', () => {
    const previous = Decimal.precision
    try { Decimal.set({ precision: 10 }); expect(financialCompatibilityErrors([])).not.toEqual([]) }
    finally { Decimal.set({ precision: previous }) }
  })
})
