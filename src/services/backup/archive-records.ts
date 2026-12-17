import { z } from 'zod'
import { invoiceDraftSchema } from '../../domain/invoice/model'
import { normalizeInvoiceNumber } from '../../domain/invoice/numbering'
import { savedPartySchema } from '../../domain/invoice/parties'
import { templateRecordSchema, type DesignSnapshotV2 } from '../../domain/template/model'
import { rasterSchema, resourceSchema, type DesignResource } from '../../domain/template/resources'
import { assetLibrarySchema, imageBytes, validateRaster } from '../persistence/assets'
import { invoiceCheckpointSchema, invoiceMetadataSchema } from '../persistence/invoice-repository'
import { issuedSchema, replacementSchema, voidSchema } from '../persistence/issued-repository'
import { readStoredInvoice, storedInvoice } from '../persistence/stored-invoice'
import { templateCheckpointSchema } from '../persistence/template-repository'
import { type WorkspaceData, type WorkspaceStore } from '../persistence/workspace-data'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const rasterMetadata = resourceSchema.extend({ schemaVersion: z.literal(1) })

export async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

function metadata(raw: unknown) {
  const key = z.object({ key: z.string().max(500) }).parse(raw).key
  if (key === 'default-business') return z.strictObject({ key: z.literal(key), id: z.uuid() }).parse(raw)
  if (key.startsWith('void:')) {
    const entry = voidSchema.parse(raw)
    if (key !== `void:${entry.invoiceId}`) throw new Error('The void record key does not match its invoice.')
    return entry
  }
  const row = invoiceMetadataSchema.parse(raw)
  const identity = key.slice(key.indexOf(':') + 1)
  const valid = row.kind === 'counter' ? /^counter:[1-9][0-9]{0,3}$/.test(key)
    : row.kind === 'number' ? key.startsWith('used-number:') && identity !== '' && identity === normalizeInvoiceNumber(identity)
      : /^(?:template-deleted|deleted):/.test(key) && z.uuid().safeParse(identity).success
  if (!valid) throw new Error('A numbering or deletion record is invalid.')
  return row
}

export function validateRow(store: WorkspaceStore, raw: unknown) {
  switch (store) {
    case 'invoices': return storedInvoice(readStoredInvoice(raw))
    case 'recovery': return invoiceCheckpointSchema.parse(raw)
    case 'metadata': return metadata(raw)
    case 'templates': {
      const value = templateRecordSchema.parse(raw)
      if (value.revision < 1) throw new Error('An uncommitted template was found.')
      return value
    }
    case 'templateRecovery': return templateCheckpointSchema.parse(raw)
    case 'parties': {
      const value = savedPartySchema.parse(raw)
      if (value.revision < 1) throw new Error('An uncommitted profile or client was found.')
      return value
    }
    case 'issued': return issuedSchema.parse(raw)
    case 'replacements': return replacementSchema.parse(raw)
    case 'assetBytes': return rasterSchema.parse(raw)
    case 'assetLibrary': return assetLibrarySchema.parse(raw)
  }
}

export function binaryPath(store: WorkspaceStore, raw: unknown): string | undefined {
  if (store === 'issued') return `pdfs/${z.object({ invoiceId: z.uuid() }).parse(raw).invoiceId}.bin`
  if (store === 'assetBytes') return `assets/${z.object({ id: sha256Schema }).parse(raw).id}.bin`
}

export async function extractRow(store: WorkspaceStore, raw: unknown) {
  if (store === 'issued') {
    const { pdf, ...row } = issuedSchema.parse(raw)
    const bytes = pdf instanceof Blob ? new Uint8Array(await pdf.arrayBuffer()) : new Uint8Array(pdf)
    await verifyPdf(bytes, row.sha256)
    return { row, bytes }
  }
  if (store === 'assetBytes') {
    const { dataUrl, ...row } = await validateRaster(raw)
    return { row, bytes: imageBytes(dataUrl) }
  }
  return { row: validateRow(store, raw) }
}

async function verifyPdf(bytes: Uint8Array<ArrayBuffer>, digest: string) {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-' || await checksum(bytes) !== digest) {
    throw new Error('An issued PDF failed its integrity check.')
  }
}

export async function restoreRow(store: WorkspaceStore, raw: unknown, bytes?: Uint8Array<ArrayBuffer>) {
  if (store === 'issued' && bytes) {
    const candidate = z.object({ sha256: sha256Schema }).parse(raw)
    const fields = z.record(z.string(), z.unknown()).parse(raw)
    if ('pdf' in fields) throw new Error('An issued backup record has unexpected inline bytes.')
    await verifyPdf(bytes, candidate.sha256)
    return issuedSchema.parse({ ...fields, pdf: bytes })
  }
  if (store === 'assetBytes' && bytes) {
    const record = rasterMetadata.parse(raw)
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(new Blob([bytes], { type: record.mime }))
    })
    return validateRaster({ ...record, dataUrl: base64 })
  }
  return validateRow(store, raw)
}

export async function* rowsOf(data: WorkspaceData, store: WorkspaceStore) {
  const table = data.tables[store]
  let after: string | undefined
  for (;;) {
    const batch = await (after === undefined ? table.toCollection() : table.where(':id').above(after)).limit(100).primaryKeys()
    if (!batch.length) break
    for (const key of batch) yield { key, value: await table.get(key) }
    after = batch.at(-1)
  }
}

