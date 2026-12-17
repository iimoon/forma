import { z } from 'zod'
import { duplicateInvoiceDraft } from '../../domain/invoice/draft'
import { invoiceDraftSchema, timestampSchema, type InvoiceDraft } from '../../domain/invoice/model'
import { nextInvoiceNumber, normalizeInvoiceNumber } from '../../domain/invoice/numbering'
import type { InvoiceRepository, PersistenceFailure, RecoveryCheckpoint, RevisionConflict } from '../../domain/invoice/repository'
import { FormaDatabase, PersistenceError, persistenceFailure } from './database'
import { readStoredInvoice as storedDraft, storedInvoice } from './stored-invoice'

const idSchema = z.string().uuid()
const positiveRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const invoiceMetadataSchema = z.discriminatedUnion('kind', [
  z.object({ key: z.string(), kind: z.literal('counter'), sequence: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict(),
  z.object({ key: z.string(), kind: z.literal('deleted'), revision: positiveRevision }).strict(),
  z.object({ key: z.string(), kind: z.literal('number') }).strict(),
])
export const invoiceCheckpointSchema = z.object({
  invoiceId: idSchema, revision: positiveRevision, savedAt: timestampSchema, draft: invoiceDraftSchema,
}).strict().superRefine((checkpoint, context) => {
  if (checkpoint.invoiceId !== checkpoint.draft.id || checkpoint.revision !== checkpoint.draft.revision || checkpoint.savedAt !== checkpoint.draft.updatedAt) {
    context.addIssue({ code: 'custom', message: 'Checkpoint identity/revision does not match its draft.' })
  }
})
type Failed = { status: 'failed'; failure: PersistenceFailure }
const invalid = (message: string): never => { throw new PersistenceError({ code: 'invalid-record', message }) }
const conflict = (expectedRevision: number, actualRevision: number | null): RevisionConflict => ({ status: 'conflict', expectedRevision, actualRevision })

export class LocalInvoiceRepository implements InvoiceRepository {
  constructor(readonly database: FormaDatabase) {}

  private async attempt<T>(operation: () => Promise<T>): Promise<T | Failed> {
    try { return await operation() } catch (error) { return { status: 'failed', failure: persistenceFailure(error) } }
  }

  private async metadata(key: string) {
    const raw = await this.database.metadata.get(key)
    if (raw === undefined) return undefined
    const record = invoiceMetadataSchema.parse(raw)
    if (record.key !== key) invalid('Metadata key mismatch. Original data retained.')
    return record
  }

  private async rememberNumber(number: string): Promise<void> {
    const normalized = normalizeInvoiceNumber(number)
    if (!normalized) return
    const key = `used-number:${normalized}`, existing = await this.metadata(key)
    if (existing && existing.kind !== 'number') invalid('Invalid number reservation. Original data retained.')
    if (!existing) await this.database.metadata.add({ key, kind: 'number' })
  }

  private async allocateNumber(year: number): Promise<string> {
    const key = `counter:${year}`, counter = await this.metadata(key)
    if (counter && counter.kind !== 'counter') invalid('Invalid numbering counter. Original data retained.')
    let sequence = counter?.kind === 'counter' ? counter.sequence : 0
    // A malformed invoice must not disappear from a numbering/conflict scan.
    const current = new Set((await this.database.invoices.toArray()).map(raw => normalizeInvoiceNumber(storedDraft(raw).invoiceNumber)))
    for (;;) {
      const proposal = nextInvoiceNumber(year, sequence)
      sequence = proposal.sequence
      const reserved = await this.metadata(`used-number:${proposal.invoiceNumber}`)
      if (reserved && reserved.kind !== 'number') invalid('Invalid number reservation. Original data retained.')
      if (reserved || current.has(proposal.invoiceNumber)) continue
      await this.database.metadata.put({ key, kind: 'counter', sequence })
      await this.rememberNumber(proposal.invoiceNumber)
      return proposal.invoiceNumber
    }
  }

  private async createInside(draft: InvoiceDraft, year: number) {
    const existing = await this.database.invoices.get(draft.id)
    if (existing !== undefined) return conflict(0, storedDraft(existing).revision)
    const retired = await this.metadata(`deleted:${draft.id}`)
    if (retired) {
      if (retired.kind !== 'deleted') invalid('Invalid deleted-record marker. Original data retained.')
      return conflict(0, null)
    }
    if (await this.database.recovery.get(draft.id) !== undefined) invalid('Unexpected recovery record for a new invoice. Original data retained.')
    const invoiceNumber = await this.allocateNumber(year)
    const committed = invoiceDraftSchema.parse({ ...draft, revision: 1, invoiceNumber })
    await this.database.invoices.add(storedInvoice(committed))
    return { status: 'committed' as const, draft: committed }
  }

  create(draft: InvoiceDraft, numberingYear: number): ReturnType<InvoiceRepository['create']> {
    return this.attempt(async () => {
      const snapshot = invoiceDraftSchema.parse(draft)
      if (snapshot.revision !== 0) invalid('New invoices must start at revision zero.')
      nextInvoiceNumber(numberingYear, 0)
      await this.database.ready()
      return this.database.write([this.database.invoices, this.database.metadata, this.database.recovery], async () => this.createInside(snapshot, numberingYear))
    })
  }

  get(id: string): ReturnType<InvoiceRepository['get']> {
    return this.attempt(async () => {
      idSchema.parse(id)
      await this.database.ready()
      const raw = await this.database.invoices.get(id)
      return raw === undefined ? { status: 'missing' as const } : { status: 'found' as const, draft: storedDraft(raw) }
    })
  }

  getExportContext(id: string, expectedRevision: number): ReturnType<InvoiceRepository['getExportContext']> {
    return this.attempt(async () => {
      idSchema.parse(id); positiveRevision.parse(expectedRevision)
      await this.database.ready()
      await this.database.verifyActiveWorkspace()
      return this.database.transaction('r', this.database.invoices, this.database.issued, async () => {
        if (await this.database.issued.get(id)) invalid('This invoice is issued. Open its archived PDF from Invoices.')
        const raw = await this.database.invoices.get(id)
        if (raw === undefined) return conflict(expectedRevision, null)
        const draft = storedDraft(raw)
        if (draft.revision !== expectedRevision) return conflict(expectedRevision, draft.revision)
        const total = await this.database.invoices.count()
        const indexed = await this.database.invoices.orderBy('invoiceNumberKey').count()
        if (total !== indexed) invalid('Invoice-number lookup is incomplete because a stored record is invalid or unindexed. Original records retained.')
        // Self plus one peer is sufficient to prove a conflict. Bound reads
        // even if many incomplete/manual drafts share the same number.
        const matches = await this.database.invoices.where('invoiceNumberKey').equals(normalizeInvoiceNumber(draft.invoiceNumber)).limit(2).toArray()
        const conflictingInvoiceNumbers = matches.map(storedDraft).filter(other => other.id !== id).map(other => other.invoiceNumber)
        return { status: 'ready' as const, draft, conflictingInvoiceNumbers }
      })
    })
  }

  listRecent(limit: number): ReturnType<InvoiceRepository['listRecent']> {
    return this.attempt(async () => {
      z.number().int().min(1).max(1000).parse(limit)
      await this.database.ready()
      // Validate BEFORE sorting/limiting, so malformed/unindexed rows are not
      // silently reported as an empty or complete list. Pagination is later scope.
      const issuedIds = new Set(await this.database.issued.toCollection().primaryKeys())
      const drafts = (await this.database.invoices.toArray()).map(storedDraft).filter(draft => !issuedIds.has(draft.id))
      drafts.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
      return { status: 'loaded' as const, drafts: drafts.slice(0, limit) }
    })
  }

  save(draft: InvoiceDraft, expectedRevision: number): ReturnType<InvoiceRepository['save']> {
    return this.attempt(async () => {
      const snapshot = invoiceDraftSchema.parse(draft)
      positiveRevision.parse(expectedRevision)
      if (snapshot.revision !== expectedRevision) invalid('Draft revision must match the expected revision.')
      await this.database.ready()
      return this.database.write([this.database.invoices, this.database.metadata, this.database.recovery, this.database.issued], async () => {
        const raw = await this.database.invoices.get(snapshot.id)
        if (raw === undefined) return conflict(expectedRevision, null)
        if (await this.database.issued.get(snapshot.id)) invalid('Issued invoices are immutable. Open the archived invoice from Invoices.')
        const current = storedDraft(raw)
        if (current.revision !== expectedRevision) return conflict(expectedRevision, current.revision)
        if (current.revision === Number.MAX_SAFE_INTEGER) throw new PersistenceError({ code: 'storage', message: 'Invoice revision counter is exhausted.' })
        if (snapshot.createdAt !== current.createdAt || Date.parse(snapshot.updatedAt) < Date.parse(current.updatedAt)) invalid('Invoice creation/update metadata is inconsistent. Original data retained.')
        const checkpoint = await this.database.recovery.get(snapshot.id)
        if (checkpoint !== undefined) invoiceCheckpointSchema.parse(checkpoint)
        await this.database.recovery.put({ invoiceId: current.id, revision: current.revision, savedAt: current.updatedAt, draft: current })
        const committed = invoiceDraftSchema.parse({ ...snapshot, revision: current.revision + 1 })
        await this.rememberNumber(committed.invoiceNumber)
        // This is not an upsert. The store-wide read/write transaction prevents
        // deletion or another successful compare-and-swap between read and write.
        if (await this.database.invoices.update(snapshot.id, storedInvoice(committed)) !== 1) throw new Error('Invoice disappeared inside transaction')
        return { status: 'committed' as const, draft: committed }
      })
    })
  }

  duplicate(request: Parameters<InvoiceRepository['duplicate']>[0]): ReturnType<InvoiceRepository['duplicate']> {
    return this.attempt(async () => {
      const input = z.object({ sourceId: idSchema, expectedRevision: positiveRevision, id: idSchema,
        itemIds: z.array(idSchema).max(200), timestamp: timestampSchema, numberingYear: z.number().int().min(1).max(9999),
      }).strict().parse(request)
      await this.database.ready()
      return this.database.write([this.database.invoices, this.database.metadata, this.database.recovery, this.database.issued], async () => {
        const raw = await this.database.invoices.get(input.sourceId)
        if (raw === undefined) return conflict(input.expectedRevision, null)
        const source = storedDraft(raw)
        if (source.revision !== input.expectedRevision) return conflict(input.expectedRevision, source.revision)
        // Number is allocated inside this same transaction. All failures roll
        // allocation/reservations back along with invoice creation.
        const invoiceNumber = await this.allocateNumber(input.numberingYear)
        const copy = duplicateInvoiceDraft(source, { id: input.id, invoiceNumber, timestamp: input.timestamp }, input.itemIds)
        const existing = await this.database.invoices.get(copy.id)
        if (existing !== undefined || await this.metadata(`deleted:${copy.id}`) || await this.database.recovery.get(copy.id) !== undefined) {
          throw new PersistenceError({ code: 'invalid-record', message: 'Duplicate destination ID is already in use. No number was allocated.' })
        }
        const committed = invoiceDraftSchema.parse({ ...copy, revision: 1 })
        await this.database.invoices.add(storedInvoice(committed))
        return { status: 'committed' as const, draft: committed }
      })
    })
  }

  delete(id: string, expectedRevision: number): ReturnType<InvoiceRepository['delete']> {
    return this.attempt(async () => {
      idSchema.parse(id); positiveRevision.parse(expectedRevision)
      await this.database.ready()
      return this.database.write([this.database.invoices, this.database.metadata, this.database.recovery, this.database.issued], async () => {
        const raw = await this.database.invoices.get(id)
        if (raw === undefined) return conflict(expectedRevision, null)
        const current = storedDraft(raw)
        if (await this.database.issued.get(id)) invalid('Issued invoices cannot be deleted. Void the invoice to retain its history.')
        if (current.revision !== expectedRevision) return conflict(expectedRevision, current.revision)
        const previous = await this.database.recovery.get(id)
        if (previous !== undefined) invoiceCheckpointSchema.parse(previous)
        if (await this.metadata(`deleted:${id}`)) invalid('Existing deletion marker conflicts with a live invoice. Original data retained.')
        await this.rememberNumber(current.invoiceNumber)
        await this.database.metadata.add({ key: `deleted:${id}`, kind: 'deleted', revision: current.revision })
        await this.database.recovery.delete(id)
        await this.database.invoices.delete(id)
        return { status: 'deleted' as const }
      })
    })
  }

  getRecovery(id: string): ReturnType<InvoiceRepository['getRecovery']> {
    return this.attempt(async () => {
      idSchema.parse(id)
      await this.database.ready()
      const raw = await this.database.recovery.get(id)
      if (raw === undefined) return { status: 'missing' as const }
      const checkpoint: RecoveryCheckpoint = invoiceCheckpointSchema.parse(raw)
      if (checkpoint.invoiceId !== id) invalid('Recovery key mismatch. Original data retained.')
      return { status: 'found' as const, checkpoint }
    })
  }
}
