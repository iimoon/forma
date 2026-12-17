import { colorSlots } from '../../domain/template/color-slots'
import { InvthemeError, PortableAssetBudget, readInvtheme, writeInvtheme } from '../../domain/template/interchange'
import { designSnapshotV2Schema, templateRecordSchema, type DesignSnapshotV2, type TemplateRecord } from '../../domain/template/model'
import { resourceSchema, type RasterResource } from '../../domain/template/resources'
import { duplicateDesign } from '../../domain/template/snapshots'
import { normalizePortableRaster, readPortableRaster, storePortableRasters } from '../../services/persistence/assets'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'

function base64(asset: RasterResource) {
  return asset.dataUrl.slice(asset.dataUrl.indexOf(',') + 1)
}

async function normalizeImages(images: AsyncIterable<RasterResource>, signal: AbortSignal) {
  const inputBudget = new PortableAssetBudget(), outputBudget = new PortableAssetBudget()
  const normalized = new Map<string, RasterResource>(), identities = new Set<string>()
  for await (const image of images) {
    signal.throwIfAborted()
    inputBudget.add(base64(image), image.width, image.height)
    let result: RasterResource
    try { result = await normalizePortableRaster(image) }
    catch { throw new InvthemeError(`“${image.name}” is damaged or exceeds the portable image limits.`) }
    signal.throwIfAborted()
    outputBudget.add(base64(result), result.width, result.height)
    if (identities.has(result.id)) {
      throw new InvthemeError('Two image entries have the same normalized pixels. Use one shared resource entry and try again.')
    }
    identities.add(result.id)
    normalized.set(image.id, result)
  }
  return normalized
}

function remapImages(design: DesignSnapshotV2, images: ReadonlyMap<string, RasterResource>) {
  if (!design.resources?.length) return design
  return designSnapshotV2Schema.parse({
    ...design,
    resources: design.resources.map(ref => {
      const { id, name, purpose, mime, width, height } = images.get(ref.id)!
      return resourceSchema.parse({ id, name, purpose, mime, width, height })
    }),
    decorations: design.decorations.map(element => element.kind === 'image'
      ? { ...element, resourceId: images.get(element.resourceId)!.id }
      : element),
  })
}

export function designForSharing(design: DesignSnapshotV2, selectedResources: ReadonlySet<string>, selectedText: ReadonlySet<string>) {
  const filtered = {
    ...design,
    id: 'portable-design',
    resources: design.resources?.filter(ref => selectedResources.has(ref.id)),
    decorations: design.decorations.filter(element => {
      if (element.kind === 'image') return selectedResources.has(element.resourceId)
      if (element.kind === 'text') return selectedText.has(element.id)
      return true
    }),
  }
  const slots = colorSlots(filtered)
  return designSnapshotV2Schema.parse({ ...filtered, colorLinks: filtered.colorLinks?.filter(link => slots.has(link.slot)) })
}

export async function prepareTemplateDownload(name: string, design: DesignSnapshotV2, signal: AbortSignal) {
  async function* assets() {
    for (const ref of design.resources ?? []) {
      signal.throwIfAborted()
      try { yield await readPortableRaster(ref) }
      catch { throw new InvthemeError(`“${ref.name}” is missing or damaged. Remove it from this export or restore the original image.`) }
    }
  }
  const images = await normalizeImages(assets(), signal)
  const portable = remapImages(design, images)
  const blob = writeInvtheme({ format: 'forma.invtheme', version: 1, name, design: portable,
    assets: [...images.values()].map(image => ({ id: image.id, base64: base64(image) })) })
  return { blob, name, design: portable, images: [...images.values()] }
}

export async function prepareTemplateImport(file: Blob, signal: AbortSignal) {
  const packet = await readInvtheme(file)
  const references = new Map(packet.design.resources?.map(ref => [ref.id, ref]))
  async function* assets() {
    for (const asset of packet.assets) {
      const ref = references.get(asset.id)!
      yield { ...ref, schemaVersion: 1 as const, dataUrl: `data:${ref.mime};base64,${asset.base64}` }
    }
  }
  const images = await normalizeImages(assets(), signal)
  signal.throwIfAborted()
  const now = new Date().toISOString()
  const record = templateRecordSchema.parse({ schemaVersion: 1, id: crypto.randomUUID(), revision: 0,
    name: packet.name, createdAt: now, updatedAt: now, design: duplicateDesign(remapImages(packet.design, images), crypto.randomUUID()) })
  return { record, images: [...images.values()] }
}

export async function commitTemplateImport(repository: LocalTemplateRepository, prepared: Awaited<ReturnType<typeof prepareTemplateImport>>) {
  // Separate databases. A failed record commit can leave verified bytes, which
  // are safe to reuse when the same prepared import is retried.
  await storePortableRasters(prepared.images)
  return repository.create(prepared.record)
}

export function duplicateTemplateRecord(source: TemplateRecord): TemplateRecord {
  const now = new Date().toISOString()
  return templateRecordSchema.parse({ schemaVersion: 1, id: crypto.randomUUID(), revision: 0,
    name: `${source.name.slice(0, 95).trimEnd()} copy`, createdAt: now, updatedAt: now,
    design: duplicateDesign(source.design, crypto.randomUUID()) })
}
