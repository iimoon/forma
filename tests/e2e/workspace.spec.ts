import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import type { InvoiceDraft } from '../../src/domain/invoice/model'
import { realDraft } from '../fixtures/real-invoices'

async function create(page: Page, complete = true) {
  await page.goto('/app')
  await page.locator('#route-content').getByRole('link', { name: 'New invoice', exact: true }).click()
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await expect(page).toHaveURL(/\/app\/invoices\/[\w-]+\/edit$/)
  await expect(page.getByLabel('Seller name')).toBeVisible()
  if (complete) {
    await page.getByLabel('Seller name').fill('Harbor Design Studio')
    await page.getByLabel('Client name').fill('Willow Publishing')
    await page.getByLabel('Issue date').fill('2026-12-01'); await page.getByLabel('Due date').fill('2026-12-20')
    await page.getByRole('button', { name: 'Add line item' }).click()
    await page.getByLabel('Description 1').fill('Editorial design')
    await page.getByLabel('Unit price 1 (USD)', { exact: false }).fill('84.99')
    await page.getByLabel('Quantity 1', { exact: false }).fill('1.25')
  }
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  return { id: page.url().split('/').at(-2)!, address: page.url() }
}
async function stored(page: Page): Promise<(InvoiceDraft & { invoiceNumberKey?: string })[]> {
  return page.evaluate(() => new Promise<(InvoiceDraft & { invoiceNumberKey?: string })[]>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction('invoices'), request = transaction.objectStore('invoices').getAll()
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
      transaction.oncomplete = () => database.close()
    }
  }))
}
async function put(page: Page, drafts: unknown[]) {
  await page.evaluate(drafts => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction('invoices', 'readwrite')
      drafts.forEach(draft => transaction.objectStore('invoices').put(draft))
      transaction.oncomplete = () => { database.close(); resolve() }; transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  }), drafts)
}
async function capture(page: Page, name: string) {
  await page.evaluate(async () => { window.scrollTo(0, 0); await document.fonts.ready; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) })
  await page.screenshot({ path: `artifacts/milestone-2e/${name}.png`, fullPage: true })
}

test('empty workspace offers real creation and lists honest persisted summaries', async ({ page }) => {
  await page.goto('/app')
  await expect(page.getByRole('heading', { name: 'A home for your invoices.' })).toBeVisible()
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(0)
  await capture(page, 'empty-1440')
  const { address } = await create(page, false)
  await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
  const row = page.locator('.workspace-invoice-row')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Client not added')
  await expect(row).toContainText('Incomplete')
  await expect(row.getByText('Draft', { exact: true })).toBeVisible()
  await expect(row).not.toContainText('$0.00')
  await row.getByRole('link', { name: /^Open / }).click()
  await expect(page).toHaveURL(address)
  await expect(page.getByLabel('Seller name')).toHaveValue('')
})

test('open, edit, duplicate and confirmed delete remain independent and survive reload', async ({ page }) => {
  const original = await create(page), source = (await stored(page))[0]!
  await page.goto('/app')
  const rows = page.locator('.workspace-invoice-row')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Willow Publishing')
  await expect(rows.first()).toContainText('$106.24')
  const duplicate = rows.first().getByRole('button', { name: /^Duplicate / })
  await duplicate.focus(); await duplicate.press('Enter')
  await expect(rows).toHaveCount(2)
  const all = await stored(page), copy = all.find(draft => draft.id !== original.id)!
  expect(copy.invoiceNumber).not.toBe(source.invoiceNumber)
  expect(copy.items[0]!.id).not.toBe(source.items[0]!.id)
  await page.getByRole('link', { name: `Open ${copy.invoiceNumber}`, exact: true }).click()
  await page.getByLabel('Client name').fill('Independent copy')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.goto('/app')
  await expect(rows.filter({ hasText: copy.invoiceNumber })).toContainText('Independent copy')
  await expect(rows.filter({ hasText: source.invoiceNumber })).toContainText('Willow Publishing')
  const remove = page.getByRole('button', { name: `Delete ${copy.invoiceNumber}`, exact: true })
  await remove.click()
  await page.getByRole('button', { name: 'Keep invoice', exact: true }).click()
  await expect(remove).toBeFocused()
  expect(await stored(page)).toHaveLength(2)
  await remove.click()
  await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Recent invoices', exact: true })).toBeFocused()
  await page.reload()
  await expect(rows).toHaveCount(1)
  expect((await stored(page))[0]!.id).toBe(original.id)
})

