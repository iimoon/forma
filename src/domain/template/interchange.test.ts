import { describe, expect, it } from 'vitest'
import { starterDesign } from './snapshots'
import { INVTHEME_LIMITS, PortableAssetBudget, readInvtheme, validateInvtheme, writeInvtheme, type Invtheme } from './interchange'

const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const id = 'a'.repeat(64)

function packet(): Invtheme {
  const design = starterDesign('editorial', 'portable')
  design.resources = [{ id, name: 'Mark', purpose: 'logo', mime: 'image/png', width: 1, height: 1 }]
  return { format: 'forma.invtheme', version: 1, name: 'Editorial copy', design, assets: [{ id, base64 }] }
}

describe('portable template v1', () => {
  it('rejects executable properties at every declarative boundary', () => {
    const value = packet()
    expect(() => validateInvtheme({ ...value, script: 'alert(1)' })).toThrow()
    expect(() => validateInvtheme({ ...value, design: { ...value.design, onload: 'alert(1)' } })).toThrow()
    expect(() => validateInvtheme({ ...value, assets: [{ ...value.assets[0], url: 'https://example.invalid/a.png' }] })).toThrow()
  })
  it('round-trips the design and embedded resource with the same importer limits', async () => {
    const value = packet()
    expect(await readInvtheme(writeInvtheme(value))).toEqual(value)
  })

  it('round-trips Freeform frames and palette links without flattening the design', async () => {
    const design = starterDesign('atelier', 'portable-freeform')
    design.palette = [{ id: 'ink', name: 'Ink', color: design.typography.color }]
    design.colorLinks = [{ slot: 'typography.color', tokenId: 'ink' }]
    const value: Invtheme = { format: 'forma.invtheme', version: 1, name: 'Atelier', design, assets: [] }
    expect(await readInvtheme(writeInvtheme(value))).toEqual(value)
  })

  it('rejects version drift, unknown content, remote sources and broken asset references', () => {
    const value = packet()
    expect(() => validateInvtheme({ ...value, version: 2 })).toThrow('version')
    expect(() => validateInvtheme({ ...value, invoice: { seller: 'Private' } })).toThrow('unsupported')
    expect(() => validateInvtheme({ ...value, assets: [{ id, base64: 'https://example.org/a.png' }] })).toThrow('Base64')
    expect(() => validateInvtheme({ ...value, assets: [] })).toThrow('missing')
    expect(() => validateInvtheme({ ...value, assets: [...value.assets, ...value.assets] })).toThrow('duplicated')
    value.design.resources![0]!.width = 2
    expect(() => validateInvtheme(value)).toThrow('declared dimensions')
  })

  it('applies file, decoded byte and cumulative pixel limits independently', async () => {
    await expect(readInvtheme(new Blob([new Uint8Array(INVTHEME_LIMITS.fileBytes + 1)]))).rejects.toThrow('16 MiB')
    await expect(readInvtheme(new Blob([new Uint8Array([0xff])]))).rejects.toThrow('UTF-8')
    const bytes = new PortableAssetBudget()
    const encoded = 'A'.repeat(2_666_667) + '='
    for (let index = 0; index < 6; index++) bytes.add(encoded, 1, 1)
    expect(() => bytes.add('AA==', 1, 1)).toThrow('12 MB')
    const pixels = new PortableAssetBudget()
    for (let index = 0; index < 4; index++) pixels.add(base64, 4000, 2000)
    expect(() => pixels.add(base64, 1, 1)).toThrow('32 megapixel')
  })
})
