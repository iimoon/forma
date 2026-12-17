import type { InvoiceDraft } from './model'

export const MAX_RECOVERY_CHECKPOINTS_PER_INVOICE = 1
export type PersistenceFailure = Readonly<{
  code: 'unavailable' | 'quota' | 'blocked' | 'migration' | 'invalid-record' | 'storage';
  message: string
}>
export type RevisionConflict = Readonly<{ status: 'conflict'; expectedRevision: number; actualRevision: number | null }>
export type WriteResult =
  | Readonly<{ status: 'committed'; draft: InvoiceDraft }>
  | RevisionConflict
  | Readonly<{ status: 'failed'; failure: PersistenceFailure }>
export type RecoveryCheckpoint = Readonly<{
  invoiceId: string; revision: number; savedAt: string; draft: InvoiceDraft
}>

export type AutosaveState =
  | Readonly<{ status: 'editing'; editVersion: number }>
  | Readonly<{ status: 'saving'; editVersion: number; expectedRevision: number }>
  | Readonly<{ status: 'saved'; editVersion: number; revision: number; savedAt: string }>
  | Readonly<{ status: 'failed'; editVersion: number; failure: PersistenceFailure }>
  | Readonly<{ status: 'conflict'; editVersion: number; expectedRevision: number; actualRevision: number | null }>

// Contract only; no storage, timers or autosave implementation in Phase 2A.
// Phase 2B must validate every boundary and resolve committed/deleted only AFTER
// transaction completion. create/duplicate allocate the number in that same
// transaction; save updates an existing record using compare-and-swap revision.
// Each successful save retains at most one previous committed checkpoint in the
// transaction. Delete removes checkpoints and cannot be undone by a late save.
export interface InvoiceRepository {
  getExportContext(id: string, expectedRevision: number): Promise<
    | { status: 'ready'; draft: InvoiceDraft; conflictingInvoiceNumbers: readonly string[] }
    | RevisionConflict
    | { status: 'failed'; failure: PersistenceFailure }
  >
  create(draft: InvoiceDraft, numberingYear: number): Promise<WriteResult>
  get(id: string): Promise<
    | { status: 'found'; draft: InvoiceDraft }
    | { status: 'missing' }
    | { status: 'failed'; failure: PersistenceFailure }
  >
  listRecent(limit: number): Promise<
    | { status: 'loaded'; drafts: readonly InvoiceDraft[] }
    | { status: 'failed'; failure: PersistenceFailure }
  >
  save(draft: InvoiceDraft, expectedRevision: number): Promise<WriteResult>
  duplicate(request: Readonly<{
    sourceId: string; expectedRevision: number; id: string; itemIds: readonly string[];
    timestamp: string; numberingYear: number
  }>): Promise<WriteResult>
  delete(id: string, expectedRevision: number): Promise<
    | { status: 'deleted' }
    | RevisionConflict
    | { status: 'failed'; failure: PersistenceFailure }
  >
  getRecovery(id: string): Promise<
    | { status: 'found'; checkpoint: RecoveryCheckpoint }
    | { status: 'missing' }
    | { status: 'failed'; failure: PersistenceFailure }
  >
}
