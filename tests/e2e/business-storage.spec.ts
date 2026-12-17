import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

let server: ViteDevServer
test.beforeAll(async () => {
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-business-tests',
    optimizeDeps: { noDiscovery: true, include: ['dexie', 'zod', 'decimal.js'] },
    server: { host: '127.0.0.1', port: 4183, strictPort: true, watch: null, hmr: false } })
  server.middlewares.use('/business-test', (_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Business persistence tests</title>') })
  await server.listen()
})
test.afterAll(async () => { await server?.close() })

test('party compare-and-swap preserves an independent invoice snapshot', async ({ page }) => {
  await page.goto('http://127.0.0.1:4183/business-test')
  const result = await page.evaluate(async () => {
    const dbPath = '/src/services/persistence/database.ts', repoPath = '/src/services/persistence/party-repository.ts'
    const partyPath = '/src/domain/invoice/parties.ts', fixturePath = '/tests/fixtures/real-invoices.ts'
    const { FormaDatabase } = await import(dbPath) as typeof import('../../src/services/persistence/database')
    const { LocalPartyRepository } = await import(repoPath) as typeof import('../../src/services/persistence/party-repository')
    const { applySavedParty } = await import(partyPath) as typeof import('../../src/domain/invoice/parties')
    const { realDraft } = await import(fixturePath) as typeof import('../fixtures/real-invoices')
    const db = new FormaDatabase(`business-${crypto.randomUUID()}`), other = new FormaDatabase(db.name)
    const repo = new LocalPartyRepository(db), second = new LocalPartyRepository(other)
    const now = '2026-12-05T00:00:00.000Z'
    const created = await repo.save({ schemaVersion: 1, id: crypto.randomUUID(), revision: 0, kind: 'business',
      details: { name: 'Saved business', address: 'First address', email: '' }, paymentInstructions: 'Transfer',
      currency: 'JPY', archived: false, createdAt: now, updatedAt: now }, 0)
    if (created.status !== 'committed') throw new Error('Could not create party')
    const invoice = applySavedParty(realDraft(), created.record)
    const race = await Promise.all([repo.save({ ...created.record, details: { ...created.record.details, name: 'First edit' } }, 1),
      second.save({ ...created.record, archived: true }, 1)])
    const list = await repo.list('business')
    db.close(); other.close()
    return { race: race.map(item => item.status), list, name: invoice.seller.name, currency: invoice.currency }
  })
  expect(result.race.sort()).toEqual(['committed', 'conflict'])
  expect(result.name).toBe('Saved business')
  expect(result.currency).toBe('USD')
  expect(result.list.status).toBe('loaded')
})

test('issuance is atomic, blocks stale mutation and serializes void replacement races', async ({ page }) => {
  await page.goto('http://127.0.0.1:4183/business-test')
  const result = await page.evaluate(async () => {
    const dbPath = '/src/services/persistence/database.ts', invoicePath = '/src/services/persistence/invoice-repository.ts', issuedPath = '/src/services/persistence/issued-repository.ts', fixturePath = '/tests/fixtures/real-invoices.ts'
    const { FormaDatabase } = await import(dbPath) as typeof import('../../src/services/persistence/database')
    const { LocalInvoiceRepository } = await import(invoicePath) as typeof import('../../src/services/persistence/invoice-repository')
    const { IssuedRepository } = await import(issuedPath) as typeof import('../../src/services/persistence/issued-repository')
    const { realDraft } = await import(fixturePath) as typeof import('../fixtures/real-invoices')
    const db = new FormaDatabase(`issue-${crypto.randomUUID()}`), other = new FormaDatabase(db.name)
    const drafts = new LocalInvoiceRepository(db), archive = new IssuedRepository(db), second = new IssuedRepository(other)
    const created = await drafts.create({ ...realDraft(), id: crypto.randomUUID(), revision: 0 }, 2026)
    if (created.status !== 'committed') throw new Error('Fixture creation failed')
    const source = created.draft, pdf = new Blob(['%PDF-1.7\nSynthetic archive fixture'], { type: 'application/pdf' })
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) {
      if (this.name === 'issued') throw new DOMException('Full', 'QuotaExceededError')
      return add.apply(this, args)
    }
    let quota = false
    try { await archive.issue(source, pdf, 'reviewed-document') } catch { quota = true }
    finally { IDBObjectStore.prototype.add = add }
    const afterQuota = await db.issued.count(), unchanged = await drafts.get(source.id)
    const race = await Promise.allSettled([archive.issue(source, pdf, 'reviewed-document'), second.issue(source, pdf, 'reviewed-document')])
    const stored = await archive.get(source.id)
    const save = await drafts.save({ ...source, notes: 'Forbidden edit' }, source.revision)
    const remove = await drafts.delete(source.id, source.revision)
    const exportContext = await drafts.getExportContext(source.id, source.revision)
    await archive.void(source.id, 'Replace incorrect address')
    const targets = await Promise.all([archive.replacement(source.id), second.replacement(source.id)])
    const preserved = await archive.get(source.id)
    if (stored) {
      const damaged = new Uint8Array(await stored.pdf.arrayBuffer())
      damaged[damaged.length - 1] = (damaged[damaged.length - 1] ?? 0) ^ 1
      await db.issued.put({ ...stored, pdf: damaged })
    }
    let tampered = false
    try { await archive.get(source.id) } catch { tampered = true }
    const replacementCount = await db.replacements.count()
    db.close(); other.close()
    return { quota, afterQuota, unchanged, issued: race.map(value => value.status), save, remove, exportContext, targets, replacementCount,
      exact: preserved?.sha256 === stored?.sha256 && await preserved?.pdf.text() === await pdf.text(), tampered }
  })
  expect(result.quota).toBe(true)
  expect(result.afterQuota).toBe(0)
  expect(result.unchanged.status).toBe('found')
  expect(result.issued.sort()).toEqual(['fulfilled', 'rejected'])
  for (const response of [result.save, result.remove, result.exportContext]) expect(response.status).toBe('failed')
  expect(result.targets[0]).toBe(result.targets[1])
  expect(result.replacementCount).toBe(1)
  expect(result.exact).toBe(true)
  expect(result.tampered).toBe(true)
})
