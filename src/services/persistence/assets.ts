import Dexie, { type Table } from 'dexie'
import { rasterSchema, resourceSchema, type RasterResource, type DesignResource } from '../../domain/template/resources'
import { rasterDimensions } from '../../domain/template/raster-header'
import { fencedAssetStores, fencedAssetVersion } from './legacy-fence'
import { workspaceNames } from './workspace-catalog'
import { assertWorkspaceSession, workspaceMutation, workspaceSession } from './workspace-session'
import { workspaceMarker } from './workspace-native'
// Independent content-addressed vault: no changes to invoice transactions.
// Bytes are never deleted by library removal; old snapshots/history remain valid.
export async function openAssetVault(id: string) {
  const name = workspaceNames(id).assets
  let db = new Dexie(name)
  db.version(1).stores({ bytes: 'id', library: 'id', ...(id !== 'legacy' ? { [workspaceMarker]: '' } : {}) })
  try {
    await db.open()
    if (id === 'legacy' && db.backendDB().version === fencedAssetVersion) {
      db.close()
      db = new Dexie(name)
      await db.open()
      return { db, bytes: db.table<unknown, string>(fencedAssetStores.bytes), library: db.table<unknown, string>(fencedAssetStores.library) }
    }
    if (db.backendDB().version !== 10) throw new Error('The local asset vault version is unsupported.')
    return { db, bytes: db.table<unknown, string>('bytes'), library: db.table<unknown, string>('library') }
  } catch (error) { db.close(); throw error }
}

async function withVault<T>(mode: 'read' | 'write', run: (vault: Awaited<ReturnType<typeof openAssetVault>>) => Promise<T>) {
  const id = await workspaceSession()
  const runWithVault = async () => {
    const vault = await openAssetVault(id)
    try { return await run(vault) }
    finally { vault.db.close() }
  }
  if (mode === 'write') return workspaceMutation(id, runWithVault)
  await assertWorkspaceSession(id)
  return runWithVault()
}
export async function imageIdentity(bytes: Uint8Array) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))).map(value => value.toString(16).padStart(2, '0')).join('') }
export function imageBytes(dataUrl: string) { return Uint8Array.from(atob(dataUrl.split(',')[1] ?? ''), value => value.charCodeAt(0)) }
const verified = new Map<string, Promise<RasterResource>>()
export const assetLibrarySchema = resourceSchema.pick({ id: true, name: true, purpose: true }).strict()
async function decodeRaster(input: unknown) {
  const asset = rasterSchema.parse(input), bytes = imageBytes(asset.dataUrl)
  if (!asset.dataUrl.startsWith(`data:${asset.mime};base64,`)) throw new Error('Image MIME and encoded source do not agree.')
  if (bytes.length > 2000000 || await imageIdentity(bytes) !== asset.id) throw new Error('Image bytes are corrupt or do not match their immutable identity.')
  const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71, jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if ((asset.mime === 'image/png' && !png) || (asset.mime === 'image/jpeg' && !jpeg)) throw new Error('Image signature does not match its MIME type.')
  const dimensions = rasterDimensions(bytes, asset.mime)
  if (dimensions.width !== asset.width || dimensions.height !== asset.height) throw new Error('Image dimensions do not match its reference.')
  const bitmap = await createImageBitmap(new Blob([bytes], { type: asset.mime }))
  if (bitmap.width !== asset.width || bitmap.height !== asset.height || bitmap.width * bitmap.height > 8000000) {
    bitmap.close(); throw new Error('Image dimensions are invalid.')
  }
  return { asset, bitmap }
}

export async function validateRaster(input: unknown): Promise<RasterResource> {
  const { asset, bitmap } = await decodeRaster(input)
  bitmap.close()
  return asset
}

export async function normalizePortableRaster(input: RasterResource): Promise<RasterResource> {
  const { asset, bitmap } = await decodeRaster(input)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d'); if (!context) throw new Error('Image normalization is unavailable.')
    context.drawImage(bitmap, 0, 0)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob || blob.size > 2000000) throw new Error('An embedded image exceeds 2 MB after normalization.')
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('The normalized image could not be read.'))
      reader.readAsDataURL(blob)
    })
    return rasterSchema.parse({ ...asset, id: await imageIdentity(new Uint8Array(await blob.arrayBuffer())), mime: 'image/png', dataUrl })
  } finally { bitmap.close(); canvas.width = 0; canvas.height = 0 }
}

