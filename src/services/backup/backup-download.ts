import { backupLimits } from './archive-zip'

type BackupPicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>
const spoolPrefix = 'forma-backup-'

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function limitedMemory(name: string) {
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  const stream = new WritableStream<Uint8Array>({ write(chunk) {
    size += chunk.length
    if (size > backupLimits.memoryDownload) throw new Error('This browser can download backups up to 64 MiB without disk streaming. Use a browser with writable file storage for this workspace.')
    parts.push(new Uint8Array(chunk))
  }, abort() { parts.length = 0 } })
  return { stream, async finish() { download(new Blob(parts, { type: 'application/zip' }), name); parts.length = 0; return 'download' as const }, async discard() { parts.length = 0 } }
}

export async function prepareBackupDownload(name: string) {
  const picker = (window as Window & { showSaveFilePicker?: BackupPicker }).showSaveFilePicker
  if (picker) {
    const handle = await picker.call(window, { suggestedName: name, types: [{ description: 'Forma workspace backup', accept: { 'application/zip': ['.formabackup'] } }] })
    return { stream: await handle.createWritable() as WritableStream<Uint8Array>, async finish() { return 'saved' as const }, async discard() {} }
  }

  const storage = await navigator.storage?.getDirectory?.().catch(() => undefined)
  if (!storage) return limitedMemory(name)
  const temporary = `${spoolPrefix}${Date.now()}-${crypto.randomUUID()}.tmp`
  const handle = await storage.getFileHandle(temporary, { create: true }).catch(() => undefined)
  if (!handle || typeof handle.createWritable !== 'function') {
    if (handle) await storage.removeEntry(temporary).catch(() => undefined)
    return limitedMemory(name)
  }
  let stream: FileSystemWritableFileStream
  try { stream = await handle.createWritable() }
  catch { await storage.removeEntry(temporary).catch(() => undefined); return limitedMemory(name) }

  // A browser download has no completion callback. Keep its backing file
  // available through handoff and remove expired temporary files on later runs.
  void clearExpiredSpools(storage)
  return { stream: stream as WritableStream<Uint8Array>, async finish() { download(await handle.getFile(), name); return 'download' as const },
    async discard() { await storage.removeEntry(temporary).catch(() => undefined) } }
}

async function clearExpiredSpools(storage: FileSystemDirectoryHandle) {
  const directory = storage as FileSystemDirectoryHandle & { keys?: () => AsyncIterable<string> }
  if (!directory.keys) return
  try {
    for await (const name of directory.keys()) {
      const match = /^forma-backup-(\d{13})-[a-f0-9-]{36}\.tmp$/.exec(name)
      if (match && Date.now() - Number(match[1]) > 24 * 60 * 60 * 1000) await storage.removeEntry(name).catch(() => undefined)
    }
  } catch { /* Future backup attempts can retry unreferenced temp file cleanup. */ }
}
