import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import type { InvoiceDraft } from '../../src/domain/invoice/model'

async function start(page: Page) {
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await expect(page).toHaveURL(/\/app\/invoices\/[\w-]+\/edit$/)
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  return page.url().split('/').at(-2)!
}
async function complete(page: Page) {
  await page.getByLabel('Issue date').fill('2026-12-01')
  await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByLabel('Seller name').fill('Harbor Design Studio')
  await page.getByLabel('Seller address').fill('25 Market Lane\nPortland 97035')
  await page.getByLabel('Client name').fill('Willow Publishing')
  await page.getByRole('button', { name: 'Add line item' }).click()
  await page.getByLabel('Description 1').fill('Editorial design')
  await page.getByLabel('Quantity 1', { exact: false }).fill('1.25')
  await page.getByLabel('Unit price 1 (USD)', { exact: false }).fill('84.99')
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
}
async function record(page: Page, id: string): Promise<InvoiceDraft> {
  return page.evaluate(id => new Promise<InvoiceDraft>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction('invoices'), request = transaction.objectStore('invoices').get(id)
      request.onsuccess = () => resolve(request.result as InvoiceDraft)
      request.onerror = () => reject(request.error)
      transaction.oncomplete = () => database.close()
    }
  }), id)
}
async function replace(page: Page, draft: InvoiceDraft) {
  await page.evaluate(draft => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction('invoices', 'readwrite')
      transaction.objectStore('invoices').put(draft)
      transaction.oncomplete = () => { database.close(); resolve() }
      transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  }), draft)
}
async function quotaControl(page: Page) {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'invoices' && sessionStorage.getItem('forma-test-quota') === '1') throw new DOMException('Test quota failure', 'QuotaExceededError')
      return original.apply(this, args)
    }
  })
}
async function screenshot(page: Page, path: string) {
  // Scroll first: Chromium's beyond-viewport capture can otherwise paint fixed
  // offscreen skip links at the old scroll offset in a full-page image.
  await page.evaluate(async () => { window.scrollTo(0, 0); await document.fonts.ready; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) })
  await page.screenshot({ path, fullPage: true })
}

test('real invoice edits autosave, restore incomplete inputs and export the committed revision', async ({ page }) => {
  const id = await start(page)
  await complete(page)
  await page.getByLabel('Notes', { exact: true }).fill('Thank you for the project.')
  await page.getByLabel('Payment instructions').fill('Bank transfer\nAccount ending 9876')
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  await expect(page.locator('.invoice-paper svg')).toHaveCount(1)
  await expect(page.locator('.invoice-paper svg')).toContainText('Harbor Design Studio')
  await expect(page.locator('.invoice-paper svg')).toContainText('$106.24')
  await page.getByLabel('Quantity 1', { exact: false }).fill('1.')
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Quantity 1', { exact: false })).toHaveValue('1.')
  await expect(page.locator('.invoice-paper svg')).toHaveCount(0)
  await page.getByLabel('Quantity 1', { exact: false }).fill('2.5')
  // Export intentionally starts before the debounce; it must flush these edits.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const download = await downloadPromise, path = await download.path()
  expect(path).not.toBeNull()
  const saved = await record(page, id), pdf = await PDFDocument.load(await readFile(path!))
  expect(saved.items[0]?.quantityInput).toBe('2.5')
  expect(pdf.getTitle()).toBe(`Invoice ${saved.invoiceNumber}`)
  expect(pdf.getAuthor()).toBe('Harbor Design Studio')
  expect(pdf.getPageCount()).toBe(1)
  await expect(page.locator('.invoice-paper svg')).toContainText('$212.48')
})

