import type { ResolvedDocument } from '../document/model'
export type ExportReview = { revision: number; acknowledgedRevision: number | null; documentKey?: string; acknowledgedDocumentKey?: string }
export function canExport(document: ResolvedDocument, review: ExportReview): boolean {
  return (!document.invoice || document.invoice.revision === review.revision) && (!document.exportKey || document.exportKey === review.documentKey) &&
    document.pages.length > 0 && !document.diagnostics.some(d => d.severity === 'error') &&
    (!document.diagnostics.some(d => d.severity === 'critical' || d.requiresAcknowledgement) ||
      (review.acknowledgedRevision === review.revision && (!document.exportKey || review.acknowledgedDocumentKey === document.exportKey)))
}
