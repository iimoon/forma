import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { realInvoice } from '../../tests/fixtures/real-invoices'
import { resolveInvoice } from '../application/invoices/render-input'
import { createTextMeasurer } from './text'
import { exportPdf } from './pdf'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { executeDesignCommand } from '../editor/design-history'
import { customizedDesign } from '../../tests/fixtures/custom-designs'
import { convertClassicV1 } from '../domain/template/compatibility'
import { BUILT_IN_DESIGN } from '../domain/invoice/design'
import { blankDesign } from '../domain/template/defaults'
import { createElement } from '../domain/template/elements'
import { starterDesign } from '../domain/template/snapshots'
import { canExport, type ExportReview } from '../editor/review'
import { invoiceRenderInput } from '../application/invoices/render-input'
import { resolveDocument } from './layout'
import type { ResolvedDocument, TextRun } from './model'
import type { TextMeasurer } from './text'

let font: Uint8Array, measurer: TextMeasurer
it.each([1,50,200])('paints new bounded vectors through the same resolved primitives and selectable PDF at %i items',async count=>{
  const design=starterDesign('editorial','vectors')
  design.decorations=['ellipse','rounded','dashed','watermark'].map((preset,index)=>({...createElement(preset as 'ellipse'|'rounded'|'dashed'|'watermark',`vector-${index}`,design),xMm:0,yMm:200+index*12,width:{mode:'fixed' as const,mm:60},height:{mode:'fixed' as const,mm:20}}))
  const document=resolveInvoice(realInvoice(count),measurer,design)
  expect(errors(document)).toEqual([])
  const primitives=document.pages.flatMap(page=>page.primitives)
  expect(primitives).toContainEqual(expect.objectContaining({geometry:'ellipse',sourceId:'vector-0'}))
  expect(primitives).toContainEqual(expect.objectContaining({cornerRadiusMm:4,sourceId:'vector-1'}))
  expect(primitives.filter(p=>p.sourceId==='vector-2').length).toBeGreaterThan(1)
  expect(primitives).toContainEqual(expect.objectContaining({kind:'text',text:'DRAFT',opacity:0.15}))
  const pdf=await decodedPdf(document)
  expect(pdf.pages).toHaveLength(document.pages.length)
  expect(pdf.pages.flatMap(page=>page.text).some(item=>'str' in item&&item.str==='DRAFT')).toBe(true)
  expect(pdf.pages[0]!.view[2]).toBeCloseTo(210*72/25.4,5)
})
beforeAll(async () => {
  font = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  measurer = createTextMeasurer(font)
})
const review = (document: ResolvedDocument, acknowledged = true): ExportReview => ({
  revision: 7, acknowledgedRevision: acknowledged ? 7 : null,
  documentKey: document.exportKey, acknowledgedDocumentKey: acknowledged ? document.exportKey : undefined,
})
const errors = (document: ResolvedDocument) => document.diagnostics.filter(issue => issue.severity === 'error')
it.each([1,50,200])('rotates decorative text around its resolved element pivot without repaginating %i items',async count=>{
  const design=customizedDesign(),before=resolveInvoice(realInvoice(count),measurer,design)
  const element=design.decorations.find(value=>value.kind==='text')!
  element.rotation=30
  const resolved=resolveInvoice(realInvoice(count),measurer,design)
  expect(resolved.pages.map(page=>page.sections)).toEqual(before.pages.map(page=>page.sections))
  const page=resolved.pages.find(page=>page.primitives.some(p=>p.sourceId===element.id))!
  const run=page.primitives.find(p=>p.sourceId===element.id&&p.kind==='text')!
  if(run.kind!=='text'||!run.rotation)throw new Error('Expected rotated text.')
  const theta=Math.PI/6,dx=run.x-run.rotation.cx,dy=run.baseline-run.rotation.cy
  const expectedX=run.rotation.cx+dx*Math.cos(theta)-dy*Math.sin(theta),expectedY=run.rotation.cy+dx*Math.sin(theta)+dy*Math.cos(theta)
  const task=getDocument({data:await exportPdf(resolved,font,review(resolved)),useSystemFonts:false})
  try{const pdf=await task.promise,pdfPage=await pdf.getPage(page.index+1),items=(await pdfPage.getTextContent()).items
    const text=items.find(item=>'str' in item&&item.str===run.text)
    expect(text).toBeDefined()
    if(!text||!('str' in text))throw new Error('Selectable rotated text is missing.')
    expect(text.transform[4]!/ (72/25.4)).toBeCloseTo(expectedX,3)
    expect(297-text.transform[5]!/(72/25.4)).toBeCloseTo(expectedY,3)
  }finally{await task.destroy()}
})
it.each([1,50,200])('resolves linked alpha colors into shared real-content paint and PDF at %i items',async count=>{
  let design=executeDesignCommand(starterDesign('editorial','palette'),{kind:'put-color-token',token:{id:'brand',name:'Brand',color:'#33669980'}})
  for(const slot of ['section:identity:text','table.headerFill','decoration:page-accent:fill'])design=executeDesignCommand(design,{kind:'set-color',slot,value:{tokenId:'brand'}})
  const resolved=resolveInvoice(realInvoice(count),measurer,design)
  expect(errors(resolved)).toEqual([])
  expect(resolved.pages[0]!.primitives).toContainEqual(expect.objectContaining({color:'#33669980',kind:'text'}))
  expect(resolved.pages[0]!.primitives).toContainEqual(expect.objectContaining({color:'#33669980',kind:'shape'}))
  const task=getDocument({data:await exportPdf(resolved,font,review(resolved)),useSystemFonts:false})
  try{const pdf=await task.promise,page=await pdf.getPage(1),operators=await page.getOperatorList()
    const states=operators.argsArray.filter((_,index)=>operators.fnArray[index]===OPS.setGState).flat(Infinity)
    expect(states.some(value=>typeof value==='number'&&Math.abs(value-128/255)<1e-10)).toBe(true)
    expect((await page.getTextContent()).items.some(item=>'str' in item&&item.str.includes('REAL-2026-001'))).toBe(true)
    expect(pdf.numPages).toBe(resolved.pages.length)
  }finally{await task.destroy()}
})
async function decodedPdf(document: ResolvedDocument) {
  const task = getDocument({ data: await exportPdf(document, font, review(document)), useSystemFonts: false })
  try {
    const pdf = await task.promise, pages = []
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index)
      pages.push({ view: page.view, text: (await page.getTextContent()).items.map(item => 'str' in item ? { str: item.str, dir: item.dir, transform: item.transform, width: item.width, height: item.height, hasEOL: item.hasEOL } : item) })
    }
    return { pages, info: Object.fromEntries(Object.entries((await pdf.getMetadata()).info).filter(([key]) => !['CreationDate', 'ModDate'].includes(key))) }
  } finally { await task.destroy() }
}

