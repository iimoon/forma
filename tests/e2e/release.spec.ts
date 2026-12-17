import { chromium, expect, test, type Page } from '@playwright/test'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { extname, resolve, sep } from 'node:path'
import { build } from 'vite'
import { PDFDocument } from 'pdf-lib'
import { realDraft } from '../fixtures/real-invoices'

const base = 'http://127.0.0.1:4173'
async function selectablePdfText(bytes: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false })
  try {
    const pdf = await task.promise, lines: string[] = []
    for (let index = 1; index <= pdf.numPages; index++) {
      const content = await (await pdf.getPage(index)).getTextContent()
      lines.push(...content.items.filter(item => 'str' in item).map(item => item.str))
    }
    return lines.join('\n')
  } finally { await task.destroy() }
}
async function create(page: Page, origin = base) {
  await page.goto(`${origin}/app/invoices/new`)
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await expect(page.getByLabel('Seller name')).toBeVisible()
  await page.getByLabel('Seller name').fill('Harbor Design Studio')
  await page.getByLabel('Client name').fill('Willow Publishing')
  await page.getByLabel('Issue date').fill('2026-12-01'); await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByRole('button', { name: 'Add line item' }).click()
  await page.getByLabel('Description 1').fill('Release verification service')
  await page.getByLabel('Unit price 1 (USD)', { exact: false }).fill('84.99')
  await page.getByLabel('Quantity 1', { exact: false }).fill('1.25')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  return page.url()
}
async function nativeDrafts(page: Page) {
  return page.evaluate(() => new Promise<ReturnType<typeof realDraft>[]>((resolve, reject) => {
    const request = indexedDB.open('forma-invoices')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result, transaction = database.transaction('invoices'), read = transaction.objectStore('invoices').getAll()
      read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error)
      transaction.oncomplete = () => database.close()
    }
  }))
}

test('canonical creation, compatible redirect, saved URLs and sample data isolation', async ({ page }) => {
  await page.goto('/app/drafts/new')
  await expect(page).toHaveURL('/app/invoices/new')
  await expect(page.getByRole('button', { name: 'Create local draft' })).toBeVisible()
  const address = await create(page), before = await nativeDrafts(page)
  await page.goto('/app/sample-editor')
  await page.getByLabel('Test fixture').selectOption('single')
  const handle = page.getByRole('button', { name: 'Move Notes accent on page 1' })
  await handle.focus(); await handle.press('ArrowRight')
  await expect(page.getByLabel('X position')).toHaveValue('-4')
  expect(await nativeDrafts(page)).toEqual(before)
  await page.goto(address)
  await expect(page.getByLabel('Client name')).toHaveValue('Willow Publishing')
  await page.goto('/app/templates')
  await expect(page.getByRole('link', { name: 'Create an invoice', exact: true })).toHaveAttribute('href', '/app/invoices/new')
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).not.toContainText('No account')
  await expect(page.locator('.privacy-note')).toHaveCount(0)
})

test('uncached offline first visit fails rather than claiming offline availability', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  await context.setOffline(true)
  const page = await context.newPage()
  await expect(page.goto(`${base}/app/invoices/new`)).rejects.toThrow()
  await context.close()
})

test('browser restarts restore incomplete drafts and support first PDF export offline', async () => {
  test.setTimeout(120000)
  const profile = resolve('artifacts/milestone-2f/profiles', crypto.randomUUID())
  let context = await chromium.launchPersistentContext(profile, { viewport: { width: 1440, height: 1000 } })
  try {
    let page = context.pages()[0] ?? await context.newPage()
    const address = await create(page)
    await page.getByLabel('Quantity 1', { exact: false }).fill('1.')
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    await context.close()
    context = await chromium.launchPersistentContext(profile, { viewport: { width: 1440, height: 1000 } })
    await context.setOffline(true)
    page = context.pages()[0] ?? await context.newPage()
    await page.goto(address)
    await expect(page.getByLabel('Quantity 1', { exact: false })).toHaveValue('1.')
    await page.getByLabel('Quantity 1', { exact: false }).fill('2.5')
    await page.getByLabel('Notes', { exact: true }).fill('Committed after browser restart')
    const downloaded = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    const download = await downloaded, bytes = await readFile((await download.path())!), pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(await page.locator('.invoice-paper svg').count())
    const saved = (await nativeDrafts(page))[0]!
    expect(saved.items[0]!.quantityInput).toBe('2.5')
    expect(saved.notes).toBe('Committed after browser restart')
    expect(pdf.getTitle()).toBe(`Invoice ${saved.invoiceNumber}`)
    const text = await selectablePdfText(bytes)
    expect(text).toContain('Committed after browser restart'); expect(text).toContain('$212.48')
    await expect(page.locator('.invoice-paper svg')).toContainText('$212.48')
    await context.close()
    context = await chromium.launchPersistentContext(profile, { viewport: { width: 1440, height: 1000 } })
    await context.setOffline(true)
    page = context.pages()[0] ?? await context.newPage()
    await page.goto(address)
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Committed after browser restart')
    await expect(page.getByLabel('Quantity 1', { exact: false })).toHaveValue('2.5')
  } finally { await context.close() }
})

