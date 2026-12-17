import { afterEach, describe, expect, it, vi } from 'vitest'
import { DraftSession } from './draft-session'
import { realDraft } from '../../../tests/fixtures/real-invoices'
import type { InvoiceRepository, WriteResult } from '../../domain/invoice/repository'

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
const failure = { status: 'failed' as const, failure: { code: 'quota' as const, message: 'Storage full' } }
function fixture() {
  let stored = realDraft(), active = 0, maxActive = 0
  const save = vi.fn<InvoiceRepository['save']>(async (draft, revision) => {
    active++; maxActive = Math.max(active, maxActive)
    await Promise.resolve()
    active--
    if (revision !== stored.revision) return { status: 'conflict', expectedRevision: revision, actualRevision: stored.revision }
    stored = structuredClone({ ...draft, revision: revision + 1 })
    return { status: 'committed', draft: structuredClone(stored) }
  })
  const repository: InvoiceRepository = { save, get: vi.fn<InvoiceRepository['get']>(async () => ({ status: 'found', draft: structuredClone(stored) })),
    getExportContext: async (_id, expectedRevision) => expectedRevision === stored.revision ? { status: 'ready', draft: structuredClone(stored), conflictingInvoiceNumbers: [] } : { status: 'conflict', expectedRevision, actualRevision: stored.revision },
    create: async () => failure, duplicate: async () => failure, delete: async () => failure,
    listRecent: async () => ({ status: 'loaded', drafts: [stored] }), getRecovery: async () => ({ status: 'missing' }) }
  return { repository, save, getStored: () => stored, maxActive: () => maxActive }
}
afterEach(() => vi.useRealTimers())