test('cross-tab edits refresh workspace and stale delete confirmation cannot remove a newer revision', async ({ page, context }) => {
  const { address, id } = await create(page), number = (await stored(page))[0]!.invoiceNumber
  await page.goto('/app')
  const other = await context.newPage(); await other.goto(address)
  await expect(other.getByLabel('Client name')).toBeVisible()
  await page.getByRole('button', { name: `Delete ${number}`, exact: true }).click()
  await other.getByLabel('Client name').fill('Changed in another tab')
  await expect(other.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.bringToFront()
  await expect(page.locator('.workspace-invoice-row')).toContainText('Changed in another tab')
  await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('changed or was removed')
  expect((await stored(page)).find(draft => draft.id === id)?.client.name).toBe('Changed in another tab')
  await page.getByRole('button', { name: 'Keep invoice', exact: true }).click()
  await page.getByRole('button', { name: `Delete ${number}`, exact: true }).click()
  await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(0)
  await other.bringToFront()
  await expect(other.getByRole('heading', { name: 'This invoice was removed in another tab.' })).toBeVisible()
  await other.close()
})

test('storage failure and corrupt records remain distinct from empty data and retry is safe', async ({ page }) => {
  await create(page)
  const original = (await stored(page))[0]!
  await put(page, [{ ...original, schemaVersion: 99, preserve: 'Unknown invoice content' }])
  await page.goto('/app')
  await expect(page.getByRole('heading', { name: 'Some saved data couldn’t be read safely.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A home for your invoices.' })).toHaveCount(0)
  await capture(page, 'corrupt-record')
  expect((await stored(page))[0]!.schemaVersion).toBe(99)
  await page.getByRole('button', { name: 'Retry opening invoices' }).click()
  await expect(page.getByRole('heading', { name: 'Some saved data couldn’t be read safely.' })).toBeVisible()
  expect((await stored(page))[0]!.schemaVersion).toBe(99)
  // Restore only this disposable test fixture to verify retry, not a production repair path.
  await put(page, [original])
  // A raw native repair bypasses Dexie's live-query cache/invalidation. A fresh
  // document is required; the production app does not offer arbitrary repair.
  await page.reload()
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(1)
  await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true }) })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your saved invoices couldn’t open.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A home for your invoices.' })).toHaveCount(0)
  await capture(page, 'storage-unavailable-1440')
})

test('loading saved data is explicit and never briefly claims an empty workspace', async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args: Parameters<IDBFactory['open']>) {
      const request = original.apply(this, args)
      // Keep the real open request pending from the app's perspective so its
      // asynchronous loading state can be inspected deterministically.
      request.addEventListener('success', event => event.stopImmediatePropagation())
      return request
    }
  })
  await page.goto('/app')
  await expect(page.getByRole('status').filter({ hasText: 'Opening local workspace…' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A home for your invoices.' })).toHaveCount(0)
  await capture(page, 'loading-1440')
})

test('failed duplication and deletion retain committed invoice data', async ({ page }) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add, remove = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) {
      if (this.name === 'invoices' && sessionStorage.getItem('fail-management') === '1') throw new DOMException('Quota fixture', 'QuotaExceededError')
      return add.apply(this, args)
    }
    IDBObjectStore.prototype.delete = function (...args: Parameters<IDBObjectStore['delete']>) {
      if (this.name === 'invoices' && sessionStorage.getItem('fail-management') === '1') throw new DOMException('Delete fixture', 'QuotaExceededError')
      return remove.apply(this, args)
    }
  })
  await create(page)
  const before = await stored(page)
  await page.goto('/app')
  await page.evaluate(() => sessionStorage.setItem('fail-management', '1'))
  await page.getByRole('button', { name: /^Duplicate / }).click()
  await expect(page.getByRole('heading', { name: 'Action couldn’t finish' })).toBeVisible()
  expect(await stored(page)).toEqual(before)
  await page.getByRole('button', { name: /^Delete / }).click()
  await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('storage is full')
  expect(await stored(page)).toEqual(before)
  await page.getByRole('button', { name: 'Keep invoice', exact: true }).click()
})

test('responsive populated workspace retains action reachability and short delete dialogs at zoom', async ({ page }) => {
  test.setTimeout(120000)
  await create(page)
  const source = (await stored(page))[0]!
  await put(page, [{ ...source, client: { ...source.client, name: 'A very long client name for editorial publishing and design projects '.repeat(2) } }])
  await page.goto('/app')
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(1)
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    const remove = page.getByRole('button', { name: /^Delete / })
    await remove.focus(); await expect(remove).toBeFocused()
    expect(await remove.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid')
    const bounds = await remove.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(Math.floor(width / zoom) + 1)
    const clipped = await page.getByRole('main').evaluate(main => Array.from(main.querySelectorAll('h1,h2,h3,p,strong,time')).filter(element => {
      if (!element.getClientRects().length) return false
      const range = document.createRange(); range.selectNodeContents(element)
      return Array.from(range.getClientRects()).some(rect => rect.left < -1 || rect.right > innerWidth + 1)
    }).map(element => element.textContent))
    expect(clipped).toEqual([])
    await capture(page, `workspace-${width}-zoom${zoom}`)
  }
  for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(390 / zoom), height: Math.floor(240 / zoom) })
    const trigger = page.getByRole('button', { name: /^Delete / })
    await trigger.click()
    const dialog = page.getByRole('alertdialog'), bounds = await dialog.boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(0); expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(Math.floor(240 / zoom))
    expect(await dialog.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true) }
    await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused()
  }
})

