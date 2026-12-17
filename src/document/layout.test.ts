import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import { getFixture, fixtures } from '../domain/fixtures'
import { fixtureSchema, lineMinor, money, totalMinor, assetError } from '../domain/model'
import { createTextMeasurer, type TextMeasurer } from './text'
import { resolveDocument } from './layout'
import { PAGE, PT_PER_MM, type TextRun } from './model'
import { intersects } from './collisions'
import { snap, targetsForPage } from '../editor/snapping'
import { canExport } from '../editor/review'
import { exportPdf } from './pdf'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const bytes = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
const measurer = createTextMeasurer(bytes)
const resolve = (id: string) => resolveDocument(getFixture(id), measurer)
const texts = (id: string) => resolve(id).pages.flatMap(p => p.primitives).filter((p): p is TextRun => p.kind === 'text')
const evidence: { fixture: string; pages: number; bytes: number; exportMs: number; maxBaselineDriftMm: number; textRuns: { text: string; pageIndex: number; x: number; baseline: number; width: number }[] }[] = []
afterAll(async () => {
  await mkdir('artifacts/rendering', { recursive: true })
  await writeFile('artifacts/rendering/metrics.json', JSON.stringify({ environment: { node: process.version, platform: process.platform, architecture: process.arch }, results: evidence }, null, 2))
})