describe('revision-safe autosave coordinator', () => {
  it('debounces, then reports saved only after the transaction completes', async () => {
    vi.useFakeTimers()
    const { repository, save } = fixture(), pending = deferred<WriteResult>()
    save.mockReturnValueOnce(pending.promise)
    const session = new DraftSession(repository, realDraft())
    session.edit(d => ({ ...d, notes: 'First' })); session.edit(d => ({ ...d, notes: 'Second' }))
    expect(session.getSnapshot().save.status).toBe('editing')
    await vi.advanceTimersByTimeAsync(450)
    expect(save).toHaveBeenCalledTimes(1)
    expect(session.getSnapshot().save.status).toBe('saving')
    const captured = save.mock.calls[0]![0]
    pending.resolve({ status: 'committed', draft: { ...captured, revision: 8 } })
    expect(await session.flush()).toBe(true)
    expect(session.getSnapshot()).toMatchObject({ dirty: false, draft: { notes: 'Second', revision: 8 }, save: { status: 'saved' } })
    session.dispose()
  })

  it('serializes concurrent flushes and preserves edits made while an older write commits', async () => {
    const { repository, save, getStored, maxActive } = fixture(), pending = deferred<WriteResult>()
    save.mockReturnValueOnce(pending.promise)
    const session = new DraftSession(repository, realDraft())
    session.edit(d => ({ ...d, notes: 'Old' }))
    const first = session.flush(), second = session.flush()
    const old = save.mock.calls[0]![0]
    session.edit(d => ({ ...d, notes: 'New' }))
    pending.resolve({ status: 'committed', draft: { ...old, revision: 8 } })
    // Bring the backing fake in sync with the manually completed transaction.
    Object.assign(getStored(), { ...old, revision: 8 })
    await Promise.all([first, second])
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![1]).toBe(8)
    expect(maxActive()).toBe(1)
    expect(session.getSnapshot()).toMatchObject({ draft: { revision: 9, notes: 'New' }, dirty: false, save: { status: 'saved' } })
    session.dispose()
  })

  it('retains invalid financial input and latest edits on quota failure, and retries explicitly', async () => {
    const { repository, save } = fixture()
    save.mockResolvedValueOnce(failure)
    const session = new DraftSession(repository, realDraft())
    session.edit(d => ({ ...d, items: d.items.map(item => ({ ...item, quantityInput: '1.' })) }))
    expect(await session.flush()).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ dirty: true, save: { status: 'failed' } })
    session.edit(d => ({ ...d, notes: 'Keep this too' }))
    expect(await session.flush()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(await session.retry()).toBe(true)
    expect(session.getSnapshot().draft.items[0]?.quantityInput).toBe('1.')
    session.dispose()
  })

  it('stops on revision conflicts and does not silently merge or retry stale writes', async () => {
    const { repository, save, getStored } = fixture(), session = new DraftSession(repository, realDraft())
    Object.assign(getStored(), { revision: 8, notes: 'Other tab' })
    session.edit(d => ({ ...d, notes: 'Local' }))
    expect(await session.flush()).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ draft: { notes: 'Local' }, dirty: true, save: { status: 'conflict', actualRevision: 8 } })
    expect(await session.retry()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(await session.reload()).toBe(true)
    expect(session.getSnapshot()).toMatchObject({ draft: { notes: 'Other tab', revision: 8 }, dirty: false })
    session.dispose()
  })

  it('detects remote deletion without recreating the invoice', async () => {
    const { repository, save } = fixture(), session = new DraftSession(repository, realDraft())
    repository.get = async () => ({ status: 'missing' })
    session.edit(d => ({ ...d, notes: 'Retain local' }))
    await session.checkRemote()
    expect(session.getSnapshot()).toMatchObject({ save: { status: 'conflict', actualRevision: null }, draft: { notes: 'Retain local' } })
    expect(await session.flush()).toBe(false)
    expect(save).not.toHaveBeenCalled()
    session.dispose()
  })

  it('ignores stale remote reads overtaken by our own committed save', async () => {
    const { repository } = fixture(), pending = deferred<Awaited<ReturnType<InvoiceRepository['get']>>>()
    repository.get = () => pending.promise
    const session = new DraftSession(repository, realDraft()), check = session.checkRemote()
    session.edit(d => ({ ...d, notes: 'Latest' })); await session.flush()
    pending.resolve({ status: 'found', draft: realDraft() }); await check
    expect(session.getSnapshot().save.status).toBe('saved')
    session.dispose()
  })

  it('disposal cancels scheduled saves without deleting or rewriting committed data', async () => {
    vi.useFakeTimers()
    const { repository, save } = fixture(), session = new DraftSession(repository, realDraft())
    session.edit(d => ({ ...d, notes: 'Pending' })); session.dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).not.toHaveBeenCalled()
  })

  it('recovers a storage-read failure without pretending an uncommitted edit was saved', async () => {
    const { repository } = fixture(), session = new DraftSession(repository, realDraft())
    const read = repository.get
    repository.get = async () => failure
    await session.checkRemote()
    expect(session.getSnapshot().save.status).toBe('failed')
    repository.get = read
    expect(await session.retry()).toBe(true)
    expect(session.getSnapshot()).toMatchObject({ dirty: false, save: { status: 'saved', revision: 7 } })
    session.dispose()
  })

  it('unexpected transaction rejection preserves input and never reports saved', async () => {
    const { repository, save } = fixture(), session = new DraftSession(repository, realDraft())
    save.mockRejectedValueOnce(new Error('Unexpected adapter failure'))
    session.edit(d => ({ ...d, notes: 'Retain this' }))
    expect(await session.flush()).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ dirty: true, draft: { notes: 'Retain this' }, save: { status: 'failed' } })
    session.dispose()
  })

  it('never discards edits typed after an explicit reload began', async () => {
    const { repository } = fixture(), session = new DraftSession(repository, realDraft())
    const pending = deferred<Awaited<ReturnType<InvoiceRepository['get']>>>()
    repository.get = () => pending.promise
    const reload = session.reload()
    session.edit(d => ({ ...d, notes: 'Typed after reload consent' }))
    pending.resolve({ status: 'found', draft: { ...realDraft(), revision: 8, notes: 'Remote version' } })
    expect(await reload).toBe(false)
    expect(session.getSnapshot()).toMatchObject({ dirty: true, draft: { notes: 'Typed after reload consent' } })
    session.dispose()
  })
})
