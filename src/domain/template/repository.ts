import type { PersistenceFailure, RevisionConflict } from '../invoice/repository'
import type { TemplateRecord } from './model'

type Failed = Readonly<{ status: 'failed'; failure: PersistenceFailure }>
export type TemplateWriteResult = Readonly<{ status: 'committed'; template: TemplateRecord }> | RevisionConflict | Failed
export type TemplateRecoveryCheckpoint = Readonly<{ templateId: string; revision: number; template: TemplateRecord }>
export const MAX_RECOVERY_CHECKPOINTS_PER_TEMPLATE = 1

// No implementation in 3A. Boundary parsing must treat stored data as unknown.
// Creation requires revision zero and a never-used ID. Writes resolve only after
// atomic commit; save/delete compare revisions; stale saves cannot recreate a
// deleted ID. One previous committed template is retained per successful save.
// Deletion must not cascade to invoice-owned snapshots or their future assets.
export interface TemplateRepository {
  create(template: TemplateRecord): Promise<TemplateWriteResult>
  get(id: string): Promise<{ status: 'found'; template: TemplateRecord } | { status: 'missing' } | Failed>
  listRecent(limit: number): Promise<{ status: 'loaded'; templates: readonly TemplateRecord[] } | Failed>
  save(template: TemplateRecord, expectedRevision: number): Promise<TemplateWriteResult>
  delete(id: string, expectedRevision: number): Promise<{ status: 'deleted' } | RevisionConflict | Failed>
  getRecovery(id: string): Promise<{ status: 'found'; checkpoint: TemplateRecoveryCheckpoint } | { status: 'missing' } | Failed>
}
export type TemplateSummary = Pick<TemplateRecord, 'id' | 'name' | 'revision' | 'updatedAt'> & { mode: 'flow' | 'freeform' }
