import { describe, expect, it } from 'vitest'
import { BUILT_IN_DESIGN, designSnapshotSchema } from '../invoice/design'
import { createInvoiceDraft } from '../invoice/draft'
import { invoiceDraftSchema } from '../invoice/model'
import { convertClassicV1, readDesignSnapshot } from './compatibility'
import { blankDesign, defaultSection } from './defaults'
import { templateRecordSchema, type DecorationDefinition, type TemplateRecord } from './model'
import { applyTemplate, duplicateDesign, starterDesign, templatePrivacyReview } from './snapshots'
import { anchorDisposition, canExportDesign, orderedDecorations, validateExportDesign, validateSaveableDesign } from './validation'
import type { DesignCommand, DesignHistoryEntry } from './commands'

const classic = () => convertClassicV1(BUILT_IN_DESIGN)
const content = { notes: '', paymentInstructions: '' }
const uuid = '00000000-0000-4000-8000-000000000001'
const template = (): TemplateRecord => ({ schemaVersion: 1, id: uuid, name: 'My design', revision: 1,
  createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', design: classic() })
const textDecoration = (): DecorationDefinition => ({
  id: 'literal', name: 'Brand text', kind: 'text', text: 'Private client reference',
  visible: true, locked: false, xMm: 1, yMm: 1,
  width: { mode: 'fixed', mm: 40 }, height: { mode: 'fixed', mm: 10 },
  anchor: { kind: 'page', scope: 'first', referenceBox: 'printable' },
  layer: 'foreground', zIndex: 0, typography: { ...classic().typography }, alignment: 'center',
})

describe('versioned design and Classic compatibility', () => {
  it('converts deterministically without mutating legacy input or sharing arrays', () => {
    const first = classic(), second = readDesignSnapshot(JSON.parse(JSON.stringify(BUILT_IN_DESIGN)))
    expect(first).toEqual(second)
    expect(first.sections).not.toBe(second.sections)
    expect(first.layoutPreset).toBe('forma-classic-v1')
    expect(first.page).toEqual({ size: 'A4', widthMm: 210, heightMm: 297, margins: { top: 18, right: 18, bottom: 18, left: 18 }, background: '#ffffff' })
    expect(first.sections.map(section => section.kind)).toEqual(['identity', 'dates', 'seller', 'client', 'items-totals', 'notes', 'payment'])
    expect(first.decorations).toEqual([
      { id: 'page-accent', name: 'Page accent', kind: 'rectangle', visible: true, locked: false, xMm: 18, yMm: 12,
        width: { mode: 'fixed', mm: 35 }, height: { mode: 'fixed', mm: 2 }, fill: '#a4aa9b', layer: 'background', zIndex: 0,
        anchor: { kind: 'page', scope: 'all', referenceBox: 'page' } },
      { id: 'section-accent', name: 'Notes accent', kind: 'rectangle', visible: true, locked: false, xMm: -5, yMm: 0,
        width: { mode: 'fixed', mm: 2 }, height: { mode: 'fixed', mm: 16 }, fill: '#a4aa9b', layer: 'foreground', zIndex: 0,
        anchor: { kind: 'section', sectionId: 'notes', fragment: 'first' } },
    ])
    first.sections[0]!.typography.color = '#000000'
    expect(second.sections[0]!.typography.color).toBe('#252525')
    expect(designSnapshotSchema.parse(BUILT_IN_DESIGN)).toEqual(BUILT_IN_DESIGN)
  })
  it.each([0, 3, '2', null])('rejects unknown version %j without guessing', schemaVersion => {
    expect(() => readDesignSnapshot({ ...classic(), schemaVersion })).toThrow()
  })
  it('leaves existing invoice validation strictly v1', () => {
    const draft = createInvoiceDraft({ id: uuid, invoiceNumber: 'FM-2026-0001', timestamp: '2026-12-02T00:00:00.000Z' }, '2026-12-02')
    expect(invoiceDraftSchema.safeParse(draft).success).toBe(true)
    expect(invoiceDraftSchema.safeParse({ ...draft, design: classic() }).success).toBe(false)
    expect(() => convertClassicV1({ ...BUILT_IN_DESIGN, marginMm: 20 })).toThrow()
  })
})

describe('saveable versus export-ready designs', () => {
  it('saves blank and incomplete designs; export lists all missing essentials', () => {
    const blank = blankDesign('blank-1')
    expect(validateSaveableDesign(blank).success).toBe(true)
    expect(templateRecordSchema.safeParse({ ...template(), design: blank }).success).toBe(true)
    expect(validateExportDesign(blank, content).issues.filter(issue => issue.code === 'REQUIRED_SECTION')).toHaveLength(5)
    blank.sections.push(defaultSection('client'))
    expect(validateSaveableDesign(blank).success).toBe(true)
    expect(validateExportDesign(blank, content).ok).toBe(false)
  })
  it.each(['identity', 'dates', 'seller', 'client', 'items-totals'] as const)('requires visible %s', kind => {
    const design = classic()
    design.sections.find(section => section.kind === kind)!.visible = false
    expect(validateSaveableDesign(design).success).toBe(true)
    expect(validateExportDesign(design, content).issues).toContainEqual(expect.objectContaining({ code: 'REQUIRED_SECTION', severity: 'error', sourceId: kind }))
  })
  it.each(['notes', 'payment'] as const)('requires revision acknowledgement for hidden populated %s', kind => {
    const design = classic()
    design.sections.find(section => section.kind === kind)!.visible = false
    const result = validateExportDesign(design, { notes: 'Retained notes', paymentInstructions: 'Retained bank details' })
    expect(result.ok).toBe(true)
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'HIDDEN_CONTENT', sourceId: kind, requiresAcknowledgement: true }))
    expect(canExportDesign(result, { revision: 4, acknowledgedRevision: null })).toBe(false)
    expect(canExportDesign(result, { revision: 4, acknowledgedRevision: 3 })).toBe(false)
    expect(canExportDesign(result, { revision: 4, acknowledgedRevision: 4 })).toBe(true)
    expect(canExportDesign(result, { revision: 5, acknowledgedRevision: 4 })).toBe(false)
    expect(validateExportDesign(design, content).issues.some(issue => issue.code === 'HIDDEN_CONTENT')).toBe(false)
  })
  it('warns when populated optional sections are absent, not only hidden', () => {
    const design = blankDesign('incomplete')
    expect(validateExportDesign(design, { notes: 'a', paymentInstructions: 'b' }).issues.filter(issue => issue.requiresAcknowledgement)).toHaveLength(2)
    expect(canExportDesign(validateExportDesign(design, content), { revision: 1, acknowledgedRevision: 1 })).toBe(false)
    expect(canExportDesign(validateExportDesign(classic(), content), { revision: 0, acknowledgedRevision: 0 })).toBe(false)
  })
  it('returns diagnostics for malformed input rather than reporting export readiness', () => {
    const result = validateExportDesign({ schemaVersion: 9 }, content)
    expect(result.ok).toBe(false)
    expect(result.issues.length).toBeGreaterThan(0)
    expect(result.issues.every(issue => issue.code === 'INVALID_DESIGN')).toBe(true)
  })
})

