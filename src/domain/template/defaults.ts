import { designSnapshotV2Schema, type DesignSnapshotV2, type SectionDefinition } from './model'
import type { CatalogStarterId } from './starter-catalog'

export const DEFAULT_TYPOGRAPHY = Object.freeze({ fontId: 'noto-sans-latin-regular' as const, fontSizePt: 10, lineHeight: 1, color: '#252525' })
export function defaultSection(kind: SectionDefinition['kind']): SectionDefinition {
  return {
    id: kind === 'items-totals' ? 'items' : kind, kind, visible: true, alignment: 'start',
    typography: { ...DEFAULT_TYPOGRAPHY, fontSizePt: kind === 'dates' ? 8 : kind === 'notes' || kind === 'payment' ? 9 : 10 },
    spacing: { beforeMm: 0, afterMm: 7, insetMm: 0 },
  }
}
export function blankDesign(id: string): DesignSnapshotV2 {
  return designSnapshotV2Schema.parse({
    schemaVersion: 2, id, layoutPreset: 'flow-v2',
    page: { size: 'A4', widthMm: 210, heightMm: 297, margins: { top: 18, right: 18, bottom: 18, left: 18 }, background: '#ffffff' },
    typography: { ...DEFAULT_TYPOGRAPHY },
    table: {
      descriptionFraction: 0.65, quantityFraction: 0.18, headerFontSizePt: 8, bodyFontSizePt: 9, totalFontSizePt: 18,
      cellPaddingMm: 3, minimumRowHeightMm: 9, headerFill: '#edf0e9', ruleColor: '#e5e5df', ruleThicknessMm: 0.2,
      amountAlignment: 'end', repeatHeader: true,
    },
    sections: [], decorations: [],
  })
}

export type StarterDesignId = CatalogStarterId | 'blank'
