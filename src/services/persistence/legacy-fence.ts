export const legacyInvoices = 'forma-invoices'
export const legacyAssets = 'forma-assets'
export const fencedInvoiceVersion = 50
export const fencedAssetVersion = 20
export const fencedAssetStores = { bytes: 'vaultBytes', library: 'vaultLibrary' } as const

function upgrade(name: string, version: number, change: (db: IDBDatabase, tx: IDBTransaction, old: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version)
    let blocked = false
    let failure: unknown
    request.onblocked = () => {
      blocked = true
      reject(new Error('Another tab is holding local storage open. Close it and retry.'))
    }
    request.onupgradeneeded = event => {
      const transaction = request.transaction!
      if (blocked) { transaction.abort(); return }
      try { change(request.result, transaction, event.oldVersion) }
      catch (error) { failure = error; transaction.abort() }
    }
    request.onerror = () => reject(failure ?? request.error)
    request.onsuccess = () => { request.result.close(); resolve() }
  })
}

export async function fenceLegacyWorkspace(): Promise<void> {
  await upgrade(legacyAssets, fencedAssetVersion, (db, tx, old) => {
    if (old !== 0 && old !== 10) throw new Error('The asset vault version is unsupported.')
    for (const key of ['bytes', 'library'] as const) {
      if (old === 10) tx.objectStore(key).name = fencedAssetStores[key]
      else db.createObjectStore(fencedAssetStores[key], { keyPath: 'id' })

      // Dexie 4.4.7 can reopen newer databases and repair absent stores. Reserve
      // the old names with an empty store whose key path old records lack.
      db.createObjectStore(key, { keyPath: 'fencedLegacyKey' })
    }
  })
  await upgrade(legacyInvoices, fencedInvoiceVersion, (db, _tx, old) => {
    // Open the original database through its existing v1–v4 migrations first.
    if (old !== 40) throw new Error('The invoice database must be migrated before fencing.')
    db.createObjectStore('workspaceFence')
  })
}
