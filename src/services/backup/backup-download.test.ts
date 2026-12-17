import { afterEach, expect, it, vi } from 'vitest'
import { prepareBackupDownload } from './backup-download'

afterEach(() => vi.unstubAllGlobals())

it('admits 64 MiB in the memory fallback, rejects the next byte and permits a fresh cancelled retry', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { storage: {} })
  const file = await prepareBackupDownload('synthetic.formabackup')
  const writer = file.stream.getWriter(), chunk = new Uint8Array(1024 ** 2)
  for (let i = 0; i < 64; i++) await writer.write(chunk)
  await expect(writer.write(new Uint8Array(1))).rejects.toThrow('64 MiB')
  await file.discard()
  const retry = await prepareBackupDownload('retry.formabackup')
  await retry.stream.abort()
  await retry.discard()
})

it('propagates native picker cancellation without opening a fallback download', async () => {
  const cancelled = new DOMException('Cancelled', 'AbortError')
  vi.stubGlobal('window', { showSaveFilePicker: async () => { throw cancelled } })
  await expect(prepareBackupDownload('synthetic.formabackup')).rejects.toBe(cancelled)
})
