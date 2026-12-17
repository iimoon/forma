import { blankDesign, defaultSection } from './defaults'
import type { LegacyStarterId } from './starter-catalog'
import { designSnapshotV2Schema, type DecorationDefinition, type SectionDefinition, type StructuredFrame } from './model'

type NewStarter = Exclude<LegacyStarterId, 'forma-classic' | 'editorial'>
type Style = SectionDefinition['typography']
const sectionKinds = ['identity', 'dates', 'seller', 'client', 'items-totals', 'notes', 'payment'] as const

function band(id: string, name: string, xMm: number, yMm: number, width: number, height: number, fill: string, scope: 'first' | 'all' = 'first'): DecorationDefinition {
  return { id, name, xMm, yMm, kind: 'rectangle', visible: true, locked: false, layer: 'background', zIndex: 0,
    width: { mode: 'fixed', mm: width }, height: { mode: 'fixed', mm: height }, fill,
    anchor: { kind: 'page', scope, referenceBox: 'page' } }
}

export function curatedStarter(kind: NewStarter, id: string) {
  const design = blankDesign(id)
  const sections = Object.fromEntries(sectionKinds.map(kind => [kind, defaultSection(kind)])) as Record<typeof sectionKinds[number], SectionDefinition>
  const { identity, dates, seller, client, notes, payment } = sections
  const items = sections['items-totals']
  design.sections = sectionKinds.map(kind => sections[kind])
  design.table.totalLabelAlignment = 'end'
  const titles = (fontId: Style['fontId'], fontSizePt: number, color: string, alignment: SectionDefinition['alignment'] = 'start') => {
    identity.typography = { ...identity.typography, fontId, fontSizePt, color }
    identity.alignment = alignment
  }
  switch (kind) {
    case 'ledger':
      design.page.margins = { top: 18, right: 14, bottom: 16, left: 14 }
      titles('noto-sans-latin-semibold', 17, '#1e2e36')
      design.sections.forEach(section => { section.spacing.afterMm = 3; if (section !== identity) section.typography.color = '#26383f' })
      design.table = { ...design.table, descriptionFraction: .58, quantityFraction: .17, bodyFontSizePt: 8, cellPaddingMm: 1.5,
        minimumRowHeightMm: 5, totalFontSizePt: 15, headerFill: '#e8eff1', ruleColor: '#cad6db' }
      design.decorations = [band('ledger-rule', 'Ledger rule', 14, 13, 182, .35, '#53717c', 'all')]
      break
    case 'field-service':
      design.page.margins = { top: 27, right: 20, bottom: 20, left: 27 }
      titles('noto-sans-latin-bold', 20, '#45281e')
      design.sections = [identity, seller, dates, client, items, notes, payment]
      seller.spacing.afterMm = 4; dates.spacing.afterMm = 10
      dates.typography.fontId = 'noto-sans-latin-semibold'
      design.table = { ...design.table, headerFill: '#f3e6dd', ruleColor: '#ded0c8', minimumRowHeightMm: 10 }
      design.decorations = [band('service-spine', 'Margin stripe', 12, 15, 2, 267, '#bb633b', 'all'), band('service-tab', 'Masthead tab', 27, 18, 32, 2, '#bb633b')]
      break
    case 'atelier': {
      design.page.margins = { top: 20, right: 20, bottom: 20, left: 20 }
      titles('lora-latin-italic', 26, '#343328')
      dates.alignment = 'end'; dates.typography.fontId = 'noto-sans-latin-semibold'
      notes.typography.fontId = 'lora-latin-italic'
      design.table = { ...design.table, descriptionFraction: .61, quantityFraction: .16, headerFill: '#edf0e3', ruleColor: '#d6dbcc', totalFontSizePt: 18 }
      const frame = (xMm: number, yMm: number, widthMm: number, after?: string): StructuredFrame => ({
        anchor: after ? { kind: 'after', sectionId: after } : { kind: 'page', index: 0 },
        xMm, yMm, widthMm, continuation: { topMm: 20, bottomMm: 277 },
      })
      design.layout = { version: 1, mode: 'freeform', frames: {
        identity: frame(20, 24, 108), dates: frame(134, 26, 56), seller: frame(20, 8, 76, 'identity'), client: frame(112, 3, 78, 'seller'),
        items: frame(33, 13, 157, 'client'), notes: frame(33, 8, 157, 'items:totals'), payment: frame(33, 4, 157, 'notes'),
      }, totals: { xMm: 53, gapMm: 4, widthMm: 104, alignment: 'end' } }
      design.decorations = [band('atelier-rule', 'Studio rule', 20, 17, 170, .35, '#737e56', 'all')]
      break
    }
    case 'retainer':
      design.page.margins = { top: 28, right: 30, bottom: 24, left: 30 }
      titles('lora-latin-bold', 24, '#314d45', 'center')
      dates.alignment = 'center'; dates.spacing.afterMm = 11
      seller.alignment = 'center'; seller.spacing.afterMm = 4
      client.alignment = 'center'; client.spacing.afterMm = 12
      notes.typography.fontId = 'lora-latin-regular'; notes.alignment = 'center'
      payment.alignment = 'center'
      design.table = { ...design.table, descriptionFraction: .58, quantityFraction: .16, headerFill: '#eff5f2', ruleColor: '#d3e0da', totalLabelAlignment: 'center', totalFontSizePt: 17 }
      design.decorations = [band('retainer-top', 'Centered rule', 95, 19, 20, .6, '#5e8378'), band('retainer-footer', 'Footer rule', 30, 280, 150, .25, '#86a79b', 'all')]
      break
    case 'statement':
      design.page.margins = { top: 29, right: 18, bottom: 20, left: 18 }
      titles('noto-sans-latin-bold-italic', 31, '#1d2850', 'end')
      dates.alignment = 'end'; dates.spacing.afterMm = 11
      design.sections = [identity, dates, client, seller, items, notes, payment]
      seller.spacing.insetMm = 6; client.spacing.insetMm = 6; items.spacing.beforeMm = 4
      design.table = { ...design.table, descriptionFraction: .60, quantityFraction: .15, headerFill: '#e6eaf5', ruleColor: '#cbd3e9', totalFontSizePt: 25, minimumRowHeightMm: 11 }
      design.decorations = [band('statement-rail', 'Top band', 0, 0, 210, 9, '#243362', 'all'), band('statement-mark', 'Heading rule', 151, 19, 41, 1.1, '#40599c')]
      break
    default:
      throw new RangeError('Unknown starter design.')
  }
  return designSnapshotV2Schema.parse(design)
}