it('preserves pre-3B real Classic geometry and decoded PDF baselines', async () => {
  const font = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  const measurer = createTextMeasurer(font), records = []
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  for (const count of [1, 50, 200]) {
    const document = resolveInvoice(realInvoice(count), measurer)
    const task = getDocument({ data: await exportPdf(document, font, { revision: 7, acknowledgedRevision: 7 }), useSystemFonts: false })
    const pdf = await task.promise, pages = []
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index)
      pages.push({ view: page.view, text: (await page.getTextContent()).items.map(item => 'str' in item ? { str: item.str, dir: item.dir, transform: item.transform, width: item.width, height: item.height, hasEOL: item.hasEOL } : item) })
    }
    const info = Object.fromEntries(Object.entries((await pdf.getMetadata()).info).filter(([key]) => !['CreationDate', 'ModDate'].includes(key)))
    records.push({ count, documentHash: hash(document), pdfHash: hash({ pages, info }) })
    await task.destroy()
  }
  expect(records).toEqual(JSON.parse(await readFile('docs/evidence/milestone-3b/classic-real-baseline.json', 'utf8')))
}, 20000)

it.each([1, 50, 200])('converted Classic %i preserves exact primitives and decoded PDF output', async count => {
  const invoice = realInvoice(count), original = resolveInvoice(invoice, measurer)
  const converted = resolveInvoice(invoice, measurer, convertClassicV1(BUILT_IN_DESIGN))
  expect(errors(converted)).toEqual([])
  expect(converted.pages.map(page => page.primitives)).toEqual(original.pages.map(page => page.primitives))
  // V2 fragment IDs follow design IDs (identity, items:totals); printed boxes are unchanged.
  const boxes = (document: ResolvedDocument) => document.pages.map(page => page.sections.map(({ sectionId: _id, ...box }) => { void _id; return box }))
  expect(boxes(converted)).toEqual(boxes(original))
  expect(await decodedPdf(converted)).toEqual(await decodedPdf(original))
}, 20000)

