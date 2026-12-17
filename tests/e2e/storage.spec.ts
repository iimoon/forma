import { expect, test, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import type { FormaDatabase } from '../../src/services/persistence/database'
import type { LocalInvoiceRepository } from '../../src/services/persistence/invoice-repository'
import type { InvoiceDraft } from '../../src/domain/invoice/model'
import type { WriteResult } from '../../src/domain/invoice/repository'

declare global {
  interface Window {
    formaStorageTest: {
      db: FormaDatabase; repo: LocalInvoiceRepository;
      database: (name: string) => FormaDatabase;
      repository: (db: FormaDatabase) => LocalInvoiceRepository;
      draft: (n: number) => InvoiceDraft;
      id: (n: number) => string;
      committed: (result: WriteResult) => InvoiceDraft;
      version: number;
    }
  }
}

let server: ViteDevServer | undefined
test.beforeAll(async () => {
  // Test-only source loading: no production route, bundle entry or fake IDB.
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-storage-tests',
    optimizeDeps: { noDiscovery: true, include: ['dexie', 'zod', 'decimal.js'] },
    server: { host: '127.0.0.1', port: 4174, strictPort: true, watch: null, hmr: false },
  })
  server.middlewares.use('/storage-test', (_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>Local persistence tests</title>')
  })
  await server.listen()
})
test.afterAll(async () => { await server?.close() })

async function setup(page: Page) {
  await page.goto('http://127.0.0.1:4174/storage-test')
  await page.evaluate(async () => {
    const databaseUrl = '/src/services/persistence/database.ts'
    const repositoryUrl = '/src/services/persistence/invoice-repository.ts'
    const draftUrl = '/src/domain/invoice/draft.ts'
    const migrationUrl = '/src/services/persistence/migrations.ts'
    const { FormaDatabase } = await import(databaseUrl) as typeof import('../../src/services/persistence/database')
    const { LocalInvoiceRepository } = await import(repositoryUrl) as typeof import('../../src/services/persistence/invoice-repository')
    const { createInvoiceDraft } = await import(draftUrl) as typeof import('../../src/domain/invoice/draft')
    const { DATABASE_VERSION } = await import(migrationUrl) as typeof import('../../src/services/persistence/migrations')
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const db = new FormaDatabase(`forma-test-${crypto.randomUUID()}`)
    window.formaStorageTest = {
      db, repo: new LocalInvoiceRepository(db), id, version: DATABASE_VERSION,
      database: name => new FormaDatabase(name), repository: database => new LocalInvoiceRepository(database),
      draft: n => ({ ...createInvoiceDraft({ id: id(n), invoiceNumber: '', timestamp: '2026-11-18T09:00:00.000Z' }, '2026-11-18'),
        items: [{ id: id(n + 10000), description: 'Work', quantityInput: '1.', unitPriceInput: '' }] }),
      committed: result => {
        if (result.status !== 'committed') throw new Error(JSON.stringify(result))
        return result.draft
      },
    }
  })
}
test.beforeEach(async ({ page }) => { await setup(page) })

