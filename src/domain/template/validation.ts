import { designSnapshotV2Schema, type DesignSnapshotV2, type DecorationDefinition, type SectionDefinition } from './model'

export type DesignIssue = Readonly<{
  code: 'INVALID_DESIGN' | 'REQUIRED_SECTION' | 'HIDDEN_CONTENT' | 'MISSING_ANCHOR';
  severity: 'error' | 'warning'; sourceId: string; message: string; requiresAcknowledgement: boolean
}>
export const validateSaveableDesign = (input: unknown) => designSnapshotV2Schema.safeParse(input)

// Content presence is supplied explicitly; no customer data enters template data.
// This gate checks design completeness, not content/financial/glyph/layout validity.
export function validateExportDesign(input: unknown, content: Readonly<{ notes: string; paymentInstructions: string }>): {
  ok: boolean; design?: DesignSnapshotV2; issues: readonly DesignIssue[]
} {
  const parsed = validateSaveableDesign(input)
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map(issue => ({ code: 'INVALID_DESIGN', severity: 'error', sourceId: issue.path.join('.'), message: issue.message, requiresAcknowledgement: false })) }
  const design = parsed.data, issues: DesignIssue[] = []
  const printed = (kind: SectionDefinition['kind']) => design.sections.some(section => section.kind === kind && section.visible && !(section.typography.color.length===9&&section.typography.color.endsWith('00')))
  for (const kind of ['identity', 'dates', 'seller', 'client', 'items-totals'] as const) {
    if (!printed(kind)) issues.push({ code: 'REQUIRED_SECTION', severity: 'error', sourceId: kind, message: `Printable ${kind} section is required.`, requiresAcknowledgement: false })
  }
  for (const [kind, text] of [['notes', content.notes], ['payment', content.paymentInstructions]] as const) {
    if (text.trim() && !printed(kind)) issues.push({ code: 'HIDDEN_CONTENT', severity: 'warning', sourceId: kind, message: `Populated ${kind} content will not be printed. Explicit acknowledgement is required for this revision.`, requiresAcknowledgement: true })
  }
  for (const decoration of design.decorations) {
    const anchor = decoration.anchor
    if (decoration.visible && anchor.kind === 'section' && !design.sections.some(section => section.id === anchor.sectionId && section.visible)) {
      issues.push({ code: 'MISSING_ANCHOR', severity: 'warning', sourceId: decoration.id, message: 'Anchor section is hidden. Decoration must remain hidden unless its anchor resolves.', requiresAcknowledgement: false })
    }
  }
  return { ok: !issues.some(issue => issue.severity === 'error'), design, issues }
}

// Render-time missing fragments (e.g. empty optional payment) cannot be inferred
// from a valid section reference. This pure contract tells 3B how to handle them.
export function anchorDisposition(decoration: DecorationDefinition, resolvedSectionIds: readonly string[]):
  { visible: boolean; issue?: DesignIssue } {
  if (!decoration.visible) return { visible: false }
  if (decoration.anchor.kind === 'page' || resolvedSectionIds.includes(decoration.anchor.sectionId)) return { visible: true }
  return { visible: false, issue: { code: 'MISSING_ANCHOR', severity: 'warning', sourceId: decoration.id, message: 'Anchor fragment is absent. Decoration hidden; reassign or remove it.', requiresAcknowledgement: false } }
}

export function canExportDesign(result: ReturnType<typeof validateExportDesign>, review: Readonly<{
  revision: number; acknowledgedRevision: number | null
}>): boolean {
  return Number.isSafeInteger(review.revision) && review.revision >= 1 && result.ok &&
    (!result.issues.some(issue => issue.requiresAcknowledgement) || review.acknowledgedRevision === review.revision)
}

// Deterministic order within each printed band, independent of insertion order.
export function orderedDecorations(design: DesignSnapshotV2): DecorationDefinition[] {
  return [...design.decorations].sort((a, b) => {
    const band = (value: DecorationDefinition) => value.layer === 'background' ? 0 : 1
    return band(a) - band(b) || a.zIndex - b.zIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  })
}
