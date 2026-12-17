import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { starterDesign } from '../domain/template/snapshots'
import { convertClassicV1 } from '../domain/template/compatibility'
import { BUILT_IN_DESIGN } from '../domain/invoice/design'
import { resolveInvoice } from '../application/invoices/render-input'
import { realInvoice } from '../../tests/fixtures/real-invoices'
import { createTextMeasurer, type TextMeasurer } from './text'
import { exportPdf } from './pdf'
import { PT_PER_MM, type TextRun } from './model'

let font: Uint8Array, measurer: TextMeasurer
beforeAll(async () => { font = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')); measurer = createTextMeasurer(font) })

for (const starter of ['forma-classic', 'editorial', 'blank'] as const) it.each([1, 50, 200])(`${starter} totals share a right edge in resolved geometry and selectable PDF (%i items)`, async count => {
  const design = starterDesign(starter, 'alignment')
  if (starter === 'blank') design.sections = convertClassicV1(BUILT_IN_DESIGN).sections
  const document = resolveInvoice(realInvoice(count), measurer, design)
  expect(document.diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
  const totalPage = document.pages.find(page => page.primitives.some(run => run.sourceId === 'totals'))!
  const [label, amount] = totalPage.primitives.filter((run): run is TextRun => run.kind === 'text' && run.sourceId === 'totals')
  expect(label!.x + label!.width).toBeCloseTo(amount!.x + amount!.width, 8)
  const task = getDocument({ data: await exportPdf(document, font, { revision: 7, acknowledgedRevision: 7, documentKey: document.exportKey, acknowledgedDocumentKey: document.exportKey }), useSystemFonts: false })
  try {
    const pdf = await task.promise, page = await pdf.getPage(totalPage.index + 1), content = await page.getTextContent()
    const pdfLabel = content.items.find(item => 'str' in item && item.str === label!.text)
    const pdfAmount = content.items.filter(item => 'str' in item && item.str === amount!.text).at(-1)
    if (!pdfLabel || !('str' in pdfLabel) || !pdfAmount || !('str' in pdfAmount)) throw new Error('Expected selectable totals text.')
    expect(pdfLabel.transform[4] + pdfLabel.width).toBeCloseTo(pdfAmount.transform[4] + pdfAmount.width, 4)
    expect(pdfLabel.transform[4]).toBeCloseTo(label!.x * PT_PER_MM, 5)
    expect(pdfAmount.transform[4]).toBeCloseTo(amount!.x * PT_PER_MM, 5)
  } finally { await task.destroy() }
})

it.each(['start', 'center', 'end'] as const)('explicit %s total-label alignment survives without changing custom description alignment, amount or pagination', alignment => {
  const design = starterDesign('editorial', 'custom')
  design.sections.find(section => section.kind === 'items-totals')!.alignment = 'center'
  const original = resolveInvoice(realInvoice(50), measurer, design)
  design.table.totalLabelAlignment = alignment
  const changed = resolveInvoice(realInvoice(50), measurer, design)
  const isLabel = (run: { kind: string; sourceId: string; text?: string }) => run.kind === 'text' && run.sourceId === 'totals' && run.text === 'TOTAL DUE · USD'
  expect(changed.pages.map(page => page.primitives.filter(run => !isLabel(run)))).toEqual(original.pages.map(page => page.primitives.filter(run => !isLabel(run))))
  const page = changed.pages.find(page => page.primitives.some(isLabel))!, bounds = page.sections.find(section => section.sectionId === 'items:totals')!
  const label = page.primitives.find(isLabel)!
  expect(label.x).toBeCloseTo(alignment === 'start' ? bounds.x : alignment === 'center' ? bounds.x + (bounds.width - label.width) / 2 : bounds.x + bounds.width - label.width, 8)
})

it('historical Classic remains exact and unannotated flow designs use corrected alignment', () => {
  const invoice = realInvoice(), classic = convertClassicV1(BUILT_IN_DESIGN)
  expect(classic.table.totalLabelAlignment).toBeUndefined()
  expect(resolveInvoice(invoice, measurer, classic).pages.map(page => page.primitives)).toEqual(resolveInvoice(invoice, measurer).pages.map(page => page.primitives))
  classic.layoutPreset = 'flow-v2'
  const totals = resolveInvoice(invoice, measurer, classic).pages.flatMap(page => page.primitives).filter((run): run is TextRun => run.kind === 'text' && run.sourceId === 'totals')
  expect(totals[0]!.x + totals[0]!.width).toBeCloseTo(totals[1]!.x + totals[1]!.width, 8)
})
