import {traceInteraction} from '../../services/interaction-trace'
import { invoiceDraftSchema, type InvoiceDraft } from '../../domain/invoice/model'
import type { AutosaveState, InvoiceRepository, PersistenceFailure } from '../../domain/invoice/repository'

export type DraftSessionSnapshot = Readonly<{ draft: InvoiceDraft; save: AutosaveState; dirty: boolean }>
const unexpected: PersistenceFailure = { code: 'storage', message: 'The local transaction failed. Keep this page open and retry saving.' }

// One writer per editor. Repository compare-and-swap remains the final authority
// across tabs; edit versions prevent a completed older write acknowledging newer input.
export class DraftSession {
  private snapshot: DraftSessionSnapshot
  private listeners = new Set<() => void>()
  private version = 0
  private committedVersion = 0
  private timer?: ReturnType<typeof setTimeout>
  private inFlight?: Promise<void>
  private disposed = false

  constructor(private repository: InvoiceRepository, draft: InvoiceDraft, private delay = 450) {
    const initial = invoiceDraftSchema.parse(draft)
    if (initial.revision < 1) throw new Error('Hydrate a committed draft before opening an editing session.')
    this.snapshot = { draft: initial, dirty: false, save: { status: 'saved', editVersion: 0, revision: initial.revision, savedAt: initial.updatedAt } }
  }

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(draft: InvoiceDraft, save: AutosaveState) {
    traceInteraction('persistence',{scope:'draft',status:save.status,revision:draft.revision,editVersion:this.version})
    this.snapshot = { draft, save, dirty: this.version !== this.committedVersion }
    if (!this.disposed) this.listeners.forEach(listener => listener())
  }
  private clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = undefined }
  private schedule() {
    this.clearTimer()
    if (!this.disposed && this.snapshot.dirty && !['failed', 'conflict'].includes(this.snapshot.save.status)) {
      this.timer = setTimeout(() => { this.timer = undefined; void this.flush() }, this.delay)
    }
  }

  edit(update: (draft: InvoiceDraft) => InvoiceDraft) {
    if (this.disposed) return
    const current = this.snapshot.draft
    const candidate = update(structuredClone(current))
    const draft = invoiceDraftSchema.parse({ ...candidate, id: current.id, revision: current.revision, createdAt: current.createdAt,
      updatedAt: new Date(Math.max(Date.now(), Date.parse(current.updatedAt))).toISOString() })
    this.version++
    const previous = this.snapshot.save
    this.publish(draft, previous.status === 'conflict' || previous.status === 'failed'
      ? { ...previous, editVersion: this.version } : { status: 'editing', editVersion: this.version })
    this.schedule()
  }

  private saveOnce(): Promise<void> {
    const version = this.version, draft = structuredClone(this.snapshot.draft), expectedRevision = draft.revision
    this.publish(this.snapshot.draft, { status: 'saving', editVersion: version, expectedRevision })
    const operation = (async () => {
      try {
        const result = await this.repository.save(draft, expectedRevision)
        if (result.status === 'committed') {
          this.committedVersion = version
          // Preserve edits made during the transaction; advance only their base revision.
          const next = version === this.version ? result.draft : { ...this.snapshot.draft, revision: result.draft.revision }
          this.publish(next, version === this.version
            ? { status: 'saved', editVersion: version, revision: result.draft.revision, savedAt: result.draft.updatedAt }
            : { status: 'editing', editVersion: this.version })
        } else if (result.status === 'conflict') {
          this.publish(this.snapshot.draft, { ...result, editVersion: this.version })
        } else this.publish(this.snapshot.draft, { status: 'failed', editVersion: this.version, failure: result.failure })
      } catch {
        this.publish(this.snapshot.draft, { status: 'failed', editVersion: this.version, failure: unexpected })
      }
    })()
    this.inFlight = operation
    return operation.finally(() => { if (this.inFlight === operation) this.inFlight = undefined })
  }

  async flush(): Promise<boolean> {
    this.clearTimer()
    while (!this.disposed) {
      if (this.inFlight) { await this.inFlight; continue }
      if (['failed', 'conflict'].includes(this.snapshot.save.status)) return false
      if (!this.snapshot.dirty) return true
      await this.saveOnce()
    }
    return false
  }

  retry(): Promise<boolean> {
    if (this.snapshot.save.status === 'conflict') return Promise.resolve(false)
    if (!this.snapshot.dirty) return this.checkRemote().then(() => this.snapshot.save.status === 'saved')
    if (this.snapshot.dirty) this.publish(this.snapshot.draft, { status: 'editing', editVersion: this.version })
    return this.flush()
  }

  async checkRemote(): Promise<void> {
    if (this.inFlight) await this.inFlight
    if (this.disposed || this.snapshot.save.status === 'conflict') return
    const revision = this.snapshot.draft.revision
    const result = await this.repository.get(this.snapshot.draft.id)
    // Ignore observations overtaken by our own completed/in-progress transaction.
    const latest = this.getSnapshot()
    if (this.disposed || this.inFlight || latest.draft.revision !== revision || latest.save.status === 'conflict') return
    if (result.status === 'failed') {
      this.clearTimer()
      this.publish(this.snapshot.draft, { status: 'failed', editVersion: this.version, failure: result.failure })
    } else if (result.status === 'missing' || result.draft.revision !== revision) {
      this.clearTimer()
      this.publish(this.snapshot.draft, { status: 'conflict', editVersion: this.version, expectedRevision: revision,
        actualRevision: result.status === 'missing' ? null : result.draft.revision })
    } else if (!this.snapshot.dirty && this.snapshot.save.status === 'failed') {
      this.publish(this.snapshot.draft, { status: 'saved', editVersion: this.version, revision, savedAt: result.draft.updatedAt })
    }
  }

  // Called only after the user explicitly chooses to discard the local version.
  async reload(): Promise<boolean> {
    this.clearTimer()
    if (this.inFlight) await this.inFlight
    const version = this.version
    const result = await this.repository.get(this.snapshot.draft.id)
    // Consent covered the local version visible when reload began, not any
    // new typing while the asynchronous storage read was pending.
    if (this.disposed || this.version !== version) return false
    if (result.status === 'found') {
      this.version++; this.committedVersion = this.version
      this.publish(result.draft, { status: 'saved', editVersion: this.version, revision: result.draft.revision, savedAt: result.draft.updatedAt })
      return true
    }
    if (result.status === 'failed') this.publish(this.snapshot.draft, { status: 'failed', editVersion: this.version, failure: result.failure })
    else this.publish(this.snapshot.draft, { status: 'conflict', editVersion: this.version, expectedRevision: this.snapshot.draft.revision, actualRevision: null })
    return false
  }

  dispose() { this.disposed = true; this.clearTimer(); this.listeners.clear() }
}