describe('geometry, styles, IDs and reference validation', () => {
  it.each([NaN, Infinity, -Infinity, -301, 301])('rejects invalid coordinate %s', xMm => {
    const design = classic(); design.decorations[0]!.xMm = xMm
    expect(validateSaveableDesign(design).success).toBe(false)
  })
  it.each([
    { schemaVersion: 3 }, { layoutPreset: 'unknown' }, { unsupported: true },
    { page: { ...classic().page, size: 'Letter' } },
    { page: { ...classic().page, widthMm: 211 } },
    { typography: { ...classic().typography, fontId: 'remote-font' } },
    { typography: { ...classic().typography, fontSizePt: 0 } },
    { typography: { ...classic().typography, color: 'url(https://example.com)' } },
    { table: { ...classic().table, descriptionFraction: 0.8, quantityFraction: 0.25 } },
    { table: { ...classic().table, repeatHeader: false } },
  ])('rejects unsupported settings %j', patch => {
    expect(validateSaveableDesign({ ...classic(), ...patch }).success).toBe(false)
  })
  it('rejects invalid margin, spacing, alignment, stroke and dimension values', () => {
    const design = classic()
    expect(validateSaveableDesign({ ...design, page: { ...design.page, margins: { ...design.page.margins, top: -1 } } }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, sections: [{ ...design.sections[0], alignment: 'justify' }] }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, sections: [{ ...design.sections[0], spacing: { beforeMm: 0, afterMm: 41, insetMm: 0 } }] }).success).toBe(false)
    const divider = { ...design.decorations[0], kind: 'divider', fill: undefined, color: '#252525', thicknessMm: 0, orientation: 'horizontal' }
    expect(validateSaveableDesign({ ...design, decorations: [divider] }).success).toBe(false)
    for (const width of [{ mode: 'fixed', mm: 0 }, { mode: 'fixed', mm: 301 }, { mode: 'reference', ratio: Infinity, insetMm: 0 }, { mode: 'expression', expression: 'evil()' }]) {
      expect(validateSaveableDesign({ ...design, decorations: [{ ...design.decorations[0], width }] }).success).toBe(false)
    }
  })
  it('rejects duplicate/cross-kind IDs, duplicate section kinds, invalid references and payment ordering', () => {
    const design = classic()
    for (const sections of [[...design.sections, design.sections[0]], design.sections.map(section => ({ ...section, id: 'same' })), [...design.sections].reverse()]) {
      expect(validateSaveableDesign({ ...design, sections }).success).toBe(false)
    }
    expect(validateSaveableDesign({ ...design, decorations: [design.decorations[0], design.decorations[0]] }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, decorations: [{ ...design.decorations[0], id: 'client' }] }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, sections: design.sections.filter(section => section.kind !== 'notes') }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, sections: [{ ...defaultSection('client'), id: '<script>' }] }).success).toBe(false)
    expect(validateSaveableDesign({ ...design, decorations: Array.from({ length: 51 }, (_, index) => ({ ...design.decorations[0], id: `d-${index}` })) }).success).toBe(false)
  })
  it('supports opt-in dynamic dimensions while preserving fixed Classic sizes', () => {
    const design = classic()
    design.decorations[1]!.height = { mode: 'reference', ratio: 1, insetMm: 0 }
    design.decorations[0]!.width = { mode: 'reference', ratio: 0.5, insetMm: 2 }
    expect(validateSaveableDesign(design).success).toBe(true)
    expect(classic().decorations[1]!.height).toEqual({ mode: 'fixed', mm: 16 })
    expect(design.sections).toEqual(classic().sections)
  })
  it('accepts bounded text/divider styling and rejects speculative graphics properties', () => {
    const design = classic(), rectangle = design.decorations[0]!
    if (rectangle.kind !== 'rectangle') throw new Error('Classic accent must be a rectangle.')
    const { fill: _fill, kind: _kind, ...base } = rectangle
    void _fill; void _kind
    const divider = { ...base, id: 'divider', kind: 'divider', color: '#123ABC', thicknessMm: 0.5, orientation: 'vertical' }
    expect(validateSaveableDesign({ ...design, decorations: [divider, textDecoration()] }).success).toBe(true)
    for (const patch of [{ rotation: 181 }, { opacity: 1.01 }, { kind: 'image', source: 'https://example.com/logo.png' }]) {
      expect(validateSaveableDesign({ ...design, decorations: [{ ...design.decorations[0], ...patch }] }).success).toBe(false)
    }
    for (const width of [{ mode: 'reference', ratio: 0, insetMm: 0 }, { mode: 'reference', ratio: 1.01, insetMm: 0 }, { mode: 'reference', ratio: 1, insetMm: -1 }]) {
      expect(validateSaveableDesign({ ...design, decorations: [{ ...design.decorations[0], width }] }).success).toBe(false)
    }
  })
  it('keeps hidden section references saveable and diagnoses their absent placement', () => {
    const design = classic()
    design.sections.find(section => section.kind === 'notes')!.visible = false
    expect(validateSaveableDesign(design).success).toBe(true)
    expect(validateExportDesign(design, content).issues).toContainEqual(expect.objectContaining({ code: 'MISSING_ANCHOR', sourceId: 'section-accent' }))
    expect(anchorDisposition(design.decorations[1]!, design.sections.filter(section => section.visible).map(section => section.id)).visible).toBe(false)
  })
  it('hides missing resolved anchors without changing to an unrelated section', () => {
    const decoration = classic().decorations[1]!
    expect(anchorDisposition(decoration, ['client'])).toMatchObject({ visible: false, issue: { code: 'MISSING_ANCHOR', sourceId: 'section-accent' } })
    expect(anchorDisposition(decoration, ['notes'])).toEqual({ visible: true })
    expect(anchorDisposition({ ...decoration, visible: false }, [])).toEqual({ visible: false })
    expect(anchorDisposition(classic().decorations[0]!, [])).toEqual({ visible: true })
  })
  it('sorts layers and equal z-indices by stable codepoint ID without mutating insertion order', () => {
    const design = classic(), shape = design.decorations[0]!
    design.decorations = [{ ...shape, id: 'b' }, { ...shape, id: 'a' }, { ...shape, id: 'z', layer: 'foreground' }]
    expect(orderedDecorations(design).map(value => value.id)).toEqual(['a', 'b', 'z'])
    expect(design.decorations.map(value => value.id)).toEqual(['b', 'a', 'z'])
  })
})