test('CRUD, bounded recovery and independent duplication survive close/reopen', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest
    const first = h.committed(await h.repo.create(h.draft(1), 2026))
    const second = h.committed(await h.repo.save({ ...first, notes: 'Second', updatedAt: '2026-11-18T10:00:00.000Z' }, 1))
    const third = h.committed(await h.repo.save({ ...second, notes: 'Third', updatedAt: '2026-11-18T11:00:00.000Z' }, 2))
    const checkpoint = await h.repo.getRecovery(first.id)
    if (checkpoint.status !== 'found') throw new Error(JSON.stringify(checkpoint))
    const checkpointCount = await h.db.recovery.count()
    const restored = h.committed(await h.repo.save({ ...checkpoint.checkpoint.draft, revision: third.revision, updatedAt: third.updatedAt }, third.revision))
    const duplicate = h.committed(await h.repo.duplicate({ sourceId: first.id, expectedRevision: restored.revision, id: h.id(2), itemIds: [h.id(20000)], timestamp: '2026-11-18T12:00:00.000Z', numberingYear: 2026 }))
    duplicate.items[0]!.description = 'Independent in-memory object'
    const source = await h.repo.get(first.id)
    h.db.close()
    const reopened = h.database(h.db.name), repository = h.repository(reopened)
    const read = await repository.get(first.id), list = await repository.listRecent(2)
    const staleDelete = await repository.delete(first.id, 1)
    const deleted = await repository.delete(first.id, restored.revision)
    const recoveryAfterDelete = await repository.getRecovery(first.id)
    const next = h.committed(await repository.create(h.draft(3), 2026))
    const duplicateRead = await repository.get(duplicate.id)
    reopened.close()
    return { first, restored, checkpoint, checkpointCount, duplicate, source, read, list, staleDelete, deleted, recoveryAfterDelete, next, duplicateRead }
  })
  expect(result.first.revision).toBe(1)
  expect(result.checkpointCount).toBe(1)
  expect(result.checkpoint).toMatchObject({ status: 'found', checkpoint: { revision: 2, draft: { notes: 'Second' } } })
  expect(result.restored).toMatchObject({ revision: 4, notes: 'Second' })
  expect(result.source).toMatchObject({ status: 'found', draft: { items: [{ description: 'Work' }] } })
  expect(result.read).toMatchObject({ status: 'found', draft: { revision: 4, notes: 'Second' } })
  expect(result.list).toMatchObject({ status: 'loaded' })
  if (result.list.status === 'loaded') expect(result.list.drafts.map(draft => draft.id)).toEqual([result.duplicate.id, result.first.id])
  expect(result.duplicate.invoiceNumber).toBe('FM-2026-0002')
  expect(result.duplicateRead).toMatchObject({ status: 'found', draft: { items: [{ description: 'Work' }] } })
  expect(result.staleDelete).toMatchObject({ status: 'conflict', actualRevision: 4 })
  expect(result.deleted.status).toBe('deleted')
  expect(result.recoveryAfterDelete.status).toBe('missing')
  expect(result.next.invoiceNumber).toBe('FM-2026-0003')
})

test('independent IndexedDB connections serialize competing revisions and snapshot caller input', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const otherDb = h.database(h.db.name), other = h.repository(otherDb)
    const input = { ...first, notes: 'First writer' }
    const pending = h.repo.save(input, 1)
    input.notes = 'Mutated after requesting save'
    const results = await Promise.all([pending, other.save({ ...first, notes: 'Second writer' }, 1)])
    const stored = await h.repo.get(first.id)
    otherDb.close(); h.db.close()
    return { results, stored }
  })
  expect(result.results.filter(r => r.status === 'committed')).toHaveLength(1)
  expect(result.results.filter(r => r.status === 'conflict')).toHaveLength(1)
  expect(result.results.find(r => r.status === 'conflict')).toMatchObject({ actualRevision: 2 })
  expect(result.stored).toMatchObject({ status: 'found', draft: { revision: 2 } })
  if (result.stored.status === 'found') expect(result.stored.draft.notes).not.toBe('Mutated after requesting save')
})

test('concurrent number allocation is unique and committed/manual numbers are never recycled', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, otherDb = h.database(h.db.name), other = h.repository(otherDb)
    const created = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? other : h.repo).create(h.draft(i + 1), 2026)))
    const drafts = created.map(h.committed), first = drafts[0]!
    const manual = h.committed(await h.repo.save({ ...first, invoiceNumber: 'fm-2026-0009' }, 1))
    await h.repo.delete(manual.id, manual.revision)
    const next = h.committed(await h.repo.create(h.draft(20), 2026))
    const newYear = h.committed(await h.repo.create(h.draft(21), 2027))
    otherDb.close(); h.db.close()
    return { numbers: drafts.map(d => d.invoiceNumber), next: next.invoiceNumber, newYear: newYear.invoiceNumber }
  })
  expect(new Set(result.numbers).size).toBe(8)
  expect(result.next).toBe('FM-2026-0010')
  expect(result.newYear).toBe('FM-2027-0001')
})