test('export remains correct beyond 1000 invoices and finds older normalized-number conflicts', async ({ page }) => {
  test.setTimeout(120000)
  const { id } = await create(page), source = (await stored(page))[0]!
  const archive = Array.from({ length: 1205 }, (_, index) => ({ ...source, id: crypto.randomUUID(), invoiceNumber: `ARCHIVE-${index}`, invoiceNumberKey: `ARCHIVE-${index}`,
    updatedAt: source.createdAt, items: source.items.map(item => ({ ...item, id: crypto.randomUUID() })) }))
  await put(page, archive)
  expect(await stored(page)).toHaveLength(1206)
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const download = await downloaded, pdf = await PDFDocument.load(await readFile((await download.path())!))
  expect(pdf.getTitle()).toBe(`Invoice ${source.invoiceNumber}`)
  expect(pdf.getAuthor()).toBe('Harbor Design Studio'); expect(pdf.getPageCount()).toBe(1)
  await expect(page.locator('.invoice-paper svg')).toContainText('$106.24')
  const duplicate = { ...archive[0]!, invoiceNumber: `  ${source.invoiceNumber.toLowerCase()}  `, invoiceNumberKey: source.invoiceNumber.trim().toUpperCase() }
  await put(page, [duplicate])
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'This invoice number is used by another invoice.' })).toBeVisible()
  expect((await stored(page)).find(draft => draft.id === id)?.invoiceNumber).toBe(source.invoiceNumber)
  await page.goto('/app')
  await expect(page.locator('.workspace-invoice-row')).toHaveCount(20)
  await expect(page.locator('.workspace-invoice-row').first()).toContainText(source.invoiceNumber)
})

test('offline workspace supports creation, independent duplication and confirmed deletion', async ({ page, context }) => {
  await page.goto('/app')
  await expect(page.getByRole('heading', { name: 'A home for your invoices.' })).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  try {
    await create(page, false)
    await page.getByRole('link', { name: 'Workspace', exact: true }).last().click()
    await page.getByRole('button', { name: /^Duplicate / }).click()
    await expect(page.locator('.workspace-invoice-row')).toHaveCount(2)
    await page.locator('.workspace-invoice-row').first().getByRole('button', { name: /^Delete / }).click()
    await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
    // A click does not await IndexedDB. Confirm the transaction completed before
    // deliberately reloading (which can otherwise abort the pending deletion).
    await expect(page.getByRole('status').filter({ hasText: /^Deleted / })).toBeVisible()
    await page.reload()
    await expect(page.locator('.workspace-invoice-row')).toHaveCount(1)
  } finally { await context.setOffline(false) }
})

test('a populated version-1 database upgrades and exports more than 1000 retained legacy drafts', async ({ page }) => {
  test.setTimeout(120000)
  const target = { ...realDraft(), invoiceNumber: '  legacy-export-é  ' }
  const drafts = [target, ...Array.from({ length: 1005 }, (_, index) => ({ ...realDraft(), id: crypto.randomUUID(), invoiceNumber: `LEGACY-${index}` }))]
  await page.goto('/')
  await page.evaluate(drafts => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('forma-invoices', 10)
    request.onupgradeneeded = () => {
      const invoices = request.result.createObjectStore('invoices', { keyPath: 'id' })
      for (const key of ['updatedAt', 'invoiceNumber']) invoices.createIndex(key, key)
      request.result.createObjectStore('recovery', { keyPath: 'invoiceId' }); request.result.createObjectStore('metadata', { keyPath: 'key' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result, transaction = database.transaction('invoices', 'readwrite')
      drafts.forEach(draft => transaction.objectStore('invoices').put(draft))
      transaction.oncomplete = () => { database.close(); resolve() }; transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  }), drafts)
  await page.goto(`/app/invoices/${target.id}/edit`)
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const download = await downloaded, pdf = await PDFDocument.load(await readFile((await download.path())!))
  expect(pdf.getTitle()).toBe(`Invoice ${target.invoiceNumber.trim()}`)
  const retained = await stored(page)
  expect(retained).toHaveLength(1006)
  const current = retained.find(draft => draft.id === target.id)!
  expect(current.invoiceNumber).toBe(target.invoiceNumber)
  expect(current.invoiceNumberKey).toBe('LEGACY-EXPORT-É')
  expect(current.items).toEqual(target.items)
})
