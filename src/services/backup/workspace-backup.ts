import { z } from 'zod'
import { normalizeInvoiceNumber } from '../../domain/invoice/numbering'
import { issuedSchema } from '../persistence/issued-repository'
import { readWorkspaceCatalog } from '../persistence/workspace-catalog'
import { ensureWorkspaceFence, openWorkspaceData, persistRows, workspaceStores, type WorkspaceData, type WorkspaceStore } from '../persistence/workspace-data'
import { reviewWorkspace, restoreWorkspace, type RestoreDestination } from '../persistence/workspace-restore'
import { assertWorkspaceSession, withBackupOperation, withWorkspaceMaintenance, workspaceSession } from '../persistence/workspace-session'
import { binaryPath, checksum, extractRow, restoreRow, rowKey, rowsOf, verifyRelations } from './archive-records'
import { backupLimits, createZip, openZip } from './archive-zip'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const entrySchema = z.strictObject({ path: z.string().max(100), bytes: z.number().int().min(1).max(backupLimits.pdf), sha256: digest })
const manifestSchema = z.strictObject({
  format: z.literal('forma.workspace'), version: z.literal(1), createdAt: z.iso.datetime(),
  entries: z.array(entrySchema).max(backupLimits.entries - 1),
  counts: z.record(z.enum(workspaceStores), z.number().int().min(0).max(backupLimits.entries)),
})
type Entry = z.infer<typeof entrySchema>
export type BackupManifest = z.infer<typeof manifestSchema>
export type BackupProgress = (completed: number, total: number) => void
const utf8 = new TextEncoder()
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown

async function counts(data: WorkspaceData): Promise<BackupManifest['counts']> {
  const rows = await Promise.all(workspaceStores.map(async store => [store, await data.tables[store].count()] as const))
  return Object.fromEntries(rows) as BackupManifest['counts']
}

function totalRows(value: BackupManifest['counts']) { return Object.values(value).reduce((sum, count) => sum + count, 0) }

async function writeBackup(data: WorkspaceData, sink: WritableStream<Uint8Array>, signal?: AbortSignal, progress?: BackupProgress) {
  const zip = createZip(sink, signal)
  try {
    const inventory = await counts(data), fullCount = totalRows(inventory)
    if (fullCount + inventory.issued + inventory.assetBytes >= backupLimits.entries) throw new Error('This workspace has too many records for one backup.')
    await verifyRelations(data, signal)
    const manifest: BackupManifest = { format: 'forma.workspace', version: 1, createdAt: new Date().toISOString(), entries: [], counts: inventory }
    let done = 0, pixels = 0
    async function add(path: string, bytes: Uint8Array<ArrayBuffer>, max: number) {
      if (!bytes.length || bytes.length > max) throw new Error('A record or asset exceeds its backup limit.')
      manifest.entries.push({ path, bytes: bytes.length, sha256: await checksum(bytes) })
      await zip.add(path, bytes)
    }
    for (const store of workspaceStores) {
      for await (const { key, value } of rowsOf(data, store)) {
        signal?.throwIfAborted()
        if (rowKey(store, value) !== key) throw new Error('A local record does not match its storage key.')
        const record = await extractRow(store, value)
        pixels = accountPixels(store, record.row, pixels)
        const path = binaryPath(store, record.row)
        await add(`records/${store}/${done}.json`, utf8.encode(JSON.stringify(record.row)), backupLimits.record)
        if (path && record.bytes) await add(path, new Uint8Array(record.bytes), store === 'issued' ? backupLimits.pdf : backupLimits.asset)
        done++
        progress?.(done, fullCount)
      }
    }
    const bytes = utf8.encode(JSON.stringify(manifest))
    if (bytes.length > backupLimits.manifest) throw new Error('This workspace exceeds the backup manifest limit.')
    await zip.add('manifest.json', bytes)
    await zip.close()
    return manifest
  } catch (error) { await zip.abort(error).catch(() => undefined); throw error }
}

export function exportBackup(sink: WritableStream<Uint8Array>, previous: boolean, signal?: AbortSignal, progress?: BackupProgress) {
  return withBackupOperation(() => withWorkspaceMaintenance(async () => {
    const current = await workspaceSession()
    await assertWorkspaceSession(current)
    const state = await ensureWorkspaceFence()
    const id = previous ? state.previous : current
    if (!id) throw new Error('There is no retained recovery workspace available to back up.')
    const data = await openWorkspaceData(id)
    try { return await writeBackup(data, sink, signal, progress) }
    finally { data.close() }
  }, signal), signal).catch(async error => { await sink.abort(error).catch(() => undefined); throw error })
}

function recordStore(path: string) {
  if (!path.startsWith('records/')) return undefined
  return z.enum(workspaceStores).parse(path.split('/')[1])
}

function accountPixels(store: WorkspaceStore, raw: unknown, current: number) {
  if (store !== 'assetBytes') return current
  const { width, height } = z.object({ width: z.number().int().min(1).max(4096), height: z.number().int().min(1).max(4096) }).parse(raw)
  const pixels = current + width * height
  if (pixels > backupLimits.imagePixels) throw new Error('The workspace exceeds the cumulative decoded image limit.')
  return pixels
}

