import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { createCanvas } from '@napi-rs/canvas'

let server: ViteDevServer
test.beforeAll(async () => {
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-m6-tests',
    optimizeDeps: { noDiscovery: true, include: ['dexie', 'zod', 'decimal.js', '@zip.js/zip.js/lib/zip-core.js'] },
    server: { host: '127.0.0.1', port: 4201, strictPort: true, watch: null, hmr: false } })
  server.middlewares.use('/backup-test', (_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Backup persistence tests</title>') })
  await server.listen()
})
test.afterAll(async () => { await server?.close() })

test('closing a restore tab preserves the old workspace and retries the staged operation after restart', async ({ page }) => {
  await page.goto('http://127.0.0.1:4201/backup-test')
  const bytes = await page.evaluate(async () => {
    const dbPath = '/src/services/persistence/database.ts', repoPath = '/src/services/persistence/invoice-repository.ts'
    const fixturePath = '/tests/fixtures/real-invoices.ts', backupPath = '/src/services/backup/workspace-backup.ts'
    const { FormaDatabase } = await import(dbPath) as typeof import('../../src/services/persistence/database')
    const { LocalInvoiceRepository } = await import(repoPath) as typeof import('../../src/services/persistence/invoice-repository')
    const { realDraft } = await import(fixturePath) as typeof import('../fixtures/real-invoices')
    const { exportBackup } = await import(backupPath) as typeof import('../../src/services/backup/workspace-backup')
    const db = new FormaDatabase()
    try {
      const result = await new LocalInvoiceRepository(db).create({ ...realDraft(), id: crypto.randomUUID(), revision: 0 }, 2026)
      if (result.status !== 'committed') throw new Error('Fixture creation failed')
    } finally { db.close() }
    const chunks: Uint8Array<ArrayBuffer>[] = []
    await exportBackup(new WritableStream<Uint8Array>({ write(chunk) { chunks.push(new Uint8Array(chunk)) } }), false)
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  })
  await page.evaluate(async () => {
    const restorePath = '/src/services/persistence/workspace-restore.ts'
    const { reviewWorkspace, restoreWorkspace } = await import(restorePath) as typeof import('../../src/services/persistence/workspace-restore')
    const review = await reviewWorkspace(async () => undefined)
    void restoreWorkspace(review.destination, async () => {
      document.title = 'Staging interrupted'
      await new Promise<void>(() => undefined)
    })
  })
  await expect(page).toHaveTitle('Staging interrupted')
  await page.reload()
  const result = await page.evaluate(async bytes => {
    const backupPath = '/src/services/backup/workspace-backup.ts', catalogPath = '/src/services/persistence/workspace-catalog.ts'
    const dataPath = '/src/services/persistence/workspace-data.ts'
    const { reviewBackup, applyBackup } = await import(backupPath) as typeof import('../../src/services/backup/workspace-backup')
    const { readWorkspaceCatalog } = await import(catalogPath) as typeof import('../../src/services/persistence/workspace-catalog')
    const { openWorkspaceData } = await import(dataPath) as typeof import('../../src/services/persistence/workspace-data')
    const interrupted = await readWorkspaceCatalog()
    const review = await reviewBackup(new File([Uint8Array.from(bytes)], 'retry.formabackup'))
    const active = await applyBackup(review)
    const data = await openWorkspaceData(active)
    const count = await data.tables.invoices.count()
    data.close()
    return { interrupted, committed: await readWorkspaceCatalog(), active, count }
  }, bytes)
  expect(result.interrupted).toMatchObject({ active: 'legacy', previous: null, staged: { ready: false } })
  expect(result.committed).toMatchObject({ active: result.active, previous: 'legacy', staged: null })
  expect(result.count).toBe(1)
  await page.reload()
  const resumed = await page.evaluate(async () => {
    const path = '/src/services/persistence/workspace-session.ts'
    return (await import(path) as typeof import('../../src/services/persistence/workspace-session')).workspaceSession()
  })
  expect(resumed).toBe(result.active)
})