test('production service-worker update and compatible asset rollback wait safely and preserve committed invoice data', async () => {
  test.setTimeout(180000)
  const directory = resolve('artifacts/milestone-2f/update-fixtures', crypto.randomUUID()), first = resolve(directory, 'a'), second = resolve(directory, 'b')
  await mkdir(directory, { recursive: true }); await cp('dist', first, { recursive: true })
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', plugins: [{
    name: 'release-test-marker',
    transformIndexHtml: html => html.replace('</head>', '<meta name="forma-test-release" content="B"></head>'),
    async generateBundle(_options, bundle) {
      const largeChunks = Object.values(bundle).filter(item => item.type === 'chunk' && Buffer.byteLength(item.code) > 500000).map(item => {
        if (item.type !== 'chunk') throw new Error('Expected a code chunk')
        return { file: item.fileName, bytes: Buffer.byteLength(item.code), modules: Object.entries(item.modules).map(([id, details]) => ({ id, renderedLength: details.renderedLength })).sort((a, b) => b.renderedLength - a.renderedLength).slice(0, 12) }
      })
      await writeFile('artifacts/milestone-2f/chunk-analysis.json', JSON.stringify(largeChunks, null, 2))
    },
  }], build: { outDir: second, emptyOutDir: false } })
  let root = first
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    const requested = resolve(root, `.${decodeURIComponent(pathname)}`)
    if (requested !== root && !requested.startsWith(`${root}${sep}`)) { response.writeHead(403).end(); return }
    const path = pathname.startsWith('/assets/') || /\.(js|css|woff2?|webmanifest)$/.test(pathname) ? requested : resolve(root, 'index.html')
    try {
      let bytes: Buffer
      try { bytes = await readFile(path) }
      catch (error) {
        // A compatible promotion/rollback retains hashed assets from both artifacts.
        if (!pathname.startsWith('/assets/')) throw error
        bytes = await readFile(resolve(root === first ? second : first, `.${pathname}`))
      }
      const extension = extname(path)
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' } as Record<string, string>)[extension] ?? 'application/octet-stream')
      response.end(bytes)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>(resolve => server.listen(4186, '127.0.0.1', resolve))
  const profile = resolve(directory, 'profile')
  const context = await chromium.launchPersistentContext(profile, { viewport: { width: 1440, height: 1000 } })
  try {
    const page = context.pages()[0] ?? await context.newPage()
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
        if (this.name === 'invoices' && sessionStorage.getItem('release-quota') === '1') throw new DOMException('Update test quota', 'QuotaExceededError')
        return put.apply(this, args)
      }
    })
    const address = await create(page, 'http://127.0.0.1:4186')
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    const before = (await nativeDrafts(page))[0]!
    await page.evaluate(() => sessionStorage.setItem('release-quota', '1'))
    await page.getByLabel('Notes', { exact: true }).fill('Retained while update waits')
    await expect(page.locator('.invoice-save-status')).toHaveText('Save failed')
    root = second
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true)
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Retained while update waits')
    expect((await nativeDrafts(page))[0]!.revision).toBe(before.revision)
    await page.evaluate(() => sessionStorage.setItem('release-quota', '0'))
    await page.getByRole('button', { name: 'Retry saving' }).click()
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
    const committed = await nativeDrafts(page)
    await page.close()
    await expect.poll(async () => {
      for (const worker of context.serviceWorkers()) {
        try {
          if (await worker.evaluate(() => { const registration = (globalThis as unknown as { registration: ServiceWorkerRegistration }).registration; return registration.active?.state === 'activated' && !registration.waiting })) return true
        } catch { /* Old worker exits when replaced. */ }
      }
      return false
    }, { timeout: 15000 }).toBe(true)
    const updated = await context.newPage()
    await updated.goto(address)
    await expect(updated.locator('meta[name="forma-test-release"]')).toHaveAttribute('content', 'B')
    expect(await nativeDrafts(updated)).toEqual(committed)
    await expect(updated.getByLabel('Notes', { exact: true })).toHaveValue('Retained while update waits')

    // Roll back application assets only. Do not restore/downgrade/delete local stores.
    root = first
    await updated.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
    await expect.poll(() => updated.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true)
    await expect(updated.locator('meta[name="forma-test-release"]')).toHaveAttribute('content', 'B')
    expect(await nativeDrafts(updated)).toEqual(committed)
    await updated.close()
    await expect.poll(async () => {
      for (const worker of context.serviceWorkers()) {
        try {
          if (await worker.evaluate(() => { const registration = (globalThis as unknown as { registration: ServiceWorkerRegistration }).registration; return registration.active?.state === 'activated' && !registration.waiting })) return true
        } catch { /* Replaced worker exits. */ }
      }
      return false
    }, { timeout: 15000 }).toBe(true)
    await context.setOffline(true)
    const rolledBack = await context.newPage()
    await rolledBack.goto(address)
    await expect(rolledBack.getByLabel('Notes', { exact: true })).toHaveValue('Retained while update waits')
    await expect(rolledBack.locator('meta[name="forma-test-release"]')).toHaveCount(0)
    expect(await nativeDrafts(rolledBack)).toEqual(committed)
    const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')
    await writeFile(resolve(directory, 'rollback.json'), JSON.stringify({
      scope: 'Loopback compatible artifact rollback; synthetic marker build, no storage downgrade or live-host qualification',
      first: { indexSha256: hash(await readFile(resolve(first, 'index.html'))), workerSha256: hash(await readFile(resolve(first, 'sw.js'))) },
      second: { indexSha256: hash(await readFile(resolve(second, 'index.html'))), workerSha256: hash(await readFile(resolve(second, 'sw.js'))) },
      committedDraftsSha256: hash(JSON.stringify(committed)), rolledBackDraftsSha256: hash(JSON.stringify(await nativeDrafts(rolledBack))),
      offlineReopen: true, retainedHashedAssets: true,
    }, null, 2) + '\n')
  } finally {
    await context.close()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})