test('quota failures retain local edits, protect navigation, and retry without data loss', async ({ page }) => {
  await quotaControl(page)
  const id = await start(page)
  await page.evaluate(() => sessionStorage.setItem('forma-test-quota', '1'))
  await page.getByLabel('Seller name').fill('Unsaved seller')
  await expect(page.getByRole('heading', { name: 'Your changes haven’t been saved.' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Save failed' })).toBeVisible()
  expect((await record(page, id)).seller.name).toBe('')
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Stay here' }).click()
  await expect(page.getByLabel('Seller name')).toHaveValue('Unsaved seller')
  await page.evaluate(() => sessionStorage.setItem('forma-test-quota', '0'))
  await page.getByRole('button', { name: 'Retry saving' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  expect((await record(page, id)).seller.name).toBe('Unsaved seller')
})

test('cross-tab conflicts pause writes, preserve local input and reload only by explicit choice', async ({ page, context }) => {
  await quotaControl(page)
  const id = await start(page), address = page.url()
  const other = await context.newPage()
  await other.goto(address)
  await expect(other.getByLabel('Seller name')).toBeVisible()
  await page.evaluate(() => sessionStorage.setItem('forma-test-quota', '1'))
  await page.getByLabel('Seller name').fill('Local unsaved choice')
  await expect(page.getByRole('status').filter({ hasText: 'Save failed' })).toBeVisible()
  // sessionStorage is per tab. The second editor can commit normally.
  await other.getByLabel('Seller name').fill('Committed in second tab')
  await expect(other.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  await page.bringToFront()
  await expect(page.getByRole('heading', { name: 'This invoice changed in another tab.' })).toBeVisible()
  await expect(page.getByLabel('Seller name')).toHaveValue('Local unsaved choice')
  expect((await record(page, id)).seller.name).toBe('Committed in second tab')
  await page.getByRole('button', { name: 'Load saved version', exact: true }).click()
  await page.getByRole('button', { name: 'Keep local edits' }).click()
  await expect(page.getByLabel('Seller name')).toHaveValue('Local unsaved choice')
  await page.getByRole('button', { name: 'Load saved version', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Load saved version', exact: true }).click()
  await expect(page.getByLabel('Seller name')).toHaveValue('Committed in second tab')
  await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
  await other.close()
})

test('two active editors racing from one revision cannot both commit or overwrite the loser’s input', async ({ page, context }) => {
  const id = await start(page), other = await context.newPage()
  await other.goto(page.url())
  await expect(other.getByLabel('Seller name')).toBeVisible()
  await Promise.all([page.getByLabel('Seller name').fill('Writer A'), other.getByLabel('Seller name').fill('Writer B')])
  await expect.poll(async () => [await page.locator('.invoice-save-status').textContent(), await other.locator('.invoice-save-status').textContent()].sort()).toEqual(['Conflict — saving paused', 'Saved locally'].sort())
  const committed = await record(page, id)
  expect(['Writer A', 'Writer B']).toContain(committed.seller.name)
  expect(committed.revision).toBe(2)
  await expect(page.getByLabel('Seller name')).toHaveValue('Writer A')
  await expect(other.getByLabel('Seller name')).toHaveValue('Writer B')
  await other.close()
})

test('internal navigation flushes, browser unload warns, and failed drafts can be explicitly left', async ({ page }) => {
  await quotaControl(page)
  const id = await start(page), address = page.url()
  await page.getByLabel('Seller name').fill('Committed on navigation')
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  await expect(page).toHaveURL(/\/app$/)
  await page.goto(address)
  await expect(page.getByLabel('Seller name')).toHaveValue('Committed on navigation')
  await page.evaluate(() => sessionStorage.setItem('forma-test-quota', '1'))
  await page.getByLabel('Seller name').fill('Must remain local')
  await expect(page.getByRole('status').filter({ hasText: 'Save failed' })).toBeVisible()
  const dialog = page.waitForEvent('dialog')
  const reload = page.evaluate(() => window.location.reload())
  const warning = await dialog
  expect(warning.type()).toBe('beforeunload')
  await warning.dismiss()
  await reload.catch(() => undefined)
  await expect(page.getByLabel('Seller name')).toHaveValue('Must remain local')
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  await page.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).toHaveURL(/\/app$/)
  expect((await record(page, id)).seller.name).toBe('Committed on navigation')
})

test('zero-item drafts persist, validation is accessible and unsafe amounts cannot export', async ({ page }) => {
  const id = await start(page)
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'PDF not exported' })).toBeVisible()
  await expect(page.getByLabel('Seller name')).toHaveAttribute('aria-invalid', 'true')
  expect((await record(page, id)).items).toHaveLength(0)
  await complete(page)
  await page.getByLabel('Quantity 1', { exact: false }).fill('999999.1234')
  await page.getByLabel('Unit price 1 (USD)', { exact: false }).fill('9999999901.58')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'PDF not exported' })).toBeVisible()
  await expect(page.locator('.invoice-editor')).toContainText('exact line product must be below')
  expect((await record(page, id)).items[0]?.quantityInput).toBe('999999.1234')
  await page.getByLabel('Quantity 1', { exact: false }).fill('1')
  await page.getByLabel('Unit price 1 (USD)', { exact: false }).fill('10')
  await page.getByLabel('Notes', { exact: true }).fill('漢字')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'missing-glyph' }).first()).toBeVisible()
  expect((await record(page, id)).notes).toBe('漢字')
})

