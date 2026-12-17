import { designSnapshotV2Schema, stableIdSchema, templateRecordSchema, type DesignSnapshotV2 } from './model'
import { BUILT_IN_DESIGN } from '../invoice/design'
import { convertClassicV1 } from './compatibility'
import { blankDesign, type StarterDesignId } from './defaults'
import { curatedStarter } from './starter-designs'
import { approvedStarter } from './approved-starters'

export function starterDesign(kind: StarterDesignId, id: string): DesignSnapshotV2 {
  if (kind === 'folio' || kind === 'obsidian' || kind === 'cobalt' || kind === 'maison' || kind === 'signal' || kind === 'moss' || kind === 'grid' || kind === 'mono') return approvedStarter(kind, id)
  if (kind === 'blank') { const design = blankDesign(id); design.table.totalLabelAlignment = 'end'; return design }
  if (kind === 'forma-classic') { const design = convertClassicV1(BUILT_IN_DESIGN); design.id = id; design.table.totalLabelAlignment = 'end'; return designSnapshotV2Schema.parse(design) }
  if (kind === 'editorial') {
    const design = convertClassicV1(BUILT_IN_DESIGN)
    design.id = id; design.layoutPreset = 'flow-v2'
    design.page.margins = { top: 22, left: 22, right: 22, bottom: 22 }
    design.table.descriptionFraction = 0.58; design.table.quantityFraction = 0.16
    design.table.totalLabelAlignment = 'end'
    design.sections.find(section => section.kind === 'identity')!.typography.fontSizePt = 22
    design.sections.find(section => section.kind === 'client')!.alignment = 'end'
    design.decorations[0]!.anchor = { kind: 'page', scope: 'all', referenceBox: 'printable' }
    design.decorations[0]!.xMm = 0; design.decorations[0]!.yMm = -8
    design.decorations[0]!.width = { mode: 'reference', ratio: 1, insetMm: 0 }
    design.decorations[0]!.height = { mode: 'fixed', mm: 0.5 }
    design.decorations[1]!.width = { mode: 'fixed', mm: 0.8 }
    design.decorations[1]!.height = { mode: 'reference', ratio: 1, insetMm: 0 }
    return designSnapshotV2Schema.parse(design)
  }
  return curatedStarter(kind, id)
}

// Parse makes a detached value; no nested mutable state is shared with the caller.
// These functions deliberately do not modify an InvoiceDraft or storage revision.
export function duplicateDesign(input: unknown, newId: string): DesignSnapshotV2 {
  const source = designSnapshotV2Schema.parse(input)
  stableIdSchema.parse(newId)
  if (source.id === newId) throw new RangeError('Duplicated designs require an independent design ID.')
  return designSnapshotV2Schema.parse({ ...source, id: newId })
}
export function applyTemplate(input: unknown, invoiceDesignId: string): DesignSnapshotV2 {
  const template = templateRecordSchema.parse(input)
  if (template.revision < 1) throw new RangeError('Apply a committed template revision.')
  return duplicateDesign(template.design, invoiceDesignId)
}

// Template sharing must review all literals. A logo/brand wordmark may be
// legitimate; we cannot classify text as private by heuristics or auto-redact it.
export function templatePrivacyReview(input: unknown): readonly { decorationId: string; text: string }[] {
  return designSnapshotV2Schema.parse(input).decorations.flatMap(decoration =>
    decoration.kind === 'text' && decoration.text.trim() ? [{ decorationId: decoration.id, text: decoration.text }] : [])
}