test('large-invoice editing and large-workspace navigation remain responsive', async ({ page }) => {
  test.setTimeout(120000)
  const address = await create(page), original = (await nativeDrafts(page))[0]!
  await page.evaluate(original => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('forma-invoices')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result, transaction = database.transaction('invoices', 'readwrite'), store = transaction.objectStore('invoices')
      const items = Array.from({ length: 200 }, (_, index) => ({ id: crypto.randomUUID(), description: `Release line ${index + 1}`, quantityInput: '1.25', unitPriceInput: '84.99' }))
      store.put({ ...original, revision: original.revision + 1, items })
      for (let index = 0; index < 1500; index++) store.put({ ...original, id: crypto.randomUUID(), invoiceNumber: `PERF-${index}`, invoiceNumberKey: `PERF-${index}` })
      transaction.oncomplete = () => { database.close(); resolve() }; transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  }), original)
  await page.goto(address)
  await expect(page.getByLabel('Description 200', { exact: false })).toHaveValue('Release line 200')
  const inputStart = Date.now()
  await page.getByLabel('Notes', { exact: true }).fill('Performance verification edit')
  const inputMilliseconds = Date.now() - inputStart
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Performance verification edit')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const saveMilliseconds = Date.now() - inputStart
  const workspaceStart = Date.now()
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(20)
  const workspaceMilliseconds = Date.now() - workspaceStart
  await writeFile('artifacts/milestone-2f/performance.json', JSON.stringify({ items: 200, storedInvoices: 1501, inputMilliseconds, saveMilliseconds, workspaceMilliseconds, note: 'Observed Chromium automation timings on this host, not hardware-independent performance guarantees.' }, null, 2))
})

test('refined dialogs and canonical screens preserve keyboard, responsive and reduced-motion behavior', async ({ page }) => {
  test.setTimeout(120000)
  const address = await create(page)
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  const number = (await nativeDrafts(page))[0]!.invoiceNumber
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const trigger = page.getByRole('button', { name: `Delete ${number}`, exact: true })
    await trigger.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toHaveAccessibleName('Delete this invoice permanently?')
    const bounds = await dialog.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(Math.floor(width / zoom))
    await expect(dialog.locator('.alert-title')).toHaveCSS('font-weight', '600')
    expect(await dialog.evaluate(el => getComputedStyle(el).animationDuration)).toBe('0s')
    expect(await dialog.evaluate(el => el.scrollTop)).toBe(0)
    await page.evaluate(async () => { await document.fonts.ready })
    await page.screenshot({ path: `artifacts/milestone-2f/delete-${width}-zoom${zoom}.png` })
    for (let index = 0; index < 4; index++) { await page.keyboard.press('Tab'); expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true) }
    if (width === 390 && zoom === 2) await page.screenshot({ path: 'artifacts/milestone-2f/delete-390-zoom2-actions.png' })
    await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `artifacts/milestone-2f/workspace-${width}-zoom${zoom}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(address)
  await expect(page.locator('.invoice-paper svg text').first()).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.load('12px "Forma Invoice Preview"')
    await document.fonts.ready
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  })
  await page.screenshot({ path: 'artifacts/milestone-2f/editor-desktop.png', fullPage: true })
  await page.goto('/app/sample-editor')
  await page.getByLabel('Test fixture').selectOption('critical')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.screenshot({ path: 'artifacts/milestone-2f/export-review-desktop.png' })
  await page.keyboard.press('Escape')
})
