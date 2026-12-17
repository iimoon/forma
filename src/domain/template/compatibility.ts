import { designSnapshotSchema } from '../invoice/design'
import { blankDesign, defaultSection } from './defaults'
import { designSnapshotV2Schema, type DesignSnapshotV2 } from './model'

export function convertClassicV1(input: unknown): DesignSnapshotV2 {
  const legacy = designSnapshotSchema.parse(input)
  const design = blankDesign(legacy.id)
  return designSnapshotV2Schema.parse({
    ...design, layoutPreset: 'forma-classic-v1',
    sections: [defaultSection('identity'), defaultSection('dates'), defaultSection('seller'),
      ...legacy.sectionOrder.map(kind => defaultSection(kind === 'items' ? 'items-totals' : kind))],
    decorations: [
      { id: 'page-accent', name: 'Page accent', kind: 'rectangle', visible: true, locked: false,
        xMm: 18, yMm: 12, width: { mode: 'fixed', mm: 35 }, height: { mode: 'fixed', mm: 2 },
        fill: '#a4aa9b', layer: 'background', zIndex: 0, anchor: { kind: 'page', scope: 'all', referenceBox: 'page' } },
      { id: 'section-accent', name: 'Notes accent', kind: 'rectangle', visible: true, locked: false,
        xMm: -5, yMm: 0, width: { mode: 'fixed', mm: 2 }, height: { mode: 'fixed', mm: 16 },
        fill: '#a4aa9b', layer: 'foreground', zIndex: 0, anchor: { kind: 'section', sectionId: 'notes', fragment: 'first' } },
    ],
  })
}

// Dispatch by explicit version. Never guess a future schema or coerce its fields.
export function readDesignSnapshot(input: unknown): DesignSnapshotV2 {
  if (typeof input === 'object' && input !== null && 'schemaVersion' in input && input.schemaVersion === 1) return convertClassicV1(input)
  return designSnapshotV2Schema.parse(input)
}