test('deleted IDs reject delayed saves and explicit ID reuse after reopen', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    await h.repo.delete(first.id, 1)
    h.db.close()
    const db = h.database(h.db.name), repo = h.repository(db)
    const save = await repo.save({ ...first, notes: 'Delayed' }, 1)
    const reuse = await repo.create(h.draft(1), 2026)
    const read = await repo.get(first.id), checkpoints = await db.recovery.count()
    db.close()
    return { save, reuse, read, checkpoints }
  })
  expect(result.save).toMatchObject({ status: 'conflict', actualRevision: null })
  expect(result.reuse).toMatchObject({ status: 'conflict', actualRevision: null })
  expect(result.read.status).toBe('missing')
  expect(result.checkpoints).toBe(0)
})

test('a delete racing an in-flight save cannot remove and then resurrect a draft', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const otherDb = h.database(h.db.name), other = h.repository(otherDb)
    const [remove, save] = await Promise.all([h.repo.delete(first.id, 1), other.save({ ...first, notes: 'Racing write' }, 1)])
    const stored = await h.repo.get(first.id)
    otherDb.close(); h.db.close()
    return { remove, save, stored }
  })
  if (result.remove.status === 'deleted') {
    expect(result.save).toMatchObject({ status: 'conflict', actualRevision: null })
    expect(result.stored.status).toBe('missing')
  } else {
    expect(result.remove).toMatchObject({ status: 'conflict', actualRevision: 2 })
    expect(result.save.status).toBe('committed')
    expect(result.stored).toMatchObject({ status: 'found', draft: { revision: 2 } })
  }
})

test('transaction faults roll back draft, recovery and number writes and report quota errors', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const before = JSON.stringify(await h.db.metadata.toArray())
    // Deterministic quota fault inside a real IndexedDB transaction after number
    // writes. This does not pretend to exhaust the physical device's storage.
    const fail = () => { throw new DOMException('Injected quota failure', 'QuotaExceededError') }
    h.db.invoices.hook('creating', fail)
    const create = await h.repo.create(h.draft(2), 2026)
    h.db.invoices.hook('creating').unsubscribe(fail)
    const after = JSON.stringify(await h.db.metadata.toArray())
    h.db.invoices.hook('updating', fail)
    const save = await h.repo.save({ ...first, invoiceNumber: 'FM-2026-9999', notes: 'Uncommitted' }, 1)
    h.db.invoices.hook('updating').unsubscribe(fail)
    const read = await h.repo.get(first.id), recovery = await h.repo.getRecovery(first.id)
    const next = h.committed(await h.repo.create(h.draft(3), 2026))
    h.db.close()
    return { create, save, before, after, read, recovery, next: next.invoiceNumber }
  })
  expect(result.create).toMatchObject({ status: 'failed', failure: { code: 'quota' } })
  expect(result.save).toMatchObject({ status: 'failed', failure: { code: 'quota' } })
  expect(result.before).toBe(result.after)
  expect(result.read).toMatchObject({ status: 'found', draft: { revision: 1, notes: '' } })
  expect(result.recovery.status).toBe('missing')
  expect(result.next).toBe('FM-2026-0002')
})

test('duplicate failure rolls number allocation back and stale source revisions are rejected', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const bad = await h.repo.duplicate({ sourceId: first.id, expectedRevision: 1, id: h.id(2), itemIds: [], timestamp: first.updatedAt, numberingYear: 2026 })
    const stale = await h.repo.duplicate({ sourceId: first.id, expectedRevision: 2, id: h.id(3), itemIds: [h.id(20000)], timestamp: first.updatedAt, numberingYear: 2026 })
    const next = h.committed(await h.repo.create(h.draft(4), 2026))
    h.db.close()
    return { bad, stale, next: next.invoiceNumber }
  })
  expect(result.bad.status).toBe('failed')
  expect(result.stale).toMatchObject({ status: 'conflict', actualRevision: 1 })
  expect(result.next).toBe('FM-2026-0002')
})

