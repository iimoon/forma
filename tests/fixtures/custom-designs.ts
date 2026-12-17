import { BUILT_IN_DESIGN } from '../../src/domain/invoice/design'
import { convertClassicV1 } from '../../src/domain/template/compatibility'
import type { DesignSnapshotV2 } from '../../src/domain/template/model'

export function customizedDesign(): DesignSnapshotV2 {
  const design = convertClassicV1(BUILT_IN_DESIGN)
  design.id = 'custom-editorial'
  design.layoutPreset = 'flow-v2'
  design.page.margins = { top: 20, left: 22, right: 22, bottom: 18 }
  design.page.background = '#faf9f5'
  design.table = { ...design.table, descriptionFraction: 0.58, quantityFraction: 0.15, totalFontSizePt: 20,
    minimumRowHeightMm: 10, headerFill: '#e4ebed', ruleColor: '#abb9bb', ruleThicknessMm: 0.3 }
  design.sections = ['identity', 'dates', 'client', 'seller', 'items-totals', 'notes', 'payment'].map(kind => design.sections.find(section => section.kind === kind)!)
  for (const section of design.sections) {
    section.typography.color = '#223344'
    section.spacing.afterMm = 8
    if (section.kind === 'identity') section.typography.fontSizePt = 18
    if (section.kind === 'client') { section.alignment = 'center'; section.typography.fontSizePt = 11 }
    if (section.kind === 'notes') { section.typography.fontSizePt = 10; section.typography.lineHeight = 1.25 }
  }
  design.decorations = [
    { id: 'divider', name: 'Top divider', kind: 'divider', visible: true, locked: false, xMm: 0, yMm: -8,
      width: { mode: 'reference', ratio: 1, insetMm: 0 }, height: { mode: 'fixed', mm: 1 },
      color: '#7a8e9b', thicknessMm: 0.5, orientation: 'horizontal', layer: 'background', zIndex: 0,
      anchor: { kind: 'page', scope: 'all', referenceBox: 'printable' } },
    { id: 'notes-rule', name: 'Notes rule', kind: 'rectangle', visible: true, locked: false, xMm: -3, yMm: 0,
      width: { mode: 'fixed', mm: 0.8 }, height: { mode: 'reference', ratio: 1, insetMm: 0 },
      fill: '#7a8e9b', layer: 'foreground', zIndex: 0, anchor: { kind: 'section', sectionId: 'notes', fragment: 'first' } },
    { id: 'brand-text', name: 'Brand text', kind: 'text', text: 'Made with care. Thank you.', visible: true, locked: false,
      xMm: 0, yMm: 240, width: { mode: 'fixed', mm: 150 }, height: { mode: 'fixed', mm: 10 },
      typography: { fontId: 'noto-sans-latin-regular', fontSizePt: 8, lineHeight: 1, color: '#526977' }, alignment: 'start',
      layer: 'background', zIndex: 1, anchor: { kind: 'page', scope: 'first', referenceBox: 'page' } },
  ]
  return design
}
