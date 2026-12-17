import { readFile } from 'node:fs/promises'
import { expect, it, vi } from 'vitest'
import { starterDesign } from './snapshots'
import { STARTER_TEMPLATES } from './starter-catalog'
import { realInvoice } from '../../../tests/fixtures/real-invoices'
import { resolveInvoice } from '../../application/invoices/render-input'
import { createTextMeasurer } from '../../document/text'
import { exportPdf } from '../../document/pdf'
import { withInvoiceDesign } from '../invoice/design-editing'
import { validateInvoice } from '../invoice/validation'
import { realDraft } from '../../../tests/fixtures/real-invoices'
import { PDFDocument } from 'pdf-lib'

vi.mock('../../document/font-resources', () => ({ loadDesignFont: async (id: string) => {
  const family = id.startsWith('lora') ? 'lora' : 'noto-sans'
  const weight = id.includes('semibold') ? '600' : id.includes('bold') ? '700' : '400'
  const style = id.includes('italic') ? 'italic' : 'normal'
  const bytes = new Uint8Array(await readFile(`node_modules/@fontsource/${family}/files/${family}-latin-${weight}-${style}.woff`))
  return { bytes, measurer: createTextMeasurer(bytes, id) }
} }))

it.each(STARTER_TEMPLATES)('validates $name through short/long-field/50/200-item rendering and genuine-face PDF', async starter => {
  const { loadDesignFont } = await import('../../document/font-resources')
  const design = starterDesign(starter.id, 'starter')
  const base = await loadDesignFont(design.typography.fontId)
  const ids = new Set([design.typography.fontId, ...design.sections.map(section => section.typography.fontId), ...design.decorations.flatMap(element => element.kind === 'text' ? [element.typography.fontId] : [])])
  const faces = new Map(await Promise.all([...ids].map(async id => [id, (await loadDesignFont(id)).measurer] as const)))
  const measurer = { ...base.measurer, faces }
  const longFields = { seller: { name: 'Independent Contract and Illustration Studio', address: 'Third Floor · 114 West Waterfront Avenue\nNorth Point district, San Francisco CA 94109', email: 'accounts@illustration.example' }, notes: 'Detailed notes on the deliverables and accepted revisions. '.repeat(8) }
  for (const [count, overrides] of [[1, {}], [3, longFields], [50, {}], [200, {}]] as const) {
    const document = resolveInvoice(realInvoice(count, overrides), measurer, design)
    expect(document.diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
    expect(document.diagnostics.filter(issue => issue.severity === 'critical')).toEqual([])
    expect(document.pages.flatMap(page => page.primitives).filter(primitive => primitive.sourceId.endsWith(':amount'))).toHaveLength(count)
    if (starter.id === 'cobalt') {
      const primitives = document.pages.flatMap(page => page.primitives)
      const tableText = primitives.flatMap(primitive => primitive.kind === 'text' && ['items', 'items:totals'].includes(document.structuredOwners?.[primitive.id] ?? '') ? [primitive] : [])
      expect(tableText.length).toBeGreaterThan(count)
      expect(new Set(tableText.map(primitive => primitive.color))).toEqual(new Set(['#20242C']))
      const heading = primitives.find(primitive => primitive.sourceId === 'cobalt-title')
      if (heading?.kind !== 'text') throw new Error('Expected the Cobalt text heading.')
      expect(heading.color).toBe('#1947e6')
      expect(heading.rotation).toBeDefined()
    }
    const pdf = await exportPdf(document, base.bytes!, { revision: 7, acknowledgedRevision: 7, documentKey: document.exportKey, acknowledgedDocumentKey: document.exportKey })
    expect(pdf.length).toBeGreaterThan(1000)
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(document.pages.length)
    const result = validateInvoice(withInvoiceDesign(realDraft(count, overrides), design), { conflictingInvoiceNumbers: [] })
    if (!result.ok) throw new Error('Expected valid v2 invoice.')
    expect(resolveInvoice(result.invoice, measurer).pages.map(page => page.primitives)).toEqual(document.pages.map(page => page.primitives))
  }
}, 30000)

it.each(STARTER_TEMPLATES)('keeps adjusted KWD totals printable in $name', async starter => {
  const { loadDesignFont } = await import('../../document/font-resources')
  const design = starterDesign(starter.id, 'financial-starter'), base = await loadDesignFont(design.typography.fontId)
  const ids = new Set([design.typography.fontId, ...design.sections.map(section => section.typography.fontId), ...design.decorations.flatMap(element => element.kind === 'text' ? [element.typography.fontId] : [])])
  const faces = new Map(await Promise.all([...ids].map(async id => [id, (await loadDesignFont(id)).measurer] as const)))
  for (const count of [1, 50, 200]) {
    const invoice = realInvoice(count, { currency: 'KWD', financial: { calculationVersion: 'currency-discount-tax-half-up-v1',
      discount: { kind: 'percent', input: '10' }, tax: { label: 'Service tax', rateInput: '7.5' } } })
    const document = resolveInvoice(invoice, { ...base.measurer, faces }, design)
    expect(document.diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
    expect(document.pages.flatMap(page => page.primitives).filter(primitive => primitive.sourceId.endsWith(':amount'))).toHaveLength(count)
    const pdf = await exportPdf(document, base.bytes!, { revision: 7, acknowledgedRevision: 7, documentKey: document.exportKey, acknowledgedDocumentKey: document.exportKey })
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(document.pages.length)
  }
}, 30000)