for (const currency of ['USD', 'KWD'] as const) test(`restores exact ${currency} archives, vault, checkpoints and lifecycle after failures at durable boundaries`, async ({ page }) => {
  await page.goto('http://127.0.0.1:4201/backup-test')
  const canvas = createCanvas(12, 12)
  const result = await page.evaluate(async ({ image, currency }) => {
    const root = '/src/services/persistence/', importBackup = '/src/services/backup/workspace-backup.ts'
    const { FormaDatabase } = await import(`${root}database.ts`) as typeof import('../../src/services/persistence/database')
    const { LocalInvoiceRepository } = await import(`${root}invoice-repository.ts`) as typeof import('../../src/services/persistence/invoice-repository')
    const { IssuedRepository } = await import(`${root}issued-repository.ts`) as typeof import('../../src/services/persistence/issued-repository')
    const { LocalPartyRepository } = await import(`${root}party-repository.ts`) as typeof import('../../src/services/persistence/party-repository')
    const { LocalTemplateRepository } = await import(`${root}template-repository.ts`) as typeof import('../../src/services/persistence/template-repository')
    const { importRaster, hideAsset } = await import(`${root}assets.ts`) as typeof import('../../src/services/persistence/assets')
    const { readWorkspaceCatalog, updateWorkspaceCatalog } = await import(`${root}workspace-catalog.ts`) as typeof import('../../src/services/persistence/workspace-catalog')
    const { openWorkspaceData, workspaceStores } = await import(`${root}workspace-data.ts`) as typeof import('../../src/services/persistence/workspace-data')
    const { cleanupRecoveryWorkspace } = await import(`${root}workspace-restore.ts`) as typeof import('../../src/services/persistence/workspace-restore')
    const { exportBackup, reviewBackup, applyBackup } = await import(importBackup) as typeof import('../../src/services/backup/workspace-backup')
    const zipPath = '/src/services/backup/archive-zip.ts'
    const { createZip, openZip } = await import(zipPath) as typeof import('../../src/services/backup/archive-zip')
    const fixture = '/tests/fixtures/real-invoices.ts', snapshots = '/src/domain/template/snapshots.ts'
    const { realDraft } = await import(fixture) as typeof import('../fixtures/real-invoices')
    const { starterDesign } = await import(snapshots) as typeof import('../../src/domain/template/snapshots')
    const database = new FormaDatabase(), invoices = new LocalInvoiceRepository(database), issued = new IssuedRepository(database)
    const now = new Date().toISOString()
    const draft = await invoices.create({ ...realDraft(), id: crypto.randomUUID(), revision: 0, currency,
      ...(currency === 'KWD' ? { financial: { calculationVersion: 'currency-discount-tax-half-up-v1' as const,
        discount: { kind: 'percent' as const, input: '10' }, tax: { label: 'VAT', rateInput: '7.5' } } } : {}) }, 2026)
    if (draft.status !== 'committed') throw new Error(JSON.stringify(draft))
    const saved = await invoices.save({ ...draft.draft, notes: 'Revised details' }, draft.draft.revision)
    if (saved.status !== 'committed') throw new Error(JSON.stringify(saved))
    const pdf = new Blob(['%PDF-1.7\nExact archived bytes\n%%EOF'], { type: 'application/pdf' })
    const archive = await issued.issue(saved.draft, pdf, 'reviewed-document')
    await issued.void(saved.draft.id, 'Superseded')
    const replacement = await issued.replacement(saved.draft.id)
    const removed = await invoices.delete(replacement, 1)
    if (removed.status !== 'deleted') throw new Error('Could not remove replacement draft.')
    const parties = new LocalPartyRepository(database)
    const business = { schemaVersion: 1 as const, id: crypto.randomUUID(), revision: 0, kind: 'business' as const,
      details: { name: 'Local business', address: '', email: '' }, paymentInstructions: '', currency: 'USD' as const,
      archived: false, createdAt: now, updatedAt: now }
    await parties.save(business, 0)
    await parties.setDefault(business.id)
    await parties.save({ ...business, id: crypto.randomUUID(), kind: 'client', details: { ...business.details, name: 'Local client' }, archived: true }, 0)
    const asset = await importRaster(new File([Uint8Array.from(image)], 'hidden.png', { type: 'image/png' }), 'signature')
    await hideAsset(asset.id)
    const ref = { id: asset.id, name: asset.name, purpose: asset.purpose, mime: asset.mime, width: asset.width, height: asset.height }
    const templates = new LocalTemplateRepository(database)
    const template = await templates.create({ schemaVersion: 1, id: crypto.randomUUID(), revision: 0, name: 'Portable template',
      createdAt: now, updatedAt: now, design: { ...starterDesign('forma-classic', crypto.randomUUID()), resources: [ref] } })
    if (template.status !== 'committed') throw new Error(JSON.stringify(template))
    await templates.save({ ...template.template, name: 'Revised template' }, 1)
    database.close()

    const parts: Uint8Array<ArrayBuffer>[] = []
    await exportBackup(new WritableStream<Uint8Array>({ write(value) { parts.push(new Uint8Array(value)) } }), false)
    const file = new File(parts, 'workspace.formabackup')
    const state = await readWorkspaceCatalog()
    const legacy = await openWorkspaceData('legacy')
    const before = Object.fromEntries(await Promise.all(workspaceStores.map(async store => [store, await legacy.tables[store].toArray()])))
    legacy.close()
    const review = await reviewBackup(file)
    const sourceZip = await openZip(file), damagedParts: Uint8Array<ArrayBuffer>[] = []
    const damagedZip = createZip(new WritableStream<Uint8Array>({ write(value) { damagedParts.push(new Uint8Array(value)) } }))
    for (const path of sourceZip.entries.keys()) {
      const bytes = await sourceZip.read(path)
      if (path.startsWith('pdfs/')) bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1
      await damagedZip.add(path, bytes)
    }
    await sourceZip.close()
    await damagedZip.close()
    const corrupted = await reviewBackup(new File(damagedParts, 'damaged-pdf.formabackup'))
    let hashMismatch = false
    try { await applyBackup(corrupted) } catch (error) { hashMismatch = String(error).includes('SHA-256') }
    const afterDamage = await readWorkspaceCatalog()
    const controller = new AbortController()
    let cancelled = false
    try { await applyBackup(review, controller.signal, () => controller.abort()) }
    catch (error) { cancelled = error instanceof DOMException && error.name === 'AbortError' }
    const afterCancel = await readWorkspaceCatalog()
    const failures: { phase: string; message: string; retained: boolean }[] = []
    const phaseNames = ['journal', 'issued', 'vault', 'marker', 'asset-marker', 'ready', 'activate']
    for (const phase of phaseNames) {
      const put = IDBObjectStore.prototype.put, add = IDBObjectStore.prototype.add
      IDBObjectStore.prototype.put = function(...args: Parameters<IDBObjectStore['put']>) {
        const row = args[0] as { active?: string; staged?: { ready: boolean } }
        if ((phase === 'marker' && this.name === 'workspace' && args[1] === 'ready')
          || (phase === 'asset-marker' && this.name === 'workspace' && this.transaction.db.name.startsWith('forma-assets-'))
          || (this.name === 'catalog' && ((phase === 'journal' && row?.staged?.ready === false)
            || (phase === 'ready' && row?.staged?.ready === true) || (phase === 'activate' && row?.active !== 'legacy')))) {
          throw new DOMException(`Injected ${phase} quota`, 'QuotaExceededError')
        }
        return put.apply(this, args)
      }
      IDBObjectStore.prototype.add = function(...args: Parameters<IDBObjectStore['add']>) {
        if ((phase === 'issued' && this.name === 'issued') || (phase === 'vault' && this.name === 'bytes')) {
          throw new DOMException(`Injected ${phase} quota`, 'QuotaExceededError')
        }
        return add.apply(this, args)
      }
      let message = ''
      try { await applyBackup(review) }
      catch (error) { message = String(error) }
      finally { IDBObjectStore.prototype.put = put; IDBObjectStore.prototype.add = add }
      const current = await readWorkspaceCatalog()
      failures.push({ phase, message, retained: current.active === state.active && current.previous === null && current.staged === null })
    }

    const interrupted = crypto.randomUUID()
    await updateWorkspaceCatalog(value => ({ ...value, staged: { id: interrupted, ready: false } }))
    const orphan = await openWorkspaceData(interrupted, true)
    orphan.close()
    const active = await applyBackup(review)
    const verified = await openWorkspaceData(active)
    const after = Object.fromEntries(await Promise.all(workspaceStores.map(async store => [store, await verified.tables[store].toArray()])))
    const actualArchive = await new IssuedRepository(verified.invoices).get(saved.draft.id)
    const restoredTarget = await verified.tables.replacements.get(saved.draft.id)
    const hidden = await verified.tables.assetLibrary.count() === 0 && await verified.tables.assetBytes.count() === 1
    const deletedMarker = Boolean(await verified.tables.metadata.get(`deleted:${replacement}`))
    const voidMetadata = Boolean(await verified.tables.metadata.get(`void:${saved.draft.id}`))
    verified.close()
    const committed = await readWorkspaceCatalog()
    let staleCleanupRejected = false
    try { await cleanupRecoveryWorkspace('not-the-retained-generation') } catch { staleCleanupRejected = true }
    return { failures, exact: JSON.stringify(before) === JSON.stringify(after), hidden, restoredTarget, replacement, hashMismatch, cancelled,
      deletedMarker, voidMetadata, currency: actualArchive?.snapshot.currency, calculationVersion: actualArchive?.calculationVersion,
      damageRetained: afterDamage.active === state.active && !afterDamage.staged,
      cancellationRetained: afterCancel.active === state.active && !afterCancel.staged,
      bytes: await actualArchive?.pdf.text() === await pdf.text(), hash: actualArchive?.sha256 === archive.sha256,
      previous: committed.previous, active: committed.active === active, staged: committed.staged, staleCleanupRejected }
  }, { image: Array.from(canvas.toBuffer('image/png')), currency })
  for (const failure of result.failures) {
    expect(failure.message).toContain(`Injected ${failure.phase} quota`)
    expect(failure.retained).toBe(true)
  }
  expect(result).toMatchObject({ exact: true, hidden: true, bytes: true, hash: true, previous: 'legacy', active: true, staged: null,
    staleCleanupRejected: true, hashMismatch: true, cancelled: true, damageRetained: true, cancellationRetained: true })
  expect(result.restoredTarget).toMatchObject({ targetId: result.replacement })
  expect(result).toMatchObject({ deletedMarker: true, voidMetadata: true, currency,
    calculationVersion: currency === 'KWD' ? 'currency-discount-tax-half-up-v1' : 'usd-line-half-up-v1' })
})