test('edits made while PDF code loads cancel the overtaken export', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  let release!: () => void, seen!: () => void
  const gate = new Promise<void>(resolve => { release = resolve }), requested = new Promise<void>(resolve => { seen = resolve })
  await page.route('**/assets/pdf-*.js', async route => { seen(); await gate; await route.continue() })
  const downloads: string[] = []
  page.on('download', download => downloads.push(download.suggestedFilename()))
  try {
    await start(page); await complete(page)
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    await requested
    await page.getByLabel('Notes', { exact: true }).fill('Changed while PDF loads')
    await expect(page.getByRole('status').filter({ hasText: 'Saved locally' })).toBeVisible()
    release()
    await expect(page.getByRole('heading', { name: 'PDF not exported' })).toBeVisible()
    expect(downloads).toEqual([])
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Changed while PDF loads')
  } finally { release(); await context.close() }
})

test('responsive content/preview, full-size inspection and keyboard access at target widths and zoom', async ({ page }) => {
  test.setTimeout(120000)
  await start(page); await complete(page)
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    const switcher = page.getByRole('group', { name: 'Editor view' })
    if (await switcher.isVisible()) {
      await switcher.getByRole('button', { name: 'Preview', exact: true }).click()
      await expect(page.locator('.invoice-paper svg')).toBeVisible()
      await page.getByLabel('Preview size').selectOption('actual')
      await page.getByRole('region', { name: 'Invoice pages' }).focus()
      await page.keyboard.press('ArrowRight')
      const overflows = await page.getByRole('region', { name: 'Invoice pages' }).evaluate(el => el.scrollWidth > el.clientWidth)
      if (overflows) await expect.poll(() => page.getByRole('region', { name: 'Invoice pages' }).evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
      // Document-only Preview can fit a true 100% A4 page on wide screens.
      // In that case check its physical CSS size instead of inventing overflow.
      else expect(await page.locator('.invoice-paper').first().evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(794, 0)
      await page.getByLabel('Preview size').selectOption('fit')
      await screenshot(page, `artifacts/milestone-2d/preview-${width}-zoom${zoom}.png`)
      await switcher.getByRole('button', { name: 'Content', exact: true }).click()
    }
    await expect(page.getByLabel('Seller name')).toBeVisible()
    await page.getByRole('button', { name: 'Export PDF', exact: true }).focus()
    await expect(page.getByRole('button', { name: 'Export PDF', exact: true })).toBeFocused()
    const outsideForm = await page.locator('.invoice-form').evaluate(form => {
      const box = form.getBoundingClientRect()
      return Array.from(form.querySelectorAll('input,textarea,button')).filter(control => { const bounds = control.getBoundingClientRect(); return bounds.left < box.left || bounds.right > box.right + 1 }).length
    })
    expect(outsideForm).toBe(0)
    await screenshot(page, `artifacts/milestone-2d/editor-${width}-zoom${zoom}.png`)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  }
})

test('50/200-item restored drafts paginate and export through the same resolved pages', async ({ page }) => {
  test.setTimeout(120000)
  const id = await start(page)
  await complete(page)
  const original = await record(page, id)
  for (const count of [50, 200]) {
    const draft = { ...original, revision: original.revision + count, notes: 'Long notes\n'.repeat(100), paymentInstructions: 'Payment line\n'.repeat(100),
      items: Array.from({ length: count }, (_, index) => ({ id: crypto.randomUUID(), description: `Service ${index + 1}`, quantityInput: '1.25', unitPriceInput: '84.99' })) }
    await replace(page, draft)
    await page.reload()
    await expect(page.getByLabel(`Description ${count}`, { exact: false })).toHaveValue(`Service ${count}`)
    await expect.poll(() => page.locator('.invoice-paper svg').count()).toBeGreaterThan(1)
    const downloaded = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    const download = await downloaded, pdf = await PDFDocument.load(await readFile((await download.path())!))
    expect(pdf.getPageCount()).toBe(await page.locator('.invoice-paper svg').count())
    expect(pdf.getTitle()).toBe(`Invoice ${draft.invoiceNumber}`)
  }
})

test('offline reload restores a real draft and supports edits plus committed PDF export', async ({ page, context }) => {
  const id = await start(page)
  await complete(page)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.getByLabel('Seller name')).toHaveValue('Harbor Design Studio')
    await page.getByLabel('Notes', { exact: true }).fill('Edited offline')
    const downloaded = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    const download = await downloaded
    expect((await PDFDocument.load(await readFile((await download.path())!))).getPageCount()).toBe(1)
    expect((await record(page, id)).notes).toBe('Edited offline')
  } finally { await context.setOffline(false) }
})