test('malformed and future-version invoices are retained and valid recovery remains readable', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const second = h.committed(await h.repo.save({ ...first, notes: 'Second' }, 1))
    const malformed = { ...second, schemaVersion: 99, extra: 'Preserve this unknown content' }
    await h.db.invoices.put(malformed)
    const read = await h.repo.get(first.id), list = await h.repo.listRecent(10)
    const save = await h.repo.save(second, 2), remove = await h.repo.delete(first.id, 2)
    const recovery = await h.repo.getRecovery(first.id), retained = await h.db.invoices.get(first.id)
    // Missing update indexes must not hide a malformed row from listRecent.
    await h.db.invoices.put({ id: h.id(99), notes: 'Unindexed malformed row' })
    const unindexed = await h.repo.listRecent(1)
    h.db.close()
    return { read, list, save, remove, recovery, retained, malformed, unindexed }
  })
  for (const r of [result.read, result.list, result.save, result.remove, result.unindexed]) expect(r).toMatchObject({ status: 'failed', failure: { code: 'invalid-record' } })
  expect(result.retained).toEqual(result.malformed)
  expect(result.recovery).toMatchObject({ status: 'found', checkpoint: { revision: 1 } })
})

test('corrupt checkpoint and counter data are not overwritten', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const checkpoint = { invoiceId: first.id, broken: 'Keep recovery bytes' }
    await h.db.recovery.put(checkpoint)
    const recovery = await h.repo.getRecovery(first.id), save = await h.repo.save(first, 1)
    const retained = await h.db.recovery.get(first.id)
    const counter = { key: 'counter:2026', kind: 'counter', sequence: 'broken' }
    await h.db.metadata.put(counter)
    const create = await h.repo.create(h.draft(2), 2026), retainedCounter = await h.db.metadata.get(counter.key)
    h.db.close()
    return { recovery, save, retained, checkpoint, create, retainedCounter, counter }
  })
  for (const r of [result.recovery, result.save, result.create]) expect(r).toMatchObject({ status: 'failed', failure: { code: 'invalid-record' } })
  expect(result.retained).toEqual(result.checkpoint)
  expect(result.retainedCounter).toEqual(result.counter)
})

test('a failed test-only upgrade rolls back data and schema', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    h.db.close()
    const upgrade = h.database(h.db.name)
    upgrade.version(h.version + 1).stores({ invoices: 'id, updatedAt, invoiceNumber, invoiceNumberKey', recovery: 'invoiceId', metadata: 'key', testOnly: 'id' }).upgrade(async transaction => {
      await transaction.table('invoices').put({ ...first, notes: 'Must roll back' })
      throw new Error('Deliberate test-only upgrade failure')
    })
    let failed = false
    try { await upgrade.open() } catch { failed = true } finally { upgrade.close() }
    const reopened = h.database(h.db.name), repo = h.repository(reopened)
    const read = await repo.get(first.id), version = reopened.backendDB().version
    const tables = reopened.tables.map(table => table.name)
    reopened.close()
    return { failed, read, version, tables, expectedVersion: h.version * 10 }
  })
  expect(result.failed).toBe(true)
  expect(result.read).toMatchObject({ status: 'found', draft: { notes: '' } })
  expect(result.version).toBe(result.expectedVersion)
  expect(result.tables).not.toContain('testOnly')
})

test('version changes close old connections and newer schemas cannot be written', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(h.db.name, (h.version + 1) * 10)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const old = await h.repo.get(first.id)
    raw.close()
    const newer = h.database(h.db.name), refused = await h.repository(newer).save(first, 1)
    newer.close()
    return { old, refused }
  })
  expect(result.old).toMatchObject({ status: 'failed', failure: { code: 'migration' } })
  expect(result.refused).toMatchObject({ status: 'failed', failure: { code: 'migration' } })
})