export function rowKey(store: WorkspaceStore, raw: unknown): string {
  const field = store === 'metadata' ? 'key' : store === 'issued' || store === 'recovery' ? 'invoiceId'
    : store === 'templateRecovery' ? 'templateId' : store === 'replacements' ? 'sourceId' : 'id'
  return z.object({ [field]: z.string() }).parse(raw)[field]!
}

export async function verifyRelations(data: WorkspaceData, signal?: AbortSignal) {
  const { tables } = data
  const assets = new Map<string, DesignResource>()
  async function requireAssets(design: DesignSnapshotV2) {
    for (const ref of design.resources ?? []) {
      if (!assets.has(ref.id)) {
        const { id, name, purpose, mime, width, height } = rasterSchema.parse(await tables.assetBytes.get(ref.id))
        assets.set(ref.id, { id, name, purpose, mime, width, height })
      }
      const record = assets.get(ref.id)!
      if (ref.mime !== record.mime || ref.width !== record.width || ref.height !== record.height) throw new Error('A saved image reference does not match its vault entry.')
    }
  }
  const invoiceDesign = (value: z.infer<typeof invoiceDraftSchema>) => value.schemaVersion === 2 ? requireAssets(value.design) : undefined
  const issuedNumbers = new Set<string>()
  const replacementTargets = new Set<string>()
  const replacements = new Map<string, string>()
  for (const store of ['invoices', 'recovery', 'templates', 'templateRecovery', 'assetLibrary', 'issued', 'replacements', 'metadata'] as const) {
    for await (const { key, value } of rowsOf(data, store)) {
      signal?.throwIfAborted()
      if (rowKey(store, value) !== key) throw new Error('A backup record identity does not match its storage key.')
      switch (store) {
        case 'invoices': {
          if (await tables.metadata.get(`deleted:${key}`)) throw new Error('A live invoice also has a deleted identity.')
          await invoiceDesign(readStoredInvoice(value))
          break
        }
        case 'recovery': {
          const row = invoiceCheckpointSchema.parse(value), current = readStoredInvoice(await tables.invoices.get(key))
          if (current.revision !== row.revision + 1 || current.createdAt !== row.draft.createdAt) throw new Error('An invoice checkpoint does not match its committed invoice.')
          await invoiceDesign(row.draft)
          break
        }
        case 'templates': {
          if (await tables.metadata.get(`template-deleted:${key}`)) throw new Error('A live template also has a deleted identity.')
          await requireAssets(templateRecordSchema.parse(value).design)
          break
        }
        case 'templateRecovery': {
          const row = templateCheckpointSchema.parse(value), current = templateRecordSchema.parse(await tables.templates.get(key))
          if (current.revision !== row.revision + 1 || current.createdAt !== row.template.createdAt) throw new Error('A template checkpoint does not match its committed template.')
          await requireAssets(row.template.design)
          break
        }
        case 'assetLibrary': if (!await tables.assetBytes.where(':id').equals(key).firstKey()) throw new Error('A library asset has no vault bytes.'); break
        case 'issued': {
          const row = issuedSchema.parse(value), draft = readStoredInvoice(await tables.invoices.get(key))
          const number = normalizeInvoiceNumber(draft.invoiceNumber)
          if (JSON.stringify(draft) !== JSON.stringify(row.snapshot) || !await tables.metadata.where(':id').equals(`used-number:${number}`).firstKey() || issuedNumbers.has(number)) {
            throw new Error('An issued invoice has a conflicting snapshot or number reservation.')
          }
          issuedNumbers.add(number)
          await invoiceDesign(row.snapshot)
          break
        }
        case 'replacements': {
          const row = replacementSchema.parse(value)
          if (row.sourceId === row.targetId || replacementTargets.has(row.targetId) || !await tables.issued.where(':id').equals(row.sourceId).firstKey()
            || !await tables.metadata.where(':id').equals(`void:${row.sourceId}`).firstKey()
            || !(await tables.invoices.where(':id').equals(row.targetId).firstKey() || await tables.metadata.where(':id').equals(`deleted:${row.targetId}`).firstKey())) {
            throw new Error('A replacement does not match its issued source or target identity.')
          }
          replacementTargets.add(row.targetId)
          replacements.set(row.sourceId, row.targetId)
          break
        }
        case 'metadata': {
          const row = metadata(value)
          if ('invoiceId' in row && !await tables.issued.where(':id').equals(row.invoiceId).firstKey()) throw new Error('A void has no issued invoice.')
          if ('id' in row && savedPartySchema.parse(await tables.parties.get(row.id)).kind !== 'business') throw new Error('The default business profile is invalid.')
        }
      }
    }
  }
  const checked = new Set<string>()
  for (const source of replacements.keys()) {
    const chain = new Set<string>()
    let current: string | undefined = source
    while (current && !checked.has(current)) {
      if (chain.has(current)) throw new Error('An invoice replacement chain contains a cycle.')
      chain.add(current)
      current = replacements.get(current)
    }
    for (const id of chain) checked.add(id)
  }
}
