import { expect, it } from 'vitest'
import { backupLimits, createZip, openZip } from './archive-zip'

async function archive(path = 'manifest.json') {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const writer = createZip(new WritableStream<Uint8Array>({ write(chunk) { chunks.push(new Uint8Array(chunk)) } }))
  await writer.add(path, new TextEncoder().encode('{}'))
  await writer.close()
  return new Blob(chunks)
}

it('rejects traversal, absolute and unrecognized archive paths', async () => {
  for (const path of ['../manifest.json', '/manifest.json', 'assets/../../manifest.json', 'script.js']) {
    await expect(openZip(await archive(path))).rejects.toThrow()
  }
})

it('rejects truncated directories, missing manifests and oversized archives before payload admission', async () => {
  const file = await archive()
  await expect(openZip(file.slice(0, -1))).rejects.toThrow()
  await expect(openZip(await archive('records/invoices/0.json'))).rejects.toThrow()
  const oversized = new Blob()
  Object.defineProperty(oversized, 'size', { value: backupLimits.archive + 1 })
  await expect(openZip(oversized)).rejects.toThrow()
})

it('refuses encrypted, compressed and inconsistent directory entries', async () => {
  const original = new Uint8Array(await (await archive()).arrayBuffer())
  const central = original.findIndex((_value, i) => original[i] === 0x50 && original[i + 1] === 0x4b && original[i + 2] === 1 && original[i + 3] === 2)
  expect(central).toBeGreaterThan(0)
  for (const [field, value] of [[8, 1], [10, 8], [20, 99]] as const) {
    const changed = new Uint8Array(original)
    new DataView(changed.buffer).setUint16(central + field, value, true)
    await expect(openZip(new Blob([changed]))).rejects.toThrow()
  }
})

it('checks payload CRC and honors cancellation', async () => {
  const bytes = new Uint8Array(await (await archive()).arrayBuffer())
  const header = new DataView(bytes.buffer)
  const start = 30 + header.getUint16(26, true) + header.getUint16(28, true)
  bytes[start] = bytes[start]! ^ 1
  const reader = await openZip(new Blob([bytes]))
  try { await expect(reader.read('manifest.json')).rejects.toThrow() }
  finally { await reader.close() }
  const controller = new AbortController()
  controller.abort()
  await expect(openZip(await archive(), controller.signal)).rejects.toThrow()
})
