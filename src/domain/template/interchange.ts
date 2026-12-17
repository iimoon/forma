import { z } from 'zod'
import { designSnapshotV2Schema } from './model'
import { rasterDimensions } from './raster-header'

export const INVTHEME_LIMITS = Object.freeze({
  fileBytes: 16 * 1024 * 1024,
  assetBytes: 2_000_000,
  totalAssetBytes: 12_000_000,
  totalPixels: 32_000_000,
  resources: 30,
})

const envelope = z.strictObject({
  format: z.literal('forma.invtheme'),
  version: z.literal(1),
  name: z.string().trim().min(1).max(100),
  design: designSnapshotV2Schema,
  assets: z.array(z.strictObject({
    id: z.string().regex(/^[a-f0-9]{64}$/),
    base64: z.string().min(4).max(4 * Math.ceil(INVTHEME_LIMITS.assetBytes / 3)),
  })).max(INVTHEME_LIMITS.resources),
})

export type Invtheme = z.infer<typeof envelope>
export class InvthemeError extends Error {}

export function base64ByteLength(value: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new InvthemeError('An embedded image has invalid Base64 data.')
  }
  return value.length / 4 * 3 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0)
}

export class PortableAssetBudget {
  private bytes = 0
  private pixels = 0

  add(base64: string, width: number, height: number) {
    const bytes = base64ByteLength(base64)
    if (bytes > INVTHEME_LIMITS.assetBytes) throw new InvthemeError('Each embedded image must be 2 MB or smaller.')
    this.bytes += bytes
    this.pixels += width * height
    if (this.bytes > INVTHEME_LIMITS.totalAssetBytes) throw new InvthemeError('Embedded images exceed the 12 MB total limit.')
    if (this.pixels > INVTHEME_LIMITS.totalPixels) throw new InvthemeError('Embedded images exceed the 32 megapixel total limit.')
  }
}

export function validateInvtheme(value: unknown): Invtheme {
  if (value && typeof value === 'object' && 'format' in value && value.format === 'forma.invtheme' &&
    'version' in value && value.version !== 1) throw new InvthemeError('This template file version is unsupported.')
  const result = envelope.safeParse(value)
  if (!result.success) throw new InvthemeError('This file contains invalid or unsupported template settings.')
  const packet = result.data
  const refs = new Map(packet.design.resources?.map(ref => [ref.id, ref]))
  const ids = new Set<string>()
  const budget = new PortableAssetBudget()
  for (const asset of packet.assets) {
    const ref = refs.get(asset.id)
    if (!ref || ids.has(asset.id)) throw new InvthemeError('An embedded image is duplicated or has no matching resource reference.')
    ids.add(asset.id)
    budget.add(asset.base64, ref.width, ref.height)
  }
  if (ids.size !== refs.size) throw new InvthemeError('The file is missing an embedded image.')

  // Check every header before any browser image decoder allocates a surface.
  for (const asset of packet.assets) {
    const ref = refs.get(asset.id)!
    const decoded = atob(asset.base64)
    if (btoa(decoded) !== asset.base64) throw new InvthemeError('An embedded image has noncanonical Base64 data.')
    let dimensions
    try {
      dimensions = rasterDimensions(Uint8Array.from(decoded, character => character.charCodeAt(0)), ref.mime)
    } catch {
      throw new InvthemeError('An embedded image is corrupt or exceeds the image dimensions limit.')
    }
    if (dimensions.width !== ref.width || dimensions.height !== ref.height) {
      throw new InvthemeError('An embedded image does not match its declared dimensions.')
    }
  }
  return packet
}

function checkFileSize(size: number) {
  if (!size || size > INVTHEME_LIMITS.fileBytes) throw new InvthemeError('Choose a nonempty template file up to 16 MiB.')
}

export async function readInvtheme(file: Blob): Promise<Invtheme> {
  checkFileSize(file.size)
  let value: unknown
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    value = JSON.parse(text, (key, entry: unknown) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Unsupported key')
      return entry
    })
  } catch {
    throw new InvthemeError('This file is not valid UTF-8 template JSON.')
  }
  return validateInvtheme(value)
}

export function writeInvtheme(value: Invtheme): Blob {
  const blob = new Blob([JSON.stringify(validateInvtheme(value))], { type: 'application/json' })
  checkFileSize(blob.size)
  return blob
}