it.each([1, 50, 200])('customized %i-item invoices paginate deterministically without financial changes', count => {
  const invoice = realInvoice(count), design = customizedDesign(), before = JSON.stringify({ invoice, design })
  const document = resolveInvoice(invoice, measurer, design)
  expect(errors(document)).toEqual([])
  expect(document).toEqual(resolveInvoice(invoice, measurer, design))
  expect(JSON.stringify({ invoice, design })).toBe(before)
  const texts = document.pages.flatMap(page => page.primitives).filter((primitive): primitive is TextRun => primitive.kind === 'text' && !primitive.decoration)
  expect(texts.filter(text => text.sourceId.endsWith(':amount'))).toHaveLength(count)
  expect(texts.filter(text => text.sourceId === 'totals').map(text => text.text)).toContain(count === 1 ? '$106.24' : count === 50 ? '$5312.00' : '$21248.00')
  for (const item of invoice.items) expect(texts.filter(text => text.sourceId === item.id)).toHaveLength(1)
  for (const page of document.pages) {
    expect(page.background).toBe('#faf9f5')
    for (const text of page.primitives.filter(primitive => primitive.kind === 'text' && !primitive.decoration)) {
      expect(text.y + text.height).toBeLessThanOrEqual(279 + 1e-8)
    }
  }
  if (count > 1) expect(document.pages.length).toBeGreaterThan(1)
  expect(Object.isFrozen(document.pages[0]!.primitives[0])).toBe(true)
  expect(() => { document.pages[0]!.primitives.pop() }).toThrow()
})

it('flows long addresses, notes and payment with aligned, inset fragments and dynamic first-fragment accents', async () => {
  const design = customizedDesign()
  const notes = design.sections.find(section => section.kind === 'notes')!
  notes.spacing.insetMm = 5
  const invoice = realInvoice(50, {
    seller: { name: 'Harbor Design Studio', address: 'Long address line\n'.repeat(30), email: 'hello@harbor.example' },
    client: { name: 'A long but supported publishing company name', address: 'Client address line\n'.repeat(25), email: '' },
    notes: 'A detailed editorial project note. '.repeat(180), paymentInstructions: 'Bank transfer instructions. '.repeat(150),
  })
  const document = resolveInvoice(invoice, measurer, design)
  expect(errors(document)).toEqual([])
  const fragments = document.pages.flatMap(page => page.sections).filter(fragment => fragment.sectionId === 'notes')
  expect(fragments.length).toBeGreaterThan(1)
  expect(fragments.every(fragment => fragment.x === 27 && fragment.width === 156)).toBe(true)
  const rules = document.pages.flatMap(page => page.primitives).filter(primitive => primitive.sourceId === 'notes-rule')
  expect(rules).toHaveLength(1)
  expect(rules[0]!.height).toBe(fragments[0]!.height)
  expect(rules[0]!.y).toBe(fragments[0]!.y)
  const pdf = await decodedPdf(document)
  expect(pdf.pages).toHaveLength(document.pages.length)
}, 20000)

