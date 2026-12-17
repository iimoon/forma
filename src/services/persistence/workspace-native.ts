export function openExistingDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name)
    open.onupgradeneeded = () => open.transaction?.abort()
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      open.result.onversionchange = () => open.result.close()
      resolve(open.result)
    }
  })
}

export function committedTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new DOMException('Local transaction interrupted.', 'AbortError'))
  })
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export const workspaceMarker = 'workspace'

export async function assertCompletedDatabase(name: string, generation: string) {
  const database = await openExistingDatabase(name)
  try {
    const marker = await requestResult(database.transaction(workspaceMarker).objectStore(workspaceMarker).get('ready'))
    if (marker !== generation) throw new Error('Part of the restored workspace is missing or incomplete.')
  } finally { database.close() }
}