test('an uncooperative native connection produces an explicit blocked result', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, name = `blocked-${crypto.randomUUID()}`
    const blocker = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('invoices', { keyPath: 'id' })
        request.result.createObjectStore('recovery', { keyPath: 'invoiceId' })
        request.result.createObjectStore('metadata', { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    blocker.onversionchange = () => { /* Deliberately emulate an uncooperative old tab. */ }
    const db = h.database(name)
    const blocked = await h.repository(db).listRecent(5)
    blocker.close(); db.close()
    return blocked
  })
  expect(result).toMatchObject({ status: 'failed', failure: { code: 'blocked' } })
})

test('missing IndexedDB is reported as unavailable, not an empty list', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  // Dexie also supports vendor-prefixed factories, including WebKit's alias.
  await page.addInitScript(() => {
    for (const name of ['indexedDB', 'mozIndexedDB', 'webkitIndexedDB', 'msIndexedDB']) {
      Object.defineProperty(window, name, { value: undefined, configurable: true })
    }
  })
  await setup(page)
  expect(await page.evaluate(() => ['indexedDB', 'mozIndexedDB', 'webkitIndexedDB', 'msIndexedDB']
    .map(name => Reflect.get(window, name) === undefined))).toEqual([true, true, true, true])
  const result = await page.evaluate(() => window.formaStorageTest.repo.listRecent(10))
  expect(result).toMatchObject({ status: 'failed', failure: { code: 'unavailable' } })
  await context.close()
})

test('loaded persistence modules perform create/save/reopen with the network offline', async ({ page, context }) => {
  await context.setOffline(true)
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, first = h.committed(await h.repo.create(h.draft(1), 2026))
    const saved = h.committed(await h.repo.save({ ...first, notes: 'Offline write' }, 1))
    h.db.close()
    const db = h.database(h.db.name), read = await h.repository(db).get(saved.id)
    db.close()
    return read
  })
  expect(result).toMatchObject({ status: 'found', draft: { revision: 2, notes: 'Offline write' } })
  await context.setOffline(false)
})

test('indexed export context handles over 1000 invoices and normalized Unicode numbers without reading every draft', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest
    await h.db.ready()
    const drafts = Array.from({ length: 1205 }, (_, index) => ({ ...h.draft(index + 1), revision: 1, invoiceNumber: `ARCHIVE-${index + 1}` }))
    drafts[0]!.invoiceNumber = '  Straße-été  '
    drafts[1204]!.invoiceNumber = 'strasse-éTé'
    await h.db.invoices.bulkAdd(drafts.map(draft => ({ ...draft, invoiceNumberKey: draft.invoiceNumber.trim().toUpperCase() })))
    let reads = 0
    const count = (raw: unknown) => { reads++; return raw }
    h.db.invoices.hook('reading', count)
    const context = await h.repo.getExportContext(drafts[0]!.id, 1), materialized = reads
    h.db.invoices.hook('reading').unsubscribe(count)
    await h.db.invoices.bulkPut(drafts.slice(0, 100).map(draft => ({ ...draft, invoiceNumber: 'Same number', invoiceNumberKey: 'SAME NUMBER' })))
    reads = 0; h.db.invoices.hook('reading', count)
    const dense = await h.repo.getExportContext(drafts[0]!.id, 1), denseReads = reads
    h.db.invoices.hook('reading').unsubscribe(count)
    const updated = h.committed(await h.repo.save({ ...drafts[0]!, invoiceNumber: 'Unique' }, 1))
    const afterRename = await h.repo.getExportContext(drafts[1204]!.id, 1)
    const unique = await h.repo.getExportContext(updated.id, 2)
    const stale = await h.repo.getExportContext(updated.id, 1)
    await h.repo.delete(updated.id, 2)
    const deleted = await h.repo.getExportContext(updated.id, 2)
    h.db.close()
    return { context, materialized, dense, denseReads, afterRename, unique, stale, deleted }
  })
  expect(result.context).toMatchObject({ status: 'ready', conflictingInvoiceNumbers: ['strasse-éTé'] })
  expect(result.materialized).toBeLessThanOrEqual(4)
  expect(result.dense).toMatchObject({ status: 'ready' })
  if (result.dense.status === 'ready') expect(result.dense.conflictingInvoiceNumbers.length).toBeGreaterThan(0)
  expect(result.denseReads).toBeLessThanOrEqual(3)
  expect(result.afterRename).toMatchObject({ status: 'ready', conflictingInvoiceNumbers: [] })
  expect(result.unique).toMatchObject({ status: 'ready', conflictingInvoiceNumbers: [] })
  expect(result.stale).toMatchObject({ status: 'conflict', actualRevision: 2 })
  expect(result.deleted).toMatchObject({ status: 'conflict', actualRevision: null })
})