export async function readPortableRaster(reference: DesignResource): Promise<RasterResource> {
  return withVault('read', async ({ bytes }) => {
    const stored = rasterSchema.parse(await bytes.get(reference.id))
    if (stored.id !== reference.id || stored.mime !== reference.mime || stored.width !== reference.width || stored.height !== reference.height) {
      throw new Error('Image metadata does not match the saved design.')
    }
    return { ...stored, ...reference }
  })
}

async function putImmutableImage(table: Table<unknown, string>, record: RasterResource) {
  const existing = await table.get(record.id)
  if (existing === undefined) { await table.add(record); return }
  const parsed = rasterSchema.safeParse(existing)
  if (!parsed.success || parsed.data.id !== record.id || parsed.data.dataUrl !== record.dataUrl || parsed.data.mime !== record.mime || parsed.data.width !== record.width || parsed.data.height !== record.height) {
    throw new Error('An existing asset with this identity is corrupt. Original bytes were retained.')
  }
}

// The caller supplies already decoded and normalized assets. Library visibility
// remains separate, including for a previously hidden image with the same hash.
export async function storePortableRasters(records: readonly RasterResource[]) {
  if (!records.length) return
  await withVault('write', ({ db, bytes }) => db.transaction('rw', bytes, async () => {
    for (const record of records) await putImmutableImage(bytes, record)
  }))
}
export async function importRaster(file: File, purpose: DesignResource['purpose']): Promise<RasterResource> {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size < 1 || file.size > 2000000) throw new Error('Choose a PNG/JPEG image up to 2 MB.')
  const input = new Uint8Array(await file.arrayBuffer()), png = input[0] === 137 && input[1] === 80 && input[2] === 78 && input[3] === 71, jpeg = input[0] === 255 && input[1] === 216 && input[2] === 255
  if ((file.type === 'image/png' && !png) || (file.type === 'image/jpeg' && !jpeg)) throw new Error('The file bytes do not match PNG/JPEG.')
  rasterDimensions(input, file.type)
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    if (bitmap.width > 4096 || bitmap.height > 4096 || bitmap.width * bitmap.height > 8000000) throw new Error('Use an image at most 4096 px per side and 8 megapixels.')
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d'); if (!context) throw new Error('Image normalization is unavailable.')
    context.drawImage(bitmap, 0, 0)
    // Re-encode pixels: strip EXIF and other uploaded metadata, preserve alpha.
    const dataUrl = canvas.toDataURL('image/png'), bytes = imageBytes(dataUrl)
    if (bytes.length > 2000000) throw new Error('Normalized image exceeds 2 MB. Resize it before importing.')
    const record = await validateRaster({ id: await imageIdentity(bytes), name: file.name.slice(0, 100) || 'Image', purpose, mime: 'image/png', width: canvas.width, height: canvas.height, dataUrl })
    await withVault('write', ({ db, bytes, library }) => db.transaction('rw', bytes, library, async () => {
      await putImmutableImage(bytes, record)
      await library.put({ id: record.id, name: record.name, purpose })
    }))
    return record
  } finally { bitmap.close() }
}
export function listAssets(): Promise<RasterResource[]> {
  return withVault('read', async ({ bytes, library }) => {
    const rows = await library.toArray(), result: RasterResource[] = []
    for (const value of rows) {
      const row = assetLibrarySchema.parse(value), raw = await bytes.get(row.id)
      if (!raw) throw new Error('Local asset bytes are missing. Existing references were retained.')
      result.push(rasterSchema.parse({ ...await validateRaster(raw), name: row.name, purpose: row.purpose }))
    }
    return result
  })
}
export function hideAsset(id: string) { return withVault('write', ({ library }) => library.delete(id)) }
export async function hydrateAssets(resources: readonly DesignResource[] = [], fresh = false): Promise<RasterResource[]> {
  if (!resources.length) return []
  return withVault('read', async ({ bytes }) => {
    const result: RasterResource[] = []
    for (const reference of resources) {
      if (fresh) verified.delete(reference.id)
      if (verified.size >= 32 && !verified.has(reference.id)) verified.delete(verified.keys().next().value!)
      if (!verified.has(reference.id)) {
        const raw = await bytes.get(reference.id); if (!raw) continue
        const promise = validateRaster(raw); verified.set(reference.id, promise); void promise.catch(() => verified.delete(reference.id))
      }
      try { const asset = await verified.get(reference.id)!; if (asset.mime === reference.mime && asset.width === reference.width && asset.height === reference.height) result.push({ ...asset, ...reference }) } catch {/* Missing/corrupt bytes become explicit renderer diagnostics. */ }
    }
    return result
  })
}