it('honors section order, alignment, color, size, spacing and table settings', () => {
  const design = customizedDesign(), document = resolveInvoice(realInvoice(), measurer, design)
  const client = document.pages.flatMap(page => page.sections).find(section => section.sectionId === 'client')!
  const seller = document.pages.flatMap(page => page.sections).find(section => section.sectionId === 'seller')!
  expect(client.y).toBeLessThan(seller.y)
  const text = document.pages.flatMap(page => page.primitives).find(primitive => primitive.kind === 'text' && primitive.text === 'Willow Publishing')!
  expect(text).toMatchObject({ color: '#223344', fontSize: 11 })
  expect(text.x).toBeCloseTo(22 + (166 - text.width) / 2, 10)
  const header = document.pages[0]!.primitives.find(primitive => primitive.id === 'table-header-0')!
  expect(header).toMatchObject({ x: 22, width: 166, color: '#e4ebed' })
  const rule = document.pages[0]!.primitives.find(primitive => primitive.id.startsWith('rule-'))!
  expect(rule).toMatchObject({ height: 0.3, color: '#abb9bb' })
})

it('reflows 200-item table typography, padding and repeated headers without changing totals', () => {
  const design = customizedDesign(), invoice = realInvoice(200)
  const original = resolveInvoice(invoice, measurer, design)
  design.table.descriptionFraction = 0.5; design.table.quantityFraction = 0.2
  design.table.bodyFontSizePt = 12; design.table.headerFontSizePt = 10; design.table.totalFontSizePt = 24
  design.table.cellPaddingMm = 4
  design.sections.find(section => section.kind === 'items-totals')!.typography.lineHeight = 1.15
  const document = resolveInvoice(invoice, measurer, design)
  expect(errors(document)).toEqual([])
  expect(document.pages.length).toBeGreaterThan(original.pages.length)
  const runs = document.pages.flatMap(page => page.primitives).filter(primitive => primitive.kind === 'text')
  expect(runs.filter(run => run.sourceId.endsWith(':amount'))).toHaveLength(200)
  expect(runs.filter(run => run.sourceId.endsWith(':amount')).every(run => run.fontSize === 12)).toBe(true)
  expect(runs.some(run => run.sourceId === 'totals' && run.text === '$21248.00' && run.fontSize === 24)).toBe(true)
  for (const page of document.pages) if (page.primitives.some(primitive => primitive.sourceId.endsWith(':amount'))) {
    expect(page.primitives.some(primitive => primitive.kind === 'text' && primitive.text === 'DESCRIPTION')).toBe(true)
  }
})

it('retains table leading spacing when its header and first row move to a fresh page', () => {
  const design = customizedDesign()
  design.sections.find(section => section.kind === 'items-totals')!.spacing.beforeMm = 30
  const invoice = realInvoice(1, { seller: { name: 'Seller', address: 'Address line\n'.repeat(28), email: 'seller@example.com' } })
  const document = resolveInvoice(invoice, measurer, design)
  expect(errors(document)).toEqual([])
  const tablePage = document.pages.find(page => page.primitives.some(primitive => primitive.id.startsWith('table-header-')))!
  expect(tablePage.index).toBeGreaterThan(0)
  expect(tablePage.primitives.find(primitive => primitive.id.startsWith('table-header-'))!.y).toBe(50)
})

it('retains Classic page furniture while adapting its base typography and reflowing below it', () => {
  const design = convertClassicV1(BUILT_IN_DESIGN), original = resolveInvoice(realInvoice(), measurer, design)
  design.typography.fontSizePt = 12; design.typography.lineHeight = 1.1; design.typography.color = '#123456'
  const document = resolveInvoice(realInvoice(), measurer, design)
  expect(errors(document)).toEqual([])
  expect(document.pages[0]!.primitives).toContainEqual(expect.objectContaining({ kind: 'text', sourceId: 'header', text: 'Invoice', fontSize: 30, color: '#123456' }))
  expect(document.pages[0]!.sections[0]!.y).toBeGreaterThan(original.pages[0]!.sections[0]!.y)
})

