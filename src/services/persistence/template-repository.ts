import { z } from 'zod'
import { templateRecordSchema, type TemplateRecord } from '../../domain/template/model'
import type { TemplateRepository, TemplateSummary } from '../../domain/template/repository'
import { FormaDatabase, PersistenceError, persistenceFailure } from './database'

const id = z.string().uuid(), revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const templateCheckpointSchema = z.object({ templateId: id, revision, template: templateRecordSchema }).strict().superRefine((value, context) => {
  if (value.templateId !== value.template.id || value.revision !== value.template.revision) context.addIssue({ code: 'custom', message: 'Template recovery identity/revision mismatch.' })
})
const deleted = z.object({ key: z.string(), kind: z.literal('deleted'), revision }).strict()
const summarySchema = z.object({
  schemaVersion: z.literal(1), id, revision, name: z.string().trim().min(1).max(100), updatedAt: z.iso.datetime(),
  design: z.object({ schemaVersion: z.literal(2), layout: z.object({ version: z.literal(1), mode: z.enum(['flow', 'freeform']) }).optional() }),
})
const invalid = (message: string): never => { throw new PersistenceError({ code: 'invalid-record', message }) }
function committed(raw: unknown): TemplateRecord {
  const value = templateRecordSchema.parse(raw)
  if (value.revision < 1) invalid('Stored template is not committed. Original data retained.')
  return value
}
const conflict = (expectedRevision: number, actualRevision: number | null) => ({ status: 'conflict' as const, expectedRevision, actualRevision })

export class LocalTemplateRepository implements TemplateRepository {
  constructor(readonly database: FormaDatabase) {}
  private async attempt<T>(action: () => Promise<T>) {
    try { return await action() } catch (error) { return { status: 'failed' as const, failure: persistenceFailure(error) } }
  }
  create(input: TemplateRecord): ReturnType<TemplateRepository['create']> {
    return this.attempt(async () => {
      const record = templateRecordSchema.parse(input)
      if (record.revision !== 0) invalid('New templates start at revision zero.')
      await this.database.ready()
      return this.database.write([this.database.templates, this.database.templateRecovery, this.database.metadata], async () => {
        const current = await this.database.templates.get(record.id)
        if (current !== undefined) return conflict(0, committed(current).revision)
        const retired = await this.database.metadata.get(`template-deleted:${record.id}`)
        if (retired !== undefined) { deleted.parse(retired); return conflict(0, null) }
        if (await this.database.templateRecovery.get(record.id) !== undefined) invalid('Unexpected recovery checkpoint for a new template.')
        const template = templateRecordSchema.parse({ ...record, revision: 1 })
        await this.database.templates.add(template)
        return { status: 'committed' as const, template }
      })
    })
  }
  get(templateId: string): ReturnType<TemplateRepository['get']> {
    return this.attempt(async () => {
      id.parse(templateId); await this.database.ready()
      const raw = await this.database.templates.get(templateId)
      return raw === undefined ? { status: 'missing' as const } : { status: 'found' as const, template: committed(raw) }
    })
  }
  listRecent(limit: number): ReturnType<TemplateRepository['listRecent']> {
    return this.attempt(async () => {
      z.number().int().min(1).max(1000).parse(limit); await this.database.ready()
      const templates = (await this.database.templates.toArray()).map(committed)
      templates.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
      return { status: 'loaded' as const, templates: templates.slice(0, limit) }
    })
  }
  listSummaries() {
    return this.attempt(async () => {
      await this.database.ready()
      const templates: TemplateSummary[] = []
      // Full-library search needs every name. Retain metadata only, and read
      // validated full records on demand for previews and editing actions.
      await this.database.templates.each(raw => {
        const { id, revision, name, updatedAt, design } = summarySchema.parse(raw)
        templates.push({ id, revision, name, updatedAt, mode: design.layout?.mode ?? 'flow' })
      })
      return { status: 'loaded' as const, templates }
    })
  }
  save(input: TemplateRecord, expectedRevision: number): ReturnType<TemplateRepository['save']> {
    return this.attempt(async () => {
      const record = templateRecordSchema.parse(input); revision.parse(expectedRevision)
      if (record.revision !== expectedRevision) invalid('Template base revision mismatch.')
      await this.database.ready()
      return this.database.write([this.database.templates, this.database.templateRecovery], async () => {
        const raw = await this.database.templates.get(record.id)
        if (raw === undefined) return conflict(expectedRevision, null)
        const current = committed(raw)
        if (current.revision !== expectedRevision) return conflict(expectedRevision, current.revision)
        if (current.revision === Number.MAX_SAFE_INTEGER) invalid('Template revision is exhausted.')
        if (current.createdAt !== record.createdAt || Date.parse(record.updatedAt) < Date.parse(current.updatedAt)) invalid('Inconsistent template timestamps.')
        const previous = await this.database.templateRecovery.get(record.id)
        if (previous !== undefined) templateCheckpointSchema.parse(previous)
        await this.database.templateRecovery.put({ templateId: current.id, revision: current.revision, template: current })
        const template = templateRecordSchema.parse({ ...record, revision: expectedRevision + 1 })
        if (await this.database.templates.update(record.id, template) !== 1) throw new Error('Template disappeared inside transaction.')
        return { status: 'committed' as const, template }
      })
    })
  }
  delete(templateId: string, expectedRevision: number): ReturnType<TemplateRepository['delete']> {
    return this.attempt(async () => {
      id.parse(templateId); revision.parse(expectedRevision); await this.database.ready()
      return this.database.write([this.database.templates, this.database.templateRecovery, this.database.metadata], async () => {
        const raw = await this.database.templates.get(templateId)
        if (raw === undefined) return conflict(expectedRevision, null)
        const current = committed(raw)
        if (current.revision !== expectedRevision) return conflict(expectedRevision, current.revision)
        const previous = await this.database.templateRecovery.get(templateId)
        if (previous !== undefined) templateCheckpointSchema.parse(previous)
        const key = `template-deleted:${templateId}`
        if (await this.database.metadata.get(key) !== undefined) invalid('Deletion marker conflicts with a live template.')
        await this.database.metadata.add({ key, kind: 'deleted', revision: current.revision })
        await this.database.templateRecovery.delete(templateId)
        await this.database.templates.delete(templateId)
        return { status: 'deleted' as const }
      })
    })
  }
  getRecovery(templateId: string): ReturnType<TemplateRepository['getRecovery']> {
    return this.attempt(async () => {
      id.parse(templateId); await this.database.ready()
      const raw = await this.database.templateRecovery.get(templateId)
      if (raw === undefined) return { status: 'missing' as const }
      const value = templateCheckpointSchema.parse(raw)
      if (value.templateId !== templateId || value.revision < 1) invalid('Invalid recovery checkpoint. Original data retained.')
      return { status: 'found' as const, checkpoint: value }
    })
  }
}