describe('independent design snapshots and privacy', () => {
  it('applies and duplicates deeply detached snapshots without invoice data', () => {
    const source = template(), a = applyTemplate(source, 'invoice-a'), b = applyTemplate(source, 'invoice-b')
    const duplicate = duplicateDesign(a, 'invoice-copy')
    source.design.sections[0]!.typography.color = '#ffffff'
    a.decorations[0]!.width = { mode: 'fixed', mm: 99 }
    a.page.margins.left = 20
    expect(b.sections[0]!.typography.color).toBe('#252525')
    expect(duplicate.page.margins.left).toBe(18)
    expect(b.decorations[0]!.width).toEqual({ mode: 'fixed', mm: 35 })
    expect(() => duplicateDesign(a, a.id)).toThrow()
    expect(() => applyTemplate({ ...source, revision: 0 }, 'another')).toThrow()
    expect(templateRecordSchema.safeParse({ ...template(), seller: { name: 'Private' } }).success).toBe(false)
    expect(templateRecordSchema.safeParse({ ...template(), design: { ...classic(), invoiceNumber: 'Private' } }).success).toBe(false)
  })
  it('offers independent Classic/Blank starters', () => {
    const a = starterDesign('forma-classic', 'starter-a'), b = starterDesign('forma-classic', 'starter-b')
    a.sections.pop()
    expect(b.sections).toHaveLength(7)
    expect(starterDesign('blank', 'blank').sections).toEqual([])
  })
  it('reports literal decorative text including hidden literals for privacy review', () => {
    const design = classic(); design.decorations.push(textDecoration())
    expect(templatePrivacyReview(design)).toEqual([{ decorationId: 'literal', text: 'Private client reference' }])
    design.decorations.at(-1)!.visible = false
    expect(templatePrivacyReview(design)).toHaveLength(1)
    expect(design.decorations.at(-1)).toMatchObject({ text: 'Private client reference' })
  })
  it.each([{ revision: -1 }, { revision: 1.1 }, { id: 'bad' }, { name: ' ' }, { updatedAt: '2025-01-01T00:00:00.000Z' }, { schemaVersion: 2 }])('rejects invalid template envelope %j', patch => {
    expect(templateRecordSchema.safeParse({ ...template(), ...patch }).success).toBe(false)
  })
  it('defines value-only commands and bounded history without implementing a state engine', () => {
    const before = classic(), after = duplicateDesign(before, 'replacement')
    const command: DesignCommand = { kind: 'replace-design', design: after }
    const entry: DesignHistoryEntry = { label: 'Apply template', before, after: command.design }
    expect(entry.before.id).not.toBe(entry.after.id)
    expect('revision' in command).toBe(false)
  })
})
