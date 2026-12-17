import Dexie, { type Table } from 'dexie'
import { z } from 'zod'
import { legacyAssets, legacyInvoices } from './legacy-fence'
import { committedTransaction } from './workspace-native'

const generation = z.union([z.literal('legacy'), z.uuid()])
const catalogSchema = z.strictObject({
  key: z.literal('workspace'),
  active: generation,
  previous: generation.nullable(),
  staged: z.strictObject({ id: z.uuid(), ready: z.boolean() }).nullable(),
  cleaning: generation.nullable(),
  fenced: z.boolean(),
  revision: z.number().int().min(0).default(0),
}).superRefine((state, context) => {
  const ids = [state.active, state.previous, state.staged?.id, state.cleaning].filter(Boolean)
  if (new Set(ids).size !== ids.length || (!state.fenced && (state.active !== 'legacy' || ids.length !== 1))) {
    context.addIssue({ code: 'custom', message: 'Workspace generations are inconsistent.' })
  }
})

export type WorkspaceCatalog = z.infer<typeof catalogSchema>
const initial: WorkspaceCatalog = { key: 'workspace', active: 'legacy', previous: null, staged: null, cleaning: null, fenced: false, revision: 0 }

export function workspaceNames(id: string) {
  const identifier = generation.parse(id)
  return identifier === 'legacy' ? { invoices: legacyInvoices, assets: legacyAssets } : {
    invoices: `forma-invoices-${identifier}`, assets: `forma-assets-${identifier}`,
  }
}

function openCatalog() {
  const db = new Dexie('forma-workspace')
  db.version(1).stores({ catalog: 'key' })
  return { db, table: db.table<unknown, string>('catalog') }
}

async function read(table: Table<unknown, string>) {
  const row = await table.get('workspace')
  return row === undefined ? { ...initial } : catalogSchema.parse(row)
}

export async function readWorkspaceCatalog(): Promise<WorkspaceCatalog> {
  const { db, table } = openCatalog()
  try { return await read(table) }
  finally { db.close() }
}

export async function updateWorkspaceCatalog(update: (state: WorkspaceCatalog) => WorkspaceCatalog) {
  const { db } = openCatalog()
  try {
    await db.open()
    const native = db.backendDB()
    if (native.version !== 10) throw new Error('The workspace catalog version is unsupported.')
    const transaction = native.transaction('catalog', 'readwrite', { durability: 'strict' })
    const completed = committedTransaction(transaction)
    const table = transaction.objectStore('catalog'), request = table.get('workspace')
    let next: WorkspaceCatalog | undefined
    let failure: unknown
    request.onsuccess = () => {
      try {
        next = catalogSchema.parse(update(request.result === undefined ? { ...initial } : catalogSchema.parse(request.result)))
        table.put(next)
      } catch (error) { failure = error; transaction.abort() }
    }
    try { await completed }
    catch (error) { throw failure ?? error }
    return next!
  } finally { db.close() }
}

export function activateWorkspace(expected: string, id: string) {
  return updateWorkspaceCatalog(state => {
    if (state.active !== expected || state.staged?.id !== id || !state.staged.ready) throw new Error('The staged workspace is unavailable or has changed.')
    if (state.previous || state.cleaning) throw new Error('Keep or remove the previous recovery workspace before activating another backup.')
    return { ...state, active: id, previous: state.active, staged: null }
  })
}
