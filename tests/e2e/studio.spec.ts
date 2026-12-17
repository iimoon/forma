import { expect, test, type Page } from '@playwright/test'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import type { TemplateRecord } from '../../src/domain/template/model'
import type { InvoiceDraft } from '../../src/domain/invoice/model'

async function records<T>(page: Page, store: 'templates' | 'invoices'): Promise<T[]> {
  return page.evaluate(store => new Promise<T[]>((resolve, reject) => {
    const request = indexedDB.open('forma-invoices')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result, transaction = database.transaction(store, 'readonly'), read = transaction.objectStore(store).getAll()
      read.onerror = () => reject(read.error)
      transaction.oncomplete = () => { database.close(); resolve(read.result as T[]) }
      transaction.onabort = () => { database.close(); reject(transaction.error) }
    }
  }), store)
}
async function createTemplate(page: Page, starter = 'forma-classic', name = 'Local design') {
  await page.goto(`/app/templates/new?starter=${starter}`)
  await page.getByLabel('Template name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create local template', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/templates\/[^/]+\/edit$/)
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  return (await records<TemplateRecord>(page, 'templates')).find(record => record.name === name)!
}
async function waitTemplateColor(page: Page, color: string) {
  await expect.poll(async () => (await records<TemplateRecord>(page, 'templates'))[0]?.design.page.background).toBe(color)
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
}
async function fillInvoice(page: Page) {
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
  await page.getByLabel('Seller name (required)', { exact: true }).fill('Private seller studio')
  await page.getByLabel('Client name (required)', { exact: true }).fill('Confidential client')
  await page.getByLabel('Issue date (required)', { exact: true }).fill('2026-12-03')
  await page.getByLabel('Due date (required)', { exact: true }).fill('2026-12-17')
  await page.getByRole('button', { name: 'Add line item', exact: true }).click()
  await page.getByLabel('Description 1', { exact: false }).fill('Design work')
  await page.getByLabel('Quantity 1', { exact: false }).fill('1.25')
  await page.getByLabel('Unit price 1', { exact: false }).fill('84.99')
  await page.getByLabel('Notes', { exact: true }).fill('Private content note')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  return (await records<InvoiceDraft>(page, 'invoices'))[0]!
}
async function designView(page: Page) {
  await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
}
async function screenshot(page: Page, path: string) {
  // Chromium full-page captures can paint fixed offscreen skip links at the
  // previous scroll offset. Settle scrolling/fonts before capturing the page.
  await page.evaluate(async () => { scrollTo(0, 0); await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
  await page.screenshot({ path, fullPage: true })
}
test.beforeAll(async () => { await mkdir('artifacts/milestone-3c', { recursive: true }) })

test('Studio saves, reopens, coalesces history and commits undo/redo as new revisions', async ({ page }) => {
  const source = await createTemplate(page)
  await page.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await waitTemplateColor(page, '#eeeeee')
  await page.getByRole('button', { name: 'Undo design change' }).click()
  await waitTemplateColor(page, '#ffffff')
  const undone = (await records<TemplateRecord>(page, 'templates'))[0]!
  expect(undone.revision).toBeGreaterThan(source.revision)
  await page.getByRole('button', { name: 'Redo design change' }).click()
  await waitTemplateColor(page, '#eeeeee')
  await page.reload()
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#eeeeee')
  await expect(page.getByRole('button', { name: 'Undo design change' })).toBeDisabled()
})

test('Blank remains saveable, fields remain protected while unapplied, and section/element changes are undoable', async ({ page }) => {
  await createTemplate(page, 'blank')
  expect((await records<TemplateRecord>(page, 'templates'))[0]!.design.sections).toHaveLength(0)
  await page.getByRole('combobox', { name: 'Add section', exact: true }).selectOption('identity')
  await page.getByRole('combobox', { name: 'Add section', exact: true }).selectOption('items-totals')
  await page.getByRole('button', { name: 'Add Rectangle', exact: true }).click()
  await page.getByLabel('Width (mm)', { exact: true }).fill('0')
  await expect(page.getByLabel('Width (mm)', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('.studio-save-status')).toHaveText('Unapplied property value')
  await page.locator('.studio-toolbar').getByRole('link', { name: 'Templates', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toHaveAccessibleName('Keep your template changes?')
  await page.getByRole('button', { name: 'Stay here' }).click()
  await expect(page.getByLabel('Width (mm)', { exact: true })).toHaveValue('0')
  await page.getByRole('button', { name: 'Reset unapplied values' }).click()
  await expect(page.getByLabel('Width (mm)', { exact: true })).toHaveValue('40')
  await page.getByRole('button', { name: 'Remove element', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Page & typography', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Undo design change' }).click()
  await expect(page.getByRole('group', { name: 'Element selection' }).getByRole('button')).toHaveCount(1)
})

test('invoice-owned designs survive source edits/deletion and export the committed customized revision', async ({ page, context }) => {
  const source = await createTemplate(page, 'editorial')
  await page.getByRole('button', { name: 'Use for invoice', exact: true }).click()
  const invoice = await fillInvoice(page)
  expect(invoice.schemaVersion).toBe(2)
  await expect(page.getByRole('region', { name: 'Invoice details', exact: true })).toContainText('Custom design')
  await designView(page)
  await page.getByLabel('Paper color', { exact: true }).fill('#fffcee')
  await expect.poll(async () => (await records<InvoiceDraft>(page, 'invoices'))[0]!.design.schemaVersion === 2 ? ((await records<InvoiceDraft>(page, 'invoices'))[0]!.design as TemplateRecord['design']).page.background : '').toBe('#fffcee')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const other = await context.newPage()
  await other.goto(`/app/templates/${source.id}/edit`)
  await other.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await waitTemplateColor(other, '#eeeeee')
  await other.goto('/app/templates')
  await other.getByRole('button', { name: 'Delete Local design', exact: true }).click()
  await other.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect.poll(async () => (await records<TemplateRecord>(other, 'templates')).length).toBe(0)
  const retained = (await records<InvoiceDraft>(page, 'invoices'))[0]!
  expect(retained.design).toMatchObject({ schemaVersion: 2, page: { background: '#fffcee' } })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const file = await download, pdf = await PDFDocument.load(await readFile((await file.path())!))
  expect(pdf.getTitle()).toBe(`Invoice ${invoice.invoiceNumber}`)
  expect(pdf.getAuthor()).toBe('Private seller studio')
  await page.reload(); await designView(page)
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#fffcee')
})

test('Save as Template excludes invoice content and requires review/removal of literal decorative text', async ({ page }) => {
  await page.goto('/app/invoices/new'); const invoice = await fillInvoice(page)
  await designView(page)
  await page.getByRole('region',{name:'Element library'}).locator('summary').filter({hasText:/^Text$/}).click()
  await page.getByRole('button',{name:'Add Text',exact:true}).click()
  await page.getByRole('textbox', { name: 'Printed text', exact: true }).fill('Private reference 1234')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByRole('button', { name: 'Save as template', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toHaveAccessibleName('Save as template')
  await dialog.getByLabel('Template name', { exact: true }).fill('Reusable safe design')
  await expect(dialog.getByRole('button', { name: 'Save independent template' })).toBeDisabled()
  await expect(dialog).toContainText('Private reference 1234')
  await dialog.getByRole('button', { name: 'Remove literal text' }).click()
  await dialog.getByRole('button', { name: 'Save independent template' }).click()
  await expect(dialog).toHaveAccessibleName('Template saved locally')
  const template = (await records<TemplateRecord>(page, 'templates'))[0]!, serialized = JSON.stringify(template)
  for (const privateText of ['Private seller studio', 'Confidential client', 'Private content note', 'Private reference 1234', invoice.invoiceNumber]) expect(serialized).not.toContain(privateText)
  const retained = (await records<InvoiceDraft>(page, 'invoices'))[0]!
  if (retained.design.schemaVersion !== 2) throw new Error('Expected v2 design.')
  expect(retained.design.decorations).toContainEqual(expect.objectContaining({ kind: 'text', text: 'Private reference 1234' }))
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save as template', exact: true })).toBeFocused()
})

test('hidden populated notes require committed-revision acknowledgement without discarding content', async ({ page }) => {
  await page.goto('/app/invoices/new'); await fillInvoice(page)
  await designView(page)
  await page.getByRole('button', { name: 'Notes', exact: true }).click()
  await page.getByLabel('Print this section', { exact: true }).uncheck()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toHaveAccessibleName('Review export warnings')
  await expect(dialog).toContainText('Populated notes content will not be printed')
  await dialog.getByRole('button', { name: 'Back to invoice' }).click()
  await expect(page.getByRole('button', { name: 'Export PDF', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export reviewed revision' }).click()
  const file = await download
  expect((await readFile((await file.path())!)).length).toBeGreaterThan(1000)
  expect((await records<InvoiceDraft>(page, 'invoices'))[0]!.notes).toBe('Private content note')
})

test('template quota failures retain edits and cross-tab conflicts require explicit saved-version reload', async ({ page, context }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'templates' && sessionStorage.getItem('studio-quota') === '1') throw new DOMException('Injected quota', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  const source = await createTemplate(page), other = await context.newPage()
  await other.goto(`/app/templates/${source.id}/edit`)
  await expect(other.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.evaluate(() => sessionStorage.setItem('studio-quota', '1'))
  await page.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await expect(page.locator('.studio-save-status')).toHaveText('Save failed')
  expect((await records<TemplateRecord>(page, 'templates'))[0]!.design.page.background).toBe('#ffffff')
  await other.getByLabel('Paper color', { exact: true }).fill('#dddddd')
  await waitTemplateColor(other, '#dddddd')
  await expect(page.locator('.studio-save-status')).toHaveText('Conflict — saving paused')
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#eeeeee')
  await page.getByRole('button', { name: 'Load saved version', exact: true }).click()
  await page.getByRole('button', { name: 'Keep local edits', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Load saved version', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Load saved version', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Load saved version', exact: true }).click()
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#dddddd')
  await expect(page.getByRole('button', { name: 'Undo design change' })).toBeDisabled()
})

test('Studio cold-cache installation supports offline creation and first customized PDF export', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await createTemplate(page, 'editorial', 'Offline template')
  await page.getByRole('button', { name: 'Use for invoice', exact: true }).click()
  const invoice = await fillInvoice(page)
  await page.reload()
  await expect(page.getByLabel('Client name (required)', { exact: true })).toHaveValue('Confidential client')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await download).path())!))
  expect(pdf.getTitle()).toBe(`Invoice ${invoice.invoiceNumber}`)
  expect((await records<InvoiceDraft>(page, 'invoices'))[0]!.schemaVersion).toBe(2)
})

test('Studio preview coalesces rapid edits, ignores name/save metadata and profiles 200-item content', async ({ page }) => {
  test.setTimeout(120000)
  await createTemplate(page, 'editorial')
  await page.getByRole('combobox', { name: 'Sample length', exact: true }).selectOption('200')
  await expect(page.locator('.studio-preview-status')).not.toHaveText('Updating preview…')
  const stack = page.locator('.studio-paper-stack'), before = Number(await stack.getAttribute('data-resolve-count'))
  const start = Date.now()
  for (const value of ['#eeeeee', '#dddddd', '#cccccc', '#bbbbbb']) await page.getByLabel('Paper color', { exact: true }).fill(value)
  const inputMilliseconds = Date.now() - start
  await expect(stack).toHaveAttribute('data-resolve-count', String(before + 1))
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.getByLabel('Template name', { exact: true }).fill('Renamed without rendering')
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.waitForTimeout(700)
  await expect(stack).toHaveAttribute('data-resolve-count', String(before + 1))
  await writeFile('artifacts/milestone-3c/studio-performance.json', JSON.stringify({ inputMilliseconds, resolveMilliseconds: Number(await stack.getAttribute('data-resolve-ms')), pages: await page.locator('.studio-paper').count(), note: 'Observed Chromium timings; preview count proves coalescing and no name/save-only reflow.' }, null, 2))
})

test('responsive Studio, library, dialogs and focus remain reachable at target widths and emulated 200% zoom', async ({ page }) => {
  test.setTimeout(180000)
  await createTemplate(page)
  const address = page.url()
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(address)
    await page.getByRole('button',{name:'Properties',exact:true}).click()
    await expect(page.getByLabel('Paper color', { exact: true })).toBeVisible()
    await expect(page.locator('.studio-preview-status')).not.toHaveText('Updating preview…')
    await page.evaluate(async () => { await document.fonts.load('12px "Forma Studio Invoice"'); await document.fonts.ready })
    await page.evaluate(async () => { scrollTo(0, 0); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    await screenshot(page, `artifacts/milestone-3c/studio-design-${width}-zoom${zoom}.png`)
    const switcher = page.getByRole('group', { name: 'Studio view' })
    if (await switcher.isVisible()) await switcher.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.locator('.studio-paper svg')).toBeVisible()
    await page.evaluate(async () => { await document.fonts.load('12px "Forma Studio Invoice"'); await document.fonts.ready })
    await screenshot(page, `artifacts/milestone-3c/studio-preview-${width}-zoom${zoom}.png`)
    if(await page.locator('.template-studio').getAttribute('data-view')==='preview')await switcher.getByRole('button',{name:'Design',exact:true}).click()
    const panels=page.getByRole('navigation',{name:'Design panels'})
    if(await panels.isVisible()){await panels.getByRole('button',{name:'Design',exact:true}).click();await page.getByRole('button',{name:'Expand panel',exact:true}).click()}
    await page.getByRole('button', { name: 'Save as template', exact: true }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toHaveAccessibleName('Save as template')
    for (let index = 0; index < 4; index++) { await page.keyboard.press('Tab'); expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true) }
    await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('button', { name: 'Save as template', exact: true })).toBeFocused()
    await page.goto('/app/templates')
    await expect(page.getByRole('heading', { name: 'Templates', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    await screenshot(page, `artifacts/milestone-3c/library-${width}-zoom${zoom}.png`)
  }
})

test('long real invoices coalesce content edits and export through the committed v2 snapshot', async ({ page }) => {
  test.setTimeout(120000)
  await createTemplate(page, 'editorial')
  await page.getByRole('button', { name: 'Use for invoice', exact: true }).click()
  const invoice = await fillInvoice(page)
  await page.evaluate(invoice => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result, transaction = db.transaction('invoices', 'readwrite')
      transaction.objectStore('invoices').put({ ...invoice, items: Array.from({ length: 200 }, (_, index) => ({ ...invoice.items[0], id: crypto.randomUUID(), description: `Service ${index + 1}: measured content and detailed invoice work.` })) })
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  }), invoice)
  // Install virtual time only in a fresh document, before application timers.
  // Replaying clock history across the earlier route/reload setup is unnecessary.
  const address=page.url()
  await page.goto('about:blank')
  await page.clock.install()
  await page.goto(address)
  await page.clock.resume()
  await expect(page.getByLabel('Description 200', { exact: false })).toHaveValue('Service 200: measured content and detailed invoice work.')
  // Hydration uses native IndexedDB; advance application timers explicitly once
  // the document is hydrated instead of relying on automatic clock progression.
  await page.clock.pauseAt(new Date(Date.now() + 1000))
  await page.clock.runFor(500)
  const stack = page.locator('.invoice-paper-stack')
  await expect(stack).toBeVisible()
  // The regression tests a burst inside the 300ms debounce window, not driver
  // wall time spent scrolling/filling a 200-row form on a busy host.
  await page.getByLabel('Notes', { exact: true }).scrollIntoViewIfNeeded()
  const before = Number(await stack.getAttribute('data-resolve-count')), started = Date.now()
  for (const ending of ['A', 'B', 'C']) await page.getByLabel('Notes', { exact: true }).fill(`${'Long customer-facing instructions with readable pagination. '.repeat(70)}${ending}`)
  const inputMilliseconds = Date.now() - started
  await expect(stack).toHaveAttribute('data-resolve-count', String(before))
  await page.clock.runFor(299)
  await expect(stack).toHaveAttribute('data-resolve-count', String(before))
  await page.clock.runFor(1)
  await expect(stack).toHaveAttribute('data-resolve-count', String(before + 1))
  await page.clock.runFor(500)
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.clock.runFor(700)
  await expect(stack).toHaveAttribute('data-resolve-count', String(before + 1))
  const pages = await page.locator('.invoice-paper').count()
  expect(pages).toBeGreaterThan(2)
  await page.clock.resume()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await download).path())!))
  expect(pdf.getPageCount()).toBe(pages)
  await writeFile('artifacts/milestone-3c/invoice-performance.json', JSON.stringify({ inputMilliseconds, resolveMilliseconds: Number(await stack.getAttribute('data-resolve-ms')), pages, items: 200, notesCharacters: (await records<InvoiceDraft>(page, 'invoices'))[0]!.notes.length, note: 'Observed Chromium timings, with three inputs inside a controlled 300ms deadline and save acknowledgement causing no extra resolution. Real-time input benchmarks are separate.' }, null, 2))
})

test('template recovery restores through history and a corrupt record opens only as an independent recovery copy', async ({ page }) => {
  const source = await createTemplate(page)
  await page.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await waitTemplateColor(page, '#eeeeee')
  await page.getByRole('button', { name: 'Previous committed design', exact: true }).click()
  await page.getByRole('button', { name: 'Keep current design', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Previous committed design', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Previous committed design', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore previous design', exact: true }).click()
  await waitTemplateColor(page, '#ffffff')
  await page.getByRole('button', { name: 'Undo design change' }).click()
  await waitTemplateColor(page, '#eeeeee')
  await page.evaluate(id => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onsuccess = () => {
      const db = open.result, transaction = db.transaction('templates', 'readwrite')
      transaction.objectStore('templates').put({ id, malformed: 'Preserve these original bytes' })
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
    open.onerror = () => reject(open.error)
  }), source.id)
  await page.reload()
  await page.getByRole('button', { name: 'Open recovery as a copy' }).click()
  await expect(page.getByLabel('Template name', { exact: true })).toHaveValue('Recovered template')
  await expect(page).not.toHaveURL(new RegExp(source.id))
  expect(await records(page, 'templates')).toContainEqual({ id: source.id, malformed: 'Preserve these original bytes' })
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#ffffff')
})

test('template library surfaces unavailable storage and stale application without silently creating an invoice', async ({ page, context }) => {
  const unavailable = await context.newPage()
  await unavailable.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true }))
  await unavailable.goto('/app/templates')
  await expect(unavailable.getByRole('alert')).toContainText('No records were removed or replaced.')
  await expect(unavailable.getByRole('button', { name: 'Try loading again' })).toBeVisible()
  await unavailable.close()
  const source = await createTemplate(page)
  await page.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await waitTemplateColor(page, '#eeeeee')
  await page.goto(`/app/invoices/new?template=${source.id}&revision=${source.revision}`)
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('changed')
  expect(await records(page, 'invoices')).toHaveLength(0)
})

test('invoice template replacement is one undoable command and dialogs restore keyboard focus', async ({ page }) => {
  await page.goto('/app/invoices/new'); const invoice = await fillInvoice(page)
  await designView(page)
  await page.getByRole('combobox', { name: 'Starting design', exact: true }).selectOption('starter:blank')
  const apply = page.getByRole('button', { name: 'Apply design', exact: true })
  await apply.click()
  await page.getByRole('button', { name: 'Keep current design', exact: true }).click()
  await expect(apply).toBeFocused()
  await apply.click()
  await page.getByRole('button', { name: 'Apply to this invoice', exact: true }).click()
  await expect(apply).toBeFocused()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const blank = (await records<InvoiceDraft>(page, 'invoices'))[0]!
  expect(blank.design).toMatchObject({ schemaVersion: 2, sections: [] })
  expect(blank.items).toEqual(invoice.items)
  await page.getByRole('button', { name: 'Undo design change' }).click()
  await expect(page.getByRole('button', { name: 'Invoice identity', exact: true })).toBeVisible()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const restored = (await records<InvoiceDraft>(page, 'invoices'))[0]!
  expect(restored.design).toMatchObject({ schemaVersion: 2, layoutPreset: 'forma-classic-v1' })
  expect(restored.items).toEqual(invoice.items)
  const save = page.getByRole('button', { name: 'Save as template', exact: true })
  await save.click(); await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(save).toBeFocused()
})

test('invoice Design remains reachable across responsive widths and competing tabs preserve local designs', async ({ page, context }) => {
  test.setTimeout(120000)
  await page.goto('/app/invoices/new'); await fillInvoice(page); await designView(page)
  await page.getByLabel('Paper color', { exact: true }).fill('#fffcee')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const address = page.url()
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    const panels=page.getByRole('navigation',{name:'Design panels'})
    if(await panels.isVisible()){const properties=panels.getByRole('button',{name:'Properties',exact:true});if(await properties.getAttribute('aria-pressed')!=='true')await properties.click()}
    await expect(page.getByLabel('Paper color', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    await screenshot(page, `artifacts/milestone-3c/invoice-design-${width}-zoom${zoom}.png`)
    if(await panels.isVisible())await panels.getByRole('button',{name:'Design',exact:true}).click()
    if(await panels.isVisible())await page.getByRole('button',{name:'Expand panel',exact:true}).click()
    const save = page.getByRole('button', { name: 'Save as template', exact: true })
    await save.click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toHaveAccessibleName('Save as template')
    for (let index = 0; index < 3; index++) { await page.keyboard.press('Tab'); expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true) }
    await page.keyboard.press('Escape')
    await expect(save).toBeFocused()
    if(await page.getByRole('button',{name:'Close Design settings',exact:true}).isVisible())await page.getByRole('button',{name:'Close Design settings',exact:true}).click()
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const other = await context.newPage()
  await other.goto(address); await designView(other)
  await other.getByLabel('Paper color', { exact: true }).fill('#eeeeee')
  await expect(other.locator('.invoice-save-status')).toHaveText('Saved locally')
  await expect(page.locator('.invoice-save-status')).toHaveText('Conflict — saving paused')
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#fffcee')
  await page.getByRole('button', { name: 'Load saved version', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Load saved version', exact: true }).click()
  await expect(page.getByLabel('Paper color', { exact: true })).toHaveValue('#eeeeee')
  await expect(page.getByRole('button', { name: 'Undo design change' })).toBeDisabled()
})