async function readBackup(file: Blob, signal?: AbortSignal) {
  const zip = await openZip(file, signal)
  try {
    const manifestBytes = await zip.read('manifest.json')
    const manifest = manifestSchema.parse(json(manifestBytes))
    const entries = new Map<string, Entry>()
    const counted = Object.fromEntries(workspaceStores.map(store => [store, 0])) as BackupManifest['counts']
    for (const entry of manifest.entries) {
      if (entry.path === 'manifest.json' || entries.has(entry.path) || zip.entries.get(entry.path)?.uncompressedSize !== entry.bytes) {
        throw new Error('The backup inventory has duplicate, missing or mismatched entries.')
      }
      entries.set(entry.path, entry)
      const store = recordStore(entry.path)
      if (store) counted[store]++
    }
    if (zip.entries.size !== entries.size + 1 || workspaceStores.some(store => counted[store] !== manifest.counts[store])) {
      throw new Error('The backup inventory does not match its record counts.')
    }
    const read = async (path: string) => {
      const entry = entries.get(path)
      if (!entry) throw new Error('A listed record is missing its required binary entry.')
      const payload = await zip.read(path)
      if (await checksum(payload) !== entry.sha256) throw new Error('A backup entry failed SHA-256 verification.')
      return payload
    }
    return { manifest, manifestHash: await checksum(manifestBytes), entries, read, close: zip.close }
  } catch (error) { await zip.close(); throw error }
}

function issuedIdentity(raw: unknown) {
  const row = issuedSchema.parse(raw)
  return { id: row.invoiceId, number: normalizeInvoiceNumber(row.snapshot.invoiceNumber), hash: row.sha256 }
}

export type BackupReview = { file: File; manifest: BackupManifest; manifestHash: string; destination: RestoreDestination;
  local: BackupManifest['counts']; conflicts: string[]; unreadableIssued: boolean; losesReservations: boolean }

export async function reviewBackup(file: File, signal?: AbortSignal): Promise<BackupReview> {
  const backup = await readBackup(file, signal)
  try {
    const incoming = new Map<string, { id: string; hash: string }>()
    const reservations = new Map<string, number>()
    for (const [path] of backup.entries) {
      const store = recordStore(path)
      if (store === 'issued') {
        const raw = json(await backup.read(path))
        const fields = z.object({ invoiceId: z.uuid(), sha256: digest, snapshot: z.object({ invoiceNumber: z.string().max(500) }) }).parse(raw)
        const number = normalizeInvoiceNumber(fields.snapshot.invoiceNumber)
        if (!number || incoming.has(number)) throw new Error('The backup has conflicting issued invoice numbers.')
        incoming.set(number, { id: fields.invoiceId, hash: fields.sha256 })
      } else if (store === 'metadata') {
        const { key, sequence } = z.object({ key: z.string().max(500), sequence: z.number().int().min(0).optional() }).parse(json(await backup.read(path)))
        if (key.startsWith('used-number:') || key.startsWith('counter:')) reservations.set(key, sequence ?? 0)
      }
    }
    const { destination, details } = await reviewWorkspace(async data => {
      const conflicts: string[] = []
      let unreadableIssued = false, losesReservations = false
      for await (const { value } of rowsOf(data, 'issued')) {
        signal?.throwIfAborted()
        try {
          const local = issuedIdentity(value), candidate = incoming.get(local.number)
          if (candidate && (candidate.id !== local.id || candidate.hash !== local.hash)) conflicts.push(local.number)
        } catch { unreadableIssued = true }
      }
      for await (const { key, value } of rowsOf(data, 'metadata')) {
        signal?.throwIfAborted()
        const sequence = key.startsWith('counter:') ? z.object({ sequence: z.number().int().min(0) }).safeParse(value).data?.sequence : 0
        if ((key.startsWith('used-number:') || key.startsWith('counter:')) && (sequence === undefined || (reservations.get(key) ?? -1) < sequence)) losesReservations = true
      }
      return { local: await counts(data), conflicts, unreadableIssued, losesReservations }
    }, signal)
    return { file, manifest: backup.manifest, manifestHash: backup.manifestHash, destination, ...details }
  } finally { await backup.close() }
}

export async function applyBackup(review: BackupReview, signal?: AbortSignal, progress?: BackupProgress) {
  if (review.conflicts.length) throw new Error('Resolve conflicting issued invoice numbers before restoring this backup.')
  const backup = await readBackup(review.file, signal)
  try {
    if (backup.manifestHash !== review.manifestHash) throw new Error('The selected backup changed. Review it again.')
    return await restoreWorkspace(review.destination, async data => {
      const consumed = new Set<string>()
      let done = 0, pixels = 0
      const total = totalRows(backup.manifest.counts)
      let batch: { store: WorkspaceStore; rows: unknown[]; bytes: number } | undefined
      async function flush() { if (batch) await persistRows(data, batch.store, batch.rows); batch = undefined }
      for (const [path, entry] of backup.entries) {
        signal?.throwIfAborted()
        const store = recordStore(path)
        if (!store) continue
        const raw = json(await backup.read(path))
        pixels = accountPixels(store, raw, pixels)
        const binary = binaryPath(store, raw)
        if (binary && consumed.has(binary)) throw new Error('A backup binary entry has more than one owner.')
        const row = await restoreRow(store, raw, binary ? await backup.read(binary) : undefined)
        consumed.add(path)
        if (binary) consumed.add(binary)
        if (batch && (batch.store !== store || batch.rows.length >= 32 || batch.bytes + entry.bytes > 1024 ** 2 || binary)) await flush()
        if (binary) await persistRows(data, store, [row])
        else {
          batch ??= { store, rows: [], bytes: 0 }
          batch.rows.push(row)
          batch.bytes += entry.bytes
        }
        progress?.(++done, total)
      }
      await flush()
      if (consumed.size !== backup.entries.size) throw new Error('The backup has unreferenced binary entries.')
      await verifyRelations(data, signal)
    }, signal)
  } finally { await backup.close() }
}

export async function backupStatus() {
  const [catalog, estimate, persistent] = await Promise.all([
    readWorkspaceCatalog(), navigator.storage?.estimate().catch(() => undefined), navigator.storage?.persisted().catch(() => undefined),
  ])
  return { catalog, estimate, persistent }
}