test('version-1 migration adds only derived number keys and preserves malformed records', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, name = `legacy-${crypto.randomUUID()}`
    const valid = { ...h.draft(1), revision: 1, invoiceNumber: '  Legacy-é  ' }, malformed = { ...h.draft(2), schemaVersion: 99, original: 'Keep this unknown data' }
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 10)
      request.onupgradeneeded = () => {
        const invoices = request.result.createObjectStore('invoices', { keyPath: 'id' })
        for (const key of ['updatedAt', 'invoiceNumber']) invoices.createIndex(key, key)
        request.result.createObjectStore('recovery', { keyPath: 'invoiceId' }); request.result.createObjectStore('metadata', { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const transaction = old.transaction('invoices', 'readwrite'), store = transaction.objectStore('invoices')
      store.put(valid); store.put(malformed)
      transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error)
    })
    old.close()
    const database = h.database(name), repository = h.repository(database)
    const read = await repository.get(valid.id), retained = await database.invoices.get(malformed.id), stored = await database.invoices.get(valid.id)
    const incomplete = await repository.getExportContext(valid.id, 1), list = await repository.listRecent(20)
    const version = database.backendDB().version
    database.close()
    return { valid, malformed, read, retained, stored, incomplete, list, version, expectedVersion: h.version * 10 }
  })
  expect(result.read).toEqual({ status: 'found', draft: result.valid })
  expect(result.retained).toEqual(result.malformed)
  expect(result.stored).toEqual({ ...result.valid, invoiceNumberKey: 'LEGACY-É' })
  expect(result.version).toBe(result.expectedVersion)
  expect(result.incomplete).toMatchObject({ status: 'failed', failure: { code: 'invalid-record' } })
  expect(result.list).toMatchObject({ status: 'failed', failure: { code: 'invalid-record' } })
})

test('failed number-index migration rolls version and original draft bytes back', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaStorageTest, name = `migration-fault-${crypto.randomUUID()}`, draft = { ...h.draft(1), revision: 1, invoiceNumber: 'RAW number' }
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 10)
      request.onupgradeneeded = () => {
        const invoices = request.result.createObjectStore('invoices', { keyPath: 'id' })
        for (const key of ['updatedAt', 'invoiceNumber']) invoices.createIndex(key, key)
        request.result.createObjectStore('recovery', { keyPath: 'invoiceId' }); request.result.createObjectStore('metadata', { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    await new Promise<void>(resolve => { const transaction = old.transaction('invoices', 'readwrite'); transaction.objectStore('invoices').put(draft); transaction.oncomplete = () => resolve() })
    old.close()
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'invoices') throw new DOMException('Migration fault', 'QuotaExceededError')
      return original.apply(this, args)
    }
    const database = h.database(name)
    let failed = false
    try { await database.open() } catch { failed = true }
    finally { database.close(); IDBObjectStore.prototype.put = original }
    const reopened = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open(name); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    const retained = await new Promise<unknown>(resolve => { const request = reopened.transaction('invoices').objectStore('invoices').get(draft.id); request.onsuccess = () => resolve(request.result) })
    const version = reopened.version; reopened.close()
    return { failed, retained, draft, version }
  })
  expect(result.failed).toBe(true)
  expect(result.version).toBe(10)
  expect(result.retained).toEqual(result.draft)
})
