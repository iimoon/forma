import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import type { FormaDatabase } from '../../src/services/persistence/database'
import type { LocalTemplateRepository } from '../../src/services/persistence/template-repository'
import type { LocalInvoiceRepository } from '../../src/services/persistence/invoice-repository'
import type { TemplateRecord } from '../../src/domain/template/model'
declare global {
  interface Window { formaTemplateTest: { database: FormaDatabase; repo: LocalTemplateRepository; invoices: LocalInvoiceRepository;
    open: (name: string) => FormaDatabase; repository: (database: FormaDatabase) => LocalTemplateRepository; record: () => TemplateRecord;
    draft: typeof import('../fixtures/real-invoices').realDraft; upgrade: typeof import('../../src/domain/invoice/design-editing').withInvoiceDesign } }
}
let server: ViteDevServer | undefined
test.beforeAll(async () => {
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-template-storage-tests', optimizeDeps: { noDiscovery: true, include: ['dexie', 'zod', 'decimal.js'] }, server: { host: '127.0.0.1', port: 4177, strictPort: true, watch: null, hmr: false } })
  server.middlewares.use('/template-test', (_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Template persistence verification</title>') })
  await server.listen()
})
test.afterAll(async () => { await server?.close() })
test.beforeEach(async ({ page }) => {
  await page.goto('http://127.0.0.1:4177/template-test')
  await page.evaluate(async () => {
    const dbUrl = '/src/services/persistence/database.ts', repoUrl = '/src/services/persistence/template-repository.ts', invoiceUrl = '/src/services/persistence/invoice-repository.ts'
    const starterUrl = '/src/domain/template/snapshots.ts', fixtureUrl = '/tests/fixtures/real-invoices.ts', upgradeUrl = '/src/domain/invoice/design-editing.ts'
    const { FormaDatabase } = await import(dbUrl) as typeof import('../../src/services/persistence/database')
    const { LocalTemplateRepository } = await import(repoUrl) as typeof import('../../src/services/persistence/template-repository')
    const { LocalInvoiceRepository } = await import(invoiceUrl) as typeof import('../../src/services/persistence/invoice-repository')
    const { starterDesign } = await import(starterUrl) as typeof import('../../src/domain/template/snapshots')
    const { realDraft } = await import(fixtureUrl) as typeof import('../fixtures/real-invoices')
    const { withInvoiceDesign } = await import(upgradeUrl) as typeof import('../../src/domain/invoice/design-editing')
    const database = new FormaDatabase(`template-test-${crypto.randomUUID()}`)
    window.formaTemplateTest = { database, repo: new LocalTemplateRepository(database), invoices: new LocalInvoiceRepository(database), open: name => new FormaDatabase(name), repository: db => new LocalTemplateRepository(db), draft: realDraft, upgrade: withInvoiceDesign,
      record: () => ({ schemaVersion: 1, id: crypto.randomUUID(), name: 'Local template', revision: 0, createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z', design: starterDesign('editorial', crypto.randomUUID()) }) }
  })
})

test('template CRUD, bounded previous revisions and independent connection races survive reopen', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaTemplateTest, created = await h.repo.create(h.record())
    if (created.status !== 'committed') throw new Error(JSON.stringify(created))
    const other = h.open(h.database.name), second = h.repository(other)
    const raced = await Promise.all([h.repo.save({ ...created.template, name: 'First writer' }, 1), second.save({ ...created.template, name: 'Second writer' }, 1)])
    const recovery = await h.repo.getRecovery(created.template.id)
    h.database.close(); other.close()
    const reopened = h.open(h.database.name), repo = h.repository(reopened), read = await repo.get(created.template.id)
    const list = await repo.listRecent(10)
    reopened.close()
    return { raced, recovery, read, list }
  })
  expect(result.raced.filter(value => value.status === 'committed')).toHaveLength(1)
  expect(result.raced.filter(value => value.status === 'conflict')).toHaveLength(1)
  expect(result.recovery).toMatchObject({ status: 'found', checkpoint: { revision: 1, template: { name: 'Local template' } } })
  expect(result.read).toMatchObject({ status: 'found', template: { revision: 2 } })
  expect(result.list.status).toBe('loaded')
})
test('template deletion cannot resurrect IDs or change invoice-owned snapshots', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaTemplateTest, created = await h.repo.create(h.record())
    if (created.status !== 'committed') throw new Error('Create failed')
    const invoice = h.upgrade(h.draft(), created.template.design)
    invoice.revision = 0
    const saved = await h.invoices.create(invoice, 2026)
    if (saved.status !== 'committed') throw new Error(JSON.stringify(saved))
    const before = JSON.stringify(saved.draft.design)
    const changed = await h.repo.save({ ...created.template, design: { ...created.template.design, page: { ...created.template.design.page, background: '#eeeeee' } } }, 1)
    if (changed.status !== 'committed') throw new Error('Save failed')
    const removed = await h.repo.delete(created.template.id, 2)
    const delayed = await h.repo.save(changed.template, 2), reused = await h.repo.create({ ...created.template, revision: 0 })
    const read = await h.invoices.get(saved.draft.id)
    h.database.close()
    return { removed, delayed, reused, unchanged: read.status === 'found' && JSON.stringify(read.draft.design) === before }
  })
  expect(result.removed.status).toBe('deleted')
  expect(result.delayed).toMatchObject({ status: 'conflict', actualRevision: null })
  expect(result.reused).toMatchObject({ status: 'conflict', actualRevision: null })
  expect(result.unchanged).toBe(true)
})
test('quota failure rolls back the template and checkpoint transaction', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaTemplateTest, created = await h.repo.create(h.record())
    if (created.status !== 'committed') throw new Error('Create failed')
    const put = h.database.templateRecovery.put.bind(h.database.templateRecovery)
    h.database.templateRecovery.put = (...args: Parameters<typeof put>) => put(...args).then(() => { throw new DOMException('Injected quota', 'QuotaExceededError') })
    const save = await h.repo.save({ ...created.template, name: 'Must roll back' }, 1)
    h.database.close()
    const database = h.open(h.database.name), repository = h.repository(database)
    const read = await repository.get(created.template.id), recovery = await repository.getRecovery(created.template.id)
    database.close(); return { save, read, recovery }
  })
  expect(result.save).toMatchObject({ status: 'failed', failure: { code: 'quota' } })
  expect(result.read).toMatchObject({ status: 'found', template: { name: 'Local template', revision: 1 } })
  expect(result.recovery.status).toBe('missing')
})
test('malformed templates remain untouched while valid recovery is readable', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaTemplateTest, created = await h.repo.create(h.record())
    if (created.status !== 'committed') throw new Error('Create failed')
    await h.repo.save({ ...created.template, name: 'Second' }, 1)
    const corrupt = { ...created.template, schemaVersion: 99, literal: 'recoverable bytes' }
    await h.database.templates.put(corrupt)
    const read = await h.repo.get(created.template.id), list = await h.repo.listRecent(10), recovery = await h.repo.getRecovery(created.template.id)
    const save = await h.repo.save(created.template, 1), retained = await h.database.templates.get(created.template.id)
    h.database.close(); return { read, list, recovery, save, retained, corrupt }
  })
  for (const resultValue of [result.read, result.list, result.save]) expect(resultValue).toMatchObject({ status: 'failed', failure: { code: 'invalid-record' } })
  expect(result.recovery).toMatchObject({ status: 'found', checkpoint: { revision: 1 } })
  expect(result.retained).toEqual(result.corrupt)
})
test('schema v2 upgrades by adding template stores without rewriting legacy invoice or recovery data', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const h = window.formaTemplateTest, name = `legacy-template-upgrade-${crypto.randomUUID()}`
    const invoice = { ...h.draft(), invoiceNumberKey: 'REAL-2026-001' }, corrupt = { id: crypto.randomUUID(), schemaVersion: 99, customer: 'Retain original' }
    const recovery = { invoiceId: invoice.id, revision: invoice.revision, savedAt: invoice.updatedAt, draft: h.draft() }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, 20)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('invoices', { keyPath: 'id' })
        for (const key of ['updatedAt', 'invoiceNumber', 'invoiceNumberKey']) store.createIndex(key, key)
        request.result.createObjectStore('recovery', { keyPath: 'invoiceId' }); request.result.createObjectStore('metadata', { keyPath: 'key' })
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result, transaction = database.transaction(['invoices', 'recovery'], 'readwrite')
        transaction.objectStore('invoices').put(invoice); transaction.objectStore('invoices').put(corrupt); transaction.objectStore('recovery').put(recovery)
        transaction.oncomplete = () => { database.close(); resolve() }; transaction.onabort = () => { database.close(); reject(transaction.error) }
      }
    })
    const database = h.open(name); await database.ready()
    const raw = await database.invoices.get(invoice.id), retained = await database.invoices.get(corrupt.id), checkpoint = await database.recovery.get(invoice.id)
    const version = database.backendDB().version, tables = database.tables.map(table => table.name)
    database.close(); h.database.close(); return { raw, invoice, retained, corrupt, checkpoint, recovery, version, tables }
  })
  expect(result.version).toBe(40)
  expect(result.raw).toEqual(result.invoice); expect(result.retained).toEqual(result.corrupt); expect(result.checkpoint).toEqual(result.recovery)
  expect(result.tables).toEqual(expect.arrayContaining(['templates', 'templateRecovery', 'invoices', 'recovery', 'metadata', 'parties', 'issued', 'replacements']))
})
