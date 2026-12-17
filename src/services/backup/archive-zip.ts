import { BlobReader, Uint8ArrayReader, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js/lib/zip-core.js'

export const backupLimits = {
  archive: 1024 ** 3,
  directory: 8 * 1024 ** 2,
  manifest: 8 * 1024 ** 2,
  record: 4 * 1024 ** 2,
  pdf: 32 * 1024 ** 2,
  asset: 2_000_000,
  entries: 20_000,
  imagePixels: 512_000_000,
  memoryDownload: 64 * 1024 ** 2,
} as const

const permittedPath = /^(?:manifest\.json|records\/[A-Za-z]+\/[0-9]{1,5}\.json|(?:pdfs|assets)\/[a-f0-9-]{36,64}\.bin)$/

class BoundedBlobReader extends BlobReader {
  override readUint8Array(index: number, length: number) {
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(length) || index < 0 || length < 0 || length > backupLimits.directory) {
      throw new Error('The backup requests an invalid or oversized ZIP range.')
    }
    return super.readUint8Array(index, length)
  }
}

export async function openZip(file: Blob, signal?: AbortSignal) {
  if (file.size < 22 || file.size > backupLimits.archive) throw new Error('The backup exceeds the supported archive size or is truncated.')
  const end = new DataView(await file.slice(-22).arrayBuffer())
  const count = end.getUint16(10, true), length = end.getUint32(12, true), offset = end.getUint32(16, true)
  if (end.getUint32(0, true) !== 0x06054b50 || end.getUint32(4, true) !== 0 || end.getUint16(20, true) !== 0
    || count < 1 || count > backupLimits.entries || end.getUint16(8, true) !== count || length > backupLimits.directory || offset + length !== file.size - 22) {
    throw new Error('The backup has a malformed or unsupported ZIP directory.')
  }
  const zip = new ZipReader(new BoundedBlobReader(file), { strictness: 'strict', useWebWorkers: false })
  const entries = new Map<string, FileEntry>()
  let payloadBytes = 0
  try {
    for await (const entry of zip.getEntriesGenerator()) {
      signal?.throwIfAborted()
      const path = entry.filename
      if (entry.directory || entry.encrypted || entry.compressionMethod !== 0 || !permittedPath.test(path) || entries.has(path) || entries.size >= backupLimits.entries) {
        throw new Error('The backup contains an unsupported or duplicate ZIP entry.')
      }
      const max = path === 'manifest.json' ? backupLimits.manifest : path.startsWith('pdfs/') ? backupLimits.pdf : path.startsWith('assets/') ? backupLimits.asset : backupLimits.record
      const size = entry.uncompressedSize
      if (!Number.isSafeInteger(size) || size < 1 || size > max || entry.compressedSize !== size || (payloadBytes += size) > backupLimits.archive) {
        throw new Error('A backup entry exceeds the supported size or does not match its declared length.')
      }
      entries.set(path, entry)
    }
    if (zip.warnings?.length || entries.size !== count || !entries.has('manifest.json')) throw new Error('This ZIP is not a supported Forma backup.')
    return {
      entries,
      async read(path: string) {
        signal?.throwIfAborted()
        const entry = entries.get(path)
        if (!entry) throw new Error('A required backup entry is missing.')
        const output = new Uint8Array(entry.uncompressedSize)
        let offset = 0
        await entry.getData(new WritableStream<Uint8Array>({ write(chunk) {
          if (offset + chunk.length > output.length) throw new Error('A backup entry exceeded its declared size.')
          output.set(chunk, offset)
          offset += chunk.length
        } }), { checkSignature: true, signal, useWebWorkers: false })
        if (offset !== output.length) throw new Error('A backup entry ended before its declared size.')
        return output
      },
      close: () => zip.close(),
    }
  } catch (error) { await zip.close(); throw error }
}

export function createZip(sink: WritableStream<Uint8Array>, signal?: AbortSignal) {
  const target = sink.getWriter()
  let archiveBytes = 0
  let entries = 0
  const zip = new ZipWriter(new WritableStream<Uint8Array>({ async write(chunk) {
    signal?.throwIfAborted()
    archiveBytes += chunk.length
    if (archiveBytes > backupLimits.archive) throw new Error('This workspace exceeds the supported backup size.')
    await target.write(chunk)
  } }), { level: 0, useWebWorkers: false, bufferedWrite: false, zip64: false })
  return {
    async add(path: string, bytes: Uint8Array) {
      signal?.throwIfAborted()
      if (++entries > backupLimits.entries) throw new Error('This workspace has too many backup entries.')
      await zip.add(path, new Uint8ArrayReader(bytes), { signal })
    },
    async close() {
      try { await zip.close(); await target.close() }
      catch (error) { await target.abort(error).catch(() => undefined); throw error }
    },
    abort: (reason: unknown) => target.abort(reason),
  }
}