test('fresh invoice-number checks reject duplicates without altering either draft', async ({ page }) => {
  const first = await start(page); await complete(page)
  const number = (await record(page, first)).invoiceNumber
  const second = await start(page); await complete(page)
  await page.getByLabel('Invoice number').fill(number)
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'This invoice number is used by another invoice.' })).toBeVisible()
  expect((await record(page, first)).invoiceNumber).toBe(number)
  expect((await record(page, second)).invoiceNumber).toBe(number)
})

test('missing, corrupt and unavailable storage never hydrate an invented blank draft', async ({ page }) => {
  const id = await start(page), draft = await record(page, id)
  // Intentionally malformed, disposable fixture; the application must retain it.
  await replace(page, { ...draft, schemaVersion: 99 } as unknown as InvoiceDraft)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your draft couldn’t open.' })).toBeVisible()
  expect((await record(page, id)).schemaVersion).toBe(99)
  await page.goto(`/app/invoices/${crypto.randomUUID()}/edit`)
  await expect(page.getByRole('heading', { name: 'This draft isn’t here.' })).toBeVisible()
  await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true }) })
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await expect(page.getByRole('alert')).toContainText('unavailable')
  await expect(page).toHaveURL(/\/app\/invoices\/new$/)
})

test('unsupported native date years report an error without crashing or changing stored dates', async ({ page }) => {
  const id = await start(page), before = (await record(page, id)).issueDate
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByLabel('Issue date').fill('10000-12-01')
  await expect(page.getByText('Use a year from 0001 to 9999. This date was not applied.')).toBeVisible()
  await expect(page.getByLabel('Issue date')).toHaveValue(before)
  expect((await record(page, id)).issueDate).toBe(before)
  expect(errors).toEqual([])
  // A native fill of the already displayed date may emit no change event.
  // Choose a distinct valid date even when this test runs on 2 December 2026.
  const corrected = before === '2026-12-02' ? '2026-12-03' : '2026-12-02'
  await page.getByLabel('Issue date').fill(corrected)
  await expect(page.getByLabel('Issue date')).toHaveAttribute('aria-invalid', 'false')
  await expect.poll(async () => (await record(page, id)).issueDate).toBe(corrected)
})

test('short-height navigation dialogs scroll, trap focus, close with Escape and restore focus at zoom', async ({ page }) => {
  await quotaControl(page)
  await start(page)
  await page.evaluate(() => sessionStorage.setItem('forma-test-quota', '1'))
  await page.getByLabel('Seller name').fill('Uncommitted draft')
  await expect(page.getByRole('status').filter({ hasText: 'Save failed' })).toBeVisible()
  for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(390 / zoom), height: Math.floor(240 / zoom) })
    const trigger = page.getByRole('link', { name: 'Workspace', exact: true }).last()
    await trigger.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    const box = await dialog.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(Math.floor(240 / zoom))
    expect(await dialog.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    for (let index = 0; index < 6; index++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(trigger).toBeFocused()
  }
})