describe('precise monetary calculations and schema', () => {
  it('rounds each fractional-cent line HALF_UP before summing', () => {
    const item = { id: 'x', description: 'Fraction', quantity: '1.005', rateMinor: '100' }
    expect(lineMinor(item).toString()).toBe('101')
    expect(money(totalMinor([item, item]))).toBe('$2.02')
    expect(money(new Decimal('100000000000001'))).toBe('$1000000000000.01')
  })
  it('rejects invalid ranges, duplicate IDs, orders and quantities', () => {
    const fixture = getFixture('single')
    expect(fixtureSchema.safeParse({ ...fixture, items: [{ ...fixture.items[0], quantity: 'NaN' }] }).success).toBe(false)
    expect(fixtureSchema.safeParse({ ...fixture, items: [fixture.items[0], fixture.items[0]] }).success).toBe(false)
    expect(fixtureSchema.safeParse({ ...fixture, sectionOrder: ['client', 'client', 'notes', 'payment'] }).success).toBe(false)
    expect(fixtureSchema.safeParse({ ...fixture, decorations: [{ ...fixture.decorations[0], x: Infinity }] }).success).toBe(false)
    expect(fixtureSchema.safeParse({ ...fixture, items: [] }).success).toBe(false)
  })
  it('rejects unsafe asset references and reports unsupported safe images', () => {
    expect(assetError({ id: 'a', mime: 'image/svg+xml', size: 5, source: 'https://remote' })).toContain('Invalid')
    expect(assetError({ id: 'a', mime: 'image/png', size: 5, source: 'local:a' })).toContain('not supported')
  })
})
describe('font measurement and deterministic wrapping', () => {
  it('exposes real font metrics and width', () => {
    expect(measurer.metrics.unitsPerEm).toBeGreaterThan(0)
    expect(measurer.metrics.ascent).toBeGreaterThan(0)
    expect(measurer.width('Invoice', 10)).toBeGreaterThan(0)
  })
  it('wraps words, explicit blank lines and long tokens deterministically', () => {
    const source = 'A considered invoice design\n\nSupercalifragilisticexpialidocious'
    const a = measurer.wrap(source, 15, 9)
    expect(a).toEqual(measurer.wrap(source, 15, 9))
    expect(a.some(l => l.text === '')).toBe(true)
    expect(a.every(l => l.width <= 15)).toBe(true)
    expect(a.map(l => l.text).join('').replaceAll(' ', '')).toBe(source.replaceAll(/\s/g, ''))
  })
  it('reports every distinct unsupported glyph and shaping condition', () => {
    expect(measurer.diagnostics('Invoice $ € café')).toEqual([])
    expect(measurer.diagnostics('漢漢🧾').map(d => d.codePoint)).toEqual(['U+6F22', 'U+1F9FE'])
    expect(measurer.diagnostics('a\u0301').some(d => d.reason === 'unsupported-shaping' || d.reason === 'missing-glyph')).toBe(true)
  })
})
describe('shared pagination', () => {
  it('keeps the representative invoice on one page', () => {
    expect(resolve('single').pages).toHaveLength(1)
  })
  for (const id of ['single', 'fifty', 'multiline', 'boundary']) it(`${id}: prints each row once with no clipping`, () => {
    const fixture = getFixture(id), document = resolve(id)
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    for (const item of fixture.items) {
      const amounts = document.pages.flatMap(p => p.primitives).filter(p => p.sourceId === `${item.id}:amount`)
      expect(amounts).toHaveLength(1)
    }
    for (const page of document.pages) {
      const flow = page.primitives.filter(p => p.kind === 'text' && !['header', 'invoice-number', 'dates', 'footer'].includes(p.sourceId))
      expect(flow.every(p => p.y + p.height <= 279.001)).toBe(true)
      if (page.sections.some(s => s.sectionId === 'items')) expect(page.primitives.some(p => p.sourceId === 'table-header')).toBe(true)
    }
    expect(document.pages.flatMap(p => p.sections).filter(s => s.sectionId === 'totals')).toHaveLength(1)
  })
  it('paginates 50 items and repeats headers', () => {
    expect(resolve('fifty').pages.length).toBeGreaterThan(1)
    expect(texts('fifty').filter(p => p.text === 'DESCRIPTION').length).toBeGreaterThan(1)
  })
  it('fits exact page boundary and moves next row to next page', () => {
    const fixture = getFixture('fifty')
    fixture.client = 'Client'
    // client starts 53 + line height 10 + gap 7 + header 11 = 81;
    // 22 × 9 mm rows end exactly at 279 mm.
    const exact: TextMeasurer = { ...measurer, lineHeight: size => size === 10 ? 10 : 4 }
    const document = resolveDocument(fixture, exact)
    expect(document.pages[0]!.primitives.find(p => p.sourceId === 'item-22:amount')?.y).toBe(272)
    expect(document.pages[1]!.primitives.some(p => p.sourceId === 'item-23:amount')).toBe(true)
  })
  it('is deterministic and does not mutate input', () => {
    const fixture = getFixture('multiline'), before = structuredClone(fixture)
    expect(resolveDocument(fixture, measurer)).toEqual(resolveDocument(fixture, measurer))
    expect(fixture).toEqual(before)
  })
  it('reports failures without dropping them silently and blocks PDF export', async () => {
    const document = resolve('failure')
    for (const code of ['missing-glyph', 'OVERSIZED_ROW', 'INVALID_ASSET', 'MISSING_ANCHOR', 'SAFE_MARGIN']) expect(document.diagnostics.some(d => d.code === code)).toBe(true)
    await expect(exportPdf(document, bytes, { revision: 0, acknowledgedRevision: 0 })).rejects.toThrow('Resolve')
  })
})
describe('anchors and collisions', () => {
  it('follows reordered section while page decoration remains fixed', () => {
    const fixture = getFixture('fifty')
    const original = resolveDocument(fixture, measurer)
    fixture.sectionOrder = ['client', 'notes', 'items', 'payment']
    const reordered = resolveDocument(fixture, measurer)
    const placement = (doc: typeof original, id: string) => doc.pages.flatMap(p => p.primitives.filter(x => x.sourceId === id).map(x => ({ x: x.x, y: x.y, page: p.index })))
    expect(placement(original, 'section-accent')).not.toEqual(placement(reordered, 'section-accent'))
    expect(placement(original, 'page-accent')).toEqual(placement(reordered, 'page-accent'))
    const notesPage = reordered.pages.find(p => p.sections.some(s => s.sectionId === 'notes'))!
    expect(notesPage.primitives.find(p => p.sourceId === 'section-accent')!.y).toBe(notesPage.sections.find(s => s.sectionId === 'notes')!.y)
  })
  it('supports first-page printable-relative anchors', () => {
    const fixture = getFixture('fifty')
    fixture.decorations = [{ ...fixture.decorations[0]!, anchor: { kind: 'page', scope: 'first', referenceBox: 'printable' } }]
    const shapes = resolveDocument(fixture, measurer).pages.flatMap(p => p.primitives).filter(p => p.sourceId === 'page-accent')
    expect(shapes).toHaveLength(1)
    expect(shapes[0]?.x).toBe(36)
  })
  it('identifies protected foreground overlap and margin warnings', () => {
    const document = resolve('critical')
    expect(document.diagnostics.some(d => d.code === 'PROTECTED_OVERLAP' && d.severity === 'critical')).toBe(true)
    expect(document.diagnostics.some(d => d.code === 'SAFE_MARGIN')).toBe(true)
  })
  it('does not count touching edges as overlap', () => {
    expect(intersects({ x: 0, y: 0, width: 2, height: 2 }, { x: 2, y: 0, width: 1, height: 1 })).toBe(false)
  })
  it('keeps protected background overlaps critical and reports decoration overlaps', () => {
    const fixture = getFixture('critical')
    fixture.decorations = fixture.decorations.map(d => ({ ...d, layer: 'background' }))
    fixture.decorations.push({ ...fixture.decorations[0]!, id: 'duplicate-accent' })
    const diagnostics = resolveDocument(fixture, measurer).diagnostics
    expect(diagnostics.some(d => d.code === 'PROTECTED_OVERLAP' && d.severity === 'critical')).toBe(true)
    expect(diagnostics.some(d => d.code === 'DECORATION_OVERLAP' && d.severity === 'info')).toBe(true)
  })
})
describe('snapping and export review', () => {
  const box = { x: 16, y: 30, width: 4, height: 4 }
  it('converts the 7 px threshold through zoom and supports bypass', () => {
    const targets = [{ axis: 'x' as const, value: 19, id: 'edge' }]
    expect(snap(box, targets, 2).box.x).toBe(17)
    expect(snap({ ...box, x: 10 }, targets, 4).box.x).toBe(10)
    expect(snap(box, targets, 2, true).box).toEqual(box)
  })
  it('breaks equal-distance ties by stable target ID', () => {
    const targets = [{ axis: 'y' as const, value: 29, id: 'a' }, { axis: 'y' as const, value: 35, id: 'z' }]
    expect(snap(box, targets, 2).guides[0]?.id).toBe('a')
    expect(snap(box, [...targets].reverse(), 2)).toEqual(snap(box, targets, 2))
    expect(targetsForPage(resolve('single').pages[0]!, 'page-accent').some(g => g.id.startsWith('notes'))).toBe(true)
  })
  it('requires critical acknowledgement and invalidates it after edits', () => {
    const document = resolve('critical')
    expect(canExport(document, { revision: 1, acknowledgedRevision: null })).toBe(false)
    expect(canExport(document, { revision: 1, acknowledgedRevision: 1 })).toBe(true)
    expect(canExport(document, { revision: 2, acknowledgedRevision: 1 })).toBe(false)
    expect(canExport(resolve('failure'), { revision: 1, acknowledgedRevision: 1 })).toBe(false)
    expect(canExport(resolve('single'), { revision: 1, acknowledgedRevision: null })).toBe(true)
  })
})
describe('real PDF adapter', () => {
  for (const fixture of fixtures.filter(f => f.id !== 'failure')) it(`${fixture.id}: preserves selectable text, pagination and A4 geometry`, async () => {
    const document = resolveDocument(fixture, measurer)
    const start = performance.now()
    const pdfBytes = await exportPdf(document, bytes, { revision: 1, acknowledgedRevision: 1 })
    const exportMs = performance.now() - start, byteLength = pdfBytes.length
    await mkdir('artifacts/rendering', { recursive: true })
    await writeFile(`artifacts/rendering/${fixture.id}.pdf`, pdfBytes)
    const pdf = await getDocument({ data: pdfBytes, useSystemFonts: false }).promise
    expect(pdf.numPages).toBe(document.pages.length)
    let maxDrift = 0
    for (let i = 0; i < pdf.numPages; i++) {
      const page = await pdf.getPage(i + 1)
      expect(page.view[2]).toBeCloseTo(PAGE.width * PT_PER_MM, 3)
      expect(page.view[3]).toBeCloseTo(PAGE.height * PT_PER_MM, 3)
      const extracted = await page.getTextContent({ disableNormalization: true })
      const content = extracted.items.filter(item => 'str' in item)
      for (const run of document.pages[i]!.primitives.filter((p): p is TextRun => p.kind === 'text' && !!p.text.trim())) {
        const match = content.find(item => item.str === run.text && Math.abs(item.transform[4] / PT_PER_MM - run.x) < .1 && Math.abs(PAGE.height - item.transform[5] / PT_PER_MM - run.baseline) < .1)
        expect(match, `Missing selectable run: ${run.text}`).toBeDefined()
        if (match) maxDrift = Math.max(maxDrift, Math.abs(match.transform[4] / PT_PER_MM - run.x), Math.abs(PAGE.height - match.transform[5] / PT_PER_MM - run.baseline))
      }
    }
    expect(maxDrift).toBeLessThan(0.5)
    evidence.push({ fixture: fixture.id, pages: pdf.numPages, bytes: byteLength, exportMs, maxBaselineDriftMm: maxDrift, textRuns: document.pages.flatMap(p => p.primitives.filter((r): r is TextRun => r.kind === 'text' && !!r.text).map(r => ({ text: r.text, pageIndex: p.index, x: r.x, baseline: r.baseline, width: r.width }))) })
    console.info(`${fixture.id}: ${pdf.numPages} pages, ${byteLength} bytes, export ${exportMs.toFixed(1)} ms, maximum PDF baseline drift ${maxDrift.toFixed(6)} mm`)
    await pdf.cleanup()
  })
})
