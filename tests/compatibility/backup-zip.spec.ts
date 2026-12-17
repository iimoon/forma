import { test, expect } from '@playwright/test'
import { build } from 'vite'
import { gzipSync } from 'node:zlib'
import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Writable } from 'node:stream'
import type * as BackupZip from '../../src/services/backup/archive-zip'
import { createZip } from '../../src/services/backup/archive-zip'

declare global { interface Window { FormaZip: typeof BackupZip } }

let script: string
test.use({ serviceWorkers: 'block' })

test.beforeAll(async () => {
  const buildResult = await build({ configFile: false, logLevel: 'silent', build: {
    write: false, minify: true, lib: { entry: 'src/services/backup/archive-zip.ts', name: 'FormaZip', formats: ['iife'] },
  } })
  const output = (Array.isArray(buildResult) ? buildResult[0] : buildResult) as { output: { code?: string }[] }
  expect(output.output).toHaveLength(1)
  script = output.output[0]!.code!
  console.log(`Stored ZIP codec and adapter: ${Buffer.byteLength(script)} bytes, ${gzipSync(script).length} bytes gzip`)
  expect(gzipSync(script).length).toBeLessThan(100_000)
})

test('stored ZIP round-trips sequentially and refuses an oversized directory read', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' })
  await page.addScriptTag({ content: script })
  const value = await page.evaluate(async () => {
    const { createZip, openZip, backupLimits } = window.FormaZip
    const disk = await navigator.storage.getDirectory().catch(() => undefined)
    const file = await disk?.getFileHandle('archive-gate', { create: true }).catch(() => undefined)
    const stream = await file?.createWritable().catch(() => undefined)
    const memory: Uint8Array<ArrayBuffer>[] = []
    let largestWrite = 0
    const sink = new WritableStream<Uint8Array>({ write(chunk) {
      largestWrite = Math.max(largestWrite, chunk.length)
      if (stream) return stream.write(chunk as Uint8Array<ArrayBuffer>)
      memory.push(new Uint8Array(chunk))
    }, close: () => stream?.close(), abort: reason => stream?.abort(reason) })
    const writer = createZip(sink)
    const size = (stream ? 24 : 8) * 1024 ** 2
    const payload = new Uint8Array(size)
    const path = (i: number) => `pdfs/10000000-0000-4000-8000-00000000000${i}.bin`
    for (let i = 0; i < 4; i++) {
      payload[0] = i + 1
      payload[size - 1] = i + 9
      await writer.add(path(i), payload)
    }
    await writer.add('manifest.json', new Uint8Array([123, 125]))
    await writer.close()
    const archive = stream ? await file!.getFile() : new Blob(memory)
    const reader = await openZip(archive)
    const ends: number[][] = []
    for (let i = 0; i < 4; i++) {
      const output = await reader.read(path(i))
      ends.push([output.byteLength, output[0]!, output[size - 1]!])
    }
    await reader.close()
    const suffix = new Uint8Array(await archive.slice(-22).arrayBuffer())
    new DataView(suffix.buffer).setUint32(12, backupLimits.directory + 1, true)
    let rejected = false
    try { await openZip(new Blob([archive.slice(0, -22), suffix])) }
    catch { rejected = true }
    if (file) await disk?.removeEntry('archive-gate').catch(() => undefined)
    return { ends, size, largestWrite, rejected, archiveBytes: archive.size, diskBacked: Boolean(stream) }
  })
  expect(value.ends).toEqual([[value.size, 1, 9], [value.size, 2, 10], [value.size, 3, 11], [value.size, 4, 12]])
  expect(value.largestWrite).toBeLessThan(1024 ** 2)
  expect(value.archiveBytes).toBeGreaterThan(4 * value.size)
  expect(value.rejected).toBe(true)
  console.log(`Browser sink: ${value.diskBacked ? 'disk' : 'bounded memory'}, ${value.archiveBytes} bytes, largest write ${value.largestWrite}`)
})

test('large disk files can be restored through range reads without collecting all payloads', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('large.formabackup')
  await mkdir(dirname(path), { recursive: true })
  const writer = createZip(Writable.toWeb(createWriteStream(path)))
  const payload = new Uint8Array(24 * 1024 ** 2)
  for (let index = 0; index < 4; index++) {
    payload[0] = index + 1
    await writer.add(`pdfs/10000000-0000-4000-8000-00000000000${index}.bin`, payload)
  }
  await writer.add('manifest.json', new Uint8Array([123, 125]))
  await writer.close()
  await page.goto('/', { waitUntil: 'commit' })
  await page.addScriptTag({ content: script })
  await page.evaluate(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'gate-file'; document.body.append(input) })
  await page.locator('#gate-file').setInputFiles(path)
  const result = await page.evaluate(async () => {
    const file = document.querySelector<HTMLInputElement>('#gate-file')!.files![0]!
    const archive = await window.FormaZip.openZip(file)
    try {
      const prefix: number[] = []
      for (const name of archive.entries.keys()) if (name.startsWith('pdfs/')) prefix.push((await archive.read(name))[0]!)
      return { prefix, length: file.size }
    } finally { await archive.close() }
  })
  expect(result.prefix).toEqual([1, 2, 3, 4])
  expect(result.length).toBeGreaterThan(96 * 1024 ** 2)
})
