import { FormaDatabase } from './database'
import { openAssetVault } from './assets'
import { fenceLegacyWorkspace } from './legacy-fence'
import { readWorkspaceCatalog, updateWorkspaceCatalog, workspaceNames } from './workspace-catalog'
import { assertCompletedDatabase, committedTransaction, workspaceMarker } from './workspace-native'

export const invoiceStores = ['invoices', 'recovery', 'metadata', 'templates', 'templateRecovery', 'parties', 'issued', 'replacements'] as const
export const workspaceStores = [...invoiceStores, 'assetBytes', 'assetLibrary'] as const
export type WorkspaceStore = typeof workspaceStores[number]

export async function ensureWorkspaceFence() {
  const state = await readWorkspaceCatalog()
  if (state.fenced) return state
  const db = new FormaDatabase(workspaceNames('legacy').invoices)
  try { await db.ready() }
  finally { db.close() }
  await fenceLegacyWorkspace()
  return updateWorkspaceCatalog(current => ({ ...current, fenced: true }))
}

export async function openWorkspaceData(id: string, staging = false) {
  const names = workspaceNames(id)
  if (!staging && id !== 'legacy') await Promise.all(Object.values(names).map(name => assertCompletedDatabase(name, id)))
  const invoices = new FormaDatabase(names.invoices)
  try {
    await invoices.ready()
    const assets = await openAssetVault(id)
    const tables = { invoices: invoices.invoices, recovery: invoices.recovery, metadata: invoices.metadata,
      templates: invoices.templates, templateRecovery: invoices.templateRecovery, parties: invoices.parties,
      issued: invoices.issued, replacements: invoices.replacements, assetBytes: assets.bytes, assetLibrary: assets.library }
    return { tables, invoices, assets: assets.db, close: () => { invoices.close(); assets.db.close() } }
  } catch (error) { invoices.close(); throw error }
}

export type WorkspaceData = Awaited<ReturnType<typeof openWorkspaceData>>

export async function persistRows(data: WorkspaceData, store: WorkspaceStore, rows: readonly unknown[]) {
  const table = data.tables[store]
  const transaction = table.db.backendDB().transaction(table.name, 'readwrite', { durability: 'strict' })
  const completed = committedTransaction(transaction)
  try {
    const native = transaction.objectStore(table.name)
    for (const row of rows) native.add(row)
  } catch (error) {
    transaction.abort()
    await completed.catch(() => undefined)
    throw error
  }
  await completed
}

export async function markWorkspaceComplete(data: WorkspaceData, id: string) {
  for (const database of [data.invoices, data.assets]) {
    const transaction = database.backendDB().transaction(workspaceMarker, 'readwrite', { durability: 'strict' })
    const completed = committedTransaction(transaction)
    transaction.objectStore(workspaceMarker).put(id, 'ready')
    await completed
  }
}

export async function clearWorkspace(id: string) {
  if (id !== 'legacy') {
    for (const name of Object.values(workspaceNames(id))) await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name)
      request.onblocked = () => reject(new Error('Another tab is holding the recovery workspace open. Close it and retry.'))
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    return
  }

  // Preserve the permanent fence on both original database names after cleanup.
  const data = await openWorkspaceData(id)
  try {
    const stores = [invoiceStores.map(key => data.tables[key].name), [data.tables.assetBytes.name, data.tables.assetLibrary.name]]
    for (const [index, database] of [data.invoices, data.assets].entries()) {
      const names = stores[index]!
      const transaction = database.backendDB().transaction(names, 'readwrite', { durability: 'strict' })
      const completed = committedTransaction(transaction)
      for (const name of names) transaction.objectStore(name).clear()
      await completed
    }
  } finally { data.close() }
}
