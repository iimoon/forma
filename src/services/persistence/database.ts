import Dexie, { type Table } from 'dexie'
import type { PersistenceFailure } from '../../domain/invoice/repository'
import { configureSchema, DATABASE_VERSION } from './migrations'
import { fencedInvoiceVersion, legacyInvoices } from './legacy-fence'
import { workspaceNames } from './workspace-catalog'
import { assertWorkspaceSession, boundWorkspace, checkWorkspaceBinding, workspaceSession, workspaceMutation } from './workspace-session'

export class PersistenceError extends Error {
  constructor(readonly failure: PersistenceFailure) { super(failure.message); this.name = 'PersistenceError' }
}

export function persistenceFailure(error: unknown): PersistenceFailure {
  if (error instanceof PersistenceError) return error.failure
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'QuotaExceededError') return { code: 'quota', message: 'Local storage is full. Keep your current draft open and free storage before retrying.' }
  if (['MissingAPIError', 'SecurityError', 'NotSupportedError', 'DatabaseClosedError'].includes(name)) return { code: 'unavailable', message: 'Local invoice storage is unavailable.' }
  if (['VersionError', 'UpgradeError', 'VersionChangeError', 'SchemaError'].includes(name)) return { code: 'migration', message: 'The database version could not be opened safely. Keep unsaved work and reopen with the matching application version.' }
  if (['ZodError', 'RangeError', 'DataError', 'DataCloneError'].includes(name)) return { code: 'invalid-record', message: 'Invoice data is invalid or unsupported. No existing record was replaced.' }
  return { code: 'storage', message: 'The local transaction failed. Previously committed data has been retained.' }
}

export class FormaDatabase extends Dexie {
  // Treat database contents as untrusted, even when TypeScript created them.
  readonly invoices: Table<unknown, string>
  readonly recovery: Table<unknown, string>
  readonly metadata: Table<unknown, string>
  readonly templates: Table<unknown, string>
  readonly templateRecovery: Table<unknown, string>
  readonly parties: Table<unknown, string>
  readonly issued: Table<unknown, string>
  readonly replacements: Table<unknown, string>
  private lifecycleFailure?: PersistenceFailure
  #workspaceId?: string
  private readonly applicationConnection: boolean

  constructor(name?: string) {
    const workspace = name === undefined ? boundWorkspace() : undefined
    super(name ?? workspaceNames(workspace ?? 'legacy').invoices)
    this.#workspaceId = workspace
    this.applicationConnection = name === undefined
    configureSchema(this, this.name.startsWith('forma-invoices-'))
    this.invoices = this.table('invoices')
    this.recovery = this.table('recovery')
    this.metadata = this.table('metadata')
    this.templates = this.table('templates')
    this.templateRecovery = this.table('templateRecovery')
    this.parties = this.table('parties')
    this.issued = this.table('issued')
    this.replacements = this.table('replacements')
    this.on('blocked', () => {
      this.lifecycleFailure = { code: 'blocked', message: 'Another tab is blocking the database. Close it and retry with a new connection.' }
      this.close()
    })
    this.on('versionchange', () => {
      this.lifecycleFailure = { code: 'migration', message: 'Another tab changed the database version. Preserve unsaved edits and reopen the application.' }
      this.close()
      return false
    })
  }

  async ready(): Promise<void> {
    if (this.lifecycleFailure) throw new PersistenceError(this.lifecycleFailure)
    try {
      if (this.applicationConnection && !this.#workspaceId) {
        const id = await workspaceSession()
        if (id !== 'legacy') throw new Error('Reload to open the active workspace.')
        this.#workspaceId = id
      }
      // Keep subscribed reads in Dexie's observation context. Every write
      // verifies the durable pointer while holding the workspace lock.
      if (this.#workspaceId) checkWorkspaceBinding()
      await this.open()
      // Dexie expresses native IndexedDB versions in tenths. Refuse a newer
      // schema even if a browser/Dexie can otherwise open it compatibly.
      const native = this.backendDB()
      const fenced = this.name === legacyInvoices && native.version === fencedInvoiceVersion && native.objectStoreNames.contains('workspaceFence')
      if (native.version !== DATABASE_VERSION * 10 && !fenced) {
        this.lifecycleFailure = { code: 'migration', message: 'A newer database schema requires a matching application version.' }
        this.close()
        throw new PersistenceError(this.lifecycleFailure)
      }
    } catch (error) {
      if (this.lifecycleFailure) throw new PersistenceError(this.lifecycleFailure)
      throw error
    }
  }

  async verifyActiveWorkspace() {
    if (this.#workspaceId) await assertWorkspaceSession(this.#workspaceId)
  }

  write<T>(tables: Table<unknown, string>[], run: () => Promise<T>): Promise<T> {
    const transaction = () => this.transaction('rw', tables, run)
    return this.#workspaceId && Dexie.currentTransaction?.db !== this ? workspaceMutation(this.#workspaceId, transaction) : transaction()
  }
}