it('keeps page decorations fixed while dynamic notes decorations follow section reordering', () => {
  const design = customizedDesign(), original = resolveInvoice(realInvoice(), measurer, design)
  const noteIndex = design.sections.findIndex(section => section.kind === 'notes')
  design.sections.splice(1, 0, design.sections.splice(noteIndex, 1)[0]!)
  const reordered = resolveInvoice(realInvoice(), measurer, design)
  const find = (document: ResolvedDocument, id: string) => document.pages.flatMap(page => page.primitives).find(primitive => primitive.sourceId === id)!
  expect(find(reordered, 'divider')).toEqual(find(original, 'divider'))
  expect(find(reordered, 'notes-rule').y).toBeLessThan(find(original, 'notes-rule').y)
  expect(find(reordered, 'divider').width).toBe(166)
  const without = structuredClone(design); without.decorations = []
  const undecorated = resolveInvoice(realInvoice(), measurer, without)
  expect(undecorated.pages.map(page => page.sections)).toEqual(reordered.pages.map(page => page.sections))
})

it('supports accent edits/removal, page-relative repetition and deterministic layering', () => {
  const design = convertClassicV1(BUILT_IN_DESIGN)
  const pageAccent = design.decorations[0]!
  if (pageAccent.kind !== 'rectangle') throw new Error('Expected rectangle.')
  pageAccent.fill = '#123456'; pageAccent.width = { mode: 'fixed', mm: 80 }
  pageAccent.anchor = { kind: 'page', scope: 'first', referenceBox: 'printable' }
  design.decorations[1]!.visible = false
  const document = resolveInvoice(realInvoice(200), measurer, design)
  const accents = document.pages.flatMap(page => page.primitives).filter(primitive => primitive.decoration)
  expect(accents).toHaveLength(1)
  expect(accents[0]).toMatchObject({ x: 36, y: 30, width: 80, color: '#123456' })
  design.decorations = []
  expect(resolveInvoice(realInvoice(200), measurer, design).pages.flatMap(page => page.primitives).some(primitive => primitive.decoration)).toBe(false)
})

it('diagnoses absent anchors without manufacturing a fragment or fallback decoration', () => {
  const design = customizedDesign()
  design.sections.find(section => section.kind === 'notes')!.visible = false
  const document = resolveInvoice(realInvoice(), measurer, design)
  expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: 'MISSING_ANCHOR', sourceId: 'notes-rule' }))
  expect(document.pages.flatMap(page => page.primitives).some(primitive => primitive.sourceId === 'notes-rule')).toBe(false)
  design.decorations[1]!.anchor = { kind: 'section', sectionId: 'payment', fragment: 'first' }
  const empty = resolveInvoice(realInvoice(1, { paymentInstructions: '' }), measurer, design)
  expect(empty.diagnostics).toContainEqual(expect.objectContaining({ code: 'MISSING_ANCHOR', sourceId: 'notes-rule' }))
})

it.each(['notes', 'payment'] as const)('requires exact document/revision acknowledgement for hidden populated %s', async kind => {
  const design = customizedDesign(); design.sections.find(section => section.kind === kind)!.visible = false
  const document = resolveInvoice(realInvoice(), measurer, design)
  expect(errors(document)).toEqual([])
  expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: 'HIDDEN_CONTENT', severity: 'warning', requiresAcknowledgement: true }))
  expect(canExport(document, review(document, false))).toBe(false)
  expect(canExport(document, { revision: 7, acknowledgedRevision: 7 })).toBe(false)
  expect(canExport(document, review(document))).toBe(true)
  await expect(exportPdf(document, font, review(document, false))).rejects.toThrow()
  design.page.background = '#ffffff'
  const changed = resolveInvoice(realInvoice(), measurer, design)
  expect(canExport(changed, review(document))).toBe(false)
  expect(canExport(changed, { ...review(changed), revision: 8, acknowledgedRevision: 8 })).toBe(false)
  expect(canExport(resolveInvoice(realInvoice(1, kind === 'notes' ? { notes: '' } : { paymentInstructions: '' }), measurer, design), review(changed))).toBe(false)
})

it('does not print empty text decorations or let them alter flow', () => {
  const design = customizedDesign(), text = design.decorations[2]!
  if (text.kind !== 'text') throw new Error('Expected text.')
  text.text = ' \n '; text.height = { mode: 'fixed', mm: 0.1 }
  const document = resolveInvoice(realInvoice(), measurer, design)
  expect(errors(document)).toEqual([])
  expect(document.pages.flatMap(page => page.primitives).some(primitive => primitive.sourceId === 'brand-text')).toBe(false)
})

