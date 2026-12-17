import type { SectionDefinition,DesignSnapshotV2 } from '../domain/template/model'
import {orderedSections} from '../domain/template/layout-mode'
import type { DocumentInput } from './input'
import type { TextMeasurer } from './text'

export function flowSections(input: DocumentInput): SectionDefinition[] {
  if (input.design) return orderedSections(input.design)
  const section = (kind: SectionDefinition['kind'], id: string, fontSizePt: number): SectionDefinition => ({
    kind, id, visible: true, alignment: 'start',
    typography: { fontId: 'noto-sans-latin-regular', fontSizePt, lineHeight: 1, color: '#252525' },
    spacing: { beforeMm: 0, afterMm: 7, insetMm: 0 },
  })
  return [
    ...(input.invoice ? [section('identity', 'invoice-number', 10), section('dates', 'dates', 8), section('seller', 'seller', 10)] : []),
    ...input.sectionOrder.map(id => section(id === 'items' ? 'items-totals' : id, id, id === 'notes' || id === 'payment' ? 9 : 10)),
  ]
}

export function pageFlowTop(design:DesignSnapshotV2|undefined,measurer:TextMeasurer){
  const top=design?.page.margins.top??18
  if(design&&design.layoutPreset!=='forma-classic-v1')return top
  const scale=(design?.typography.fontSizePt??10)/10,lineHeight=design?.typography.lineHeight??1
  const titleOffset=Math.max(10,2+measurer.lineHeight(9*scale)*lineHeight+3)
  return top+35+(titleOffset-10)+Math.max(0,measurer.lineHeight(25*scale)*lineHeight-measurer.lineHeight(25))
}

// Compatibility values describe the existing table, not another layout path.
// Default fractions in the Classic preset map to its exact 114/33 mm columns;
// changed fractions use the requested proportions of the current printable width.
export function tableMetrics(input: DocumentInput, width: number, section: SectionDefinition, measurer: TextMeasurer) {
  const table = input.design?.table, classic = !input.design || input.design.layoutPreset === 'forma-classic-v1'
  const padding = table?.cellPaddingMm ?? 3, lineHeight = section.typography.lineHeight
  const bodySize = table?.bodyFontSizePt ?? 9, headerSize = table?.headerFontSizePt ?? 8
  const totalSize = table?.totalFontSizePt ?? 18
  const compatiblePadding = classic && padding === 3
  const headerTextTop = compatiblePadding ? 2 : padding
  const headerHeight = Math.max(compatiblePadding ? 9 : 0, headerTextTop + measurer.lineHeight(headerSize) * lineHeight + (compatiblePadding ? 2 : padding))
  return {
    padding, bodySize, headerSize, totalSize, lineHeight,
    headerTextTop, headerHeight, headerAdvance: headerHeight + (classic ? 2 : 0),
    rowTextTop: compatiblePadding ? 2 : padding, rowExtra: compatiblePadding ? 5 : padding * 2,
    minimumRow: table?.minimumRowHeightMm ?? 9,
    descriptionCell: classic && (!table || table.descriptionFraction === 0.65) ? width / 174 * 114 : width * table!.descriptionFraction,
    quantityCell: classic && (!table || table.quantityFraction === 0.18) ? width / 174 * 33 : width * table!.quantityFraction,
    headerFill: table?.headerFill ?? '#edf0e9', ruleColor: table?.ruleColor ?? '#e5e5df', ruleThickness: table?.ruleThicknessMm ?? 0.2,
  }
}