it('blocks incomplete essentials even with acknowledgement, while leaving the design saveable', async () => {
  const document = resolveInvoice(realInvoice(), measurer, blankDesign('blank'))
  expect(document.diagnostics.filter(issue => issue.code === 'REQUIRED_SECTION')).toHaveLength(5)
  expect(canExport(document, review(document))).toBe(false)
  await expect(exportPdf(document, font, review(document))).rejects.toThrow()
})

it.each(['nonpositive', 'overflowing-text', 'glyph', 'oversized-row', 'invalid-columns'] as const)('blocks %s instead of clamping or losing input', kind => {
  const design = customizedDesign(), invoice = realInvoice()
  if (kind === 'nonpositive') design.decorations[0]!.width = { mode: 'reference', ratio: 0.01, insetMm: 20 }
  if (kind === 'overflowing-text') design.decorations[2]!.height = { mode: 'fixed', mm: 0.1 }
  if (kind === 'glyph' && design.decorations[2]!.kind === 'text') design.decorations[2]!.text = 'Unsupported \u{1f680}'
  if (kind === 'invalid-columns') { design.page.margins.left = 50; design.page.margins.right = 50; design.table.quantityFraction = 0.08; design.table.cellPaddingMm = 8 }
  const long = kind === 'oversized-row' ? realInvoice(1, { items: [{ id: invoice.items[0]!.id, description: 'Too much content. '.repeat(700), quantityInput: '1', unitPriceInput: '1' }] }) : invoice
  const before = JSON.stringify({ design, invoice: long })
  const document = resolveInvoice(long, measurer, design)
  expect(errors(document).length).toBeGreaterThan(0)
  expect(canExport(document, review(document))).toBe(false)
  expect(JSON.stringify({ design, invoice: long })).toBe(before)
})

it('treats background decorative text over protected values as critical', () => {
  const design = customizedDesign(), original = resolveInvoice(realInvoice(), measurer, design)
  const total = original.pages[0]!.primitives.find(primitive => primitive.kind === 'text' && primitive.sourceId === 'totals' && primitive.fontSize === 20)!
  const text = design.decorations[2]!
  if (text.kind !== 'text') throw new Error('Expected text.')
  text.xMm = total.x; text.yMm = total.y; text.text = 'MARK'; text.typography.fontSizePt = 20
  text.width = { mode: 'fixed', mm: 50 }; text.height = { mode: 'fixed', mm: 20 }
  const document = resolveInvoice(realInvoice(), measurer, design)
  expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: 'PROTECTED_OVERLAP', severity: 'critical', sourceId: 'brand-text' }))
  expect(canExport(document, review(document, false))).toBe(false)
})

it('preserves the financial compatibility bound and rejects mismatched validated amounts', () => {
  const invoice = realInvoice(1, { items: [{ id: '00000000-0000-4000-8000-000000000002', description: 'Extreme', quantityInput: '999999.1234', unitPriceInput: '9999999901.58' }] })
  const document = resolveInvoice(invoice, measurer, customizedDesign())
  expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: 'FINANCIAL_COMPATIBILITY' }))
  expect(canExport(document, review(document))).toBe(false)
  expect(() => invoiceRenderInput({ ...realInvoice(), totalMinor: '0' }, customizedDesign())).toThrow()
})

it('rejects invalid designs and zero-item inputs and detects unsupported measurement identities', () => {
  expect(() => invoiceRenderInput(realInvoice(), { ...customizedDesign(), schemaVersion: 9 })).toThrow()
  const zero = resolveDocument({ ...invoiceRenderInput(realInvoice(), customizedDesign()), items: [] }, measurer)
  expect(errors(zero)).toContainEqual(expect.objectContaining({ code: 'INVALID_DOCUMENT' }))
  expect(errors(resolveInvoice(realInvoice(), { ...measurer, fontId: 'other' }, customizedDesign()))).toContainEqual(expect.objectContaining({ code: 'FONT_MISMATCH' }))
})
