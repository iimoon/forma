import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { expect, test, type Page } from '@playwright/test'
import { starterDesign } from '../../src/domain/template/snapshots'
import type { Invtheme } from '../../src/domain/template/interchange'

const canvas = createCanvas(16, 8)
const context = canvas.getContext('2d')
context.fillStyle = '#25367d'
context.fillRect(0, 0, 16, 8)
const image = canvas.toBuffer('image/png')
const id = createHash('sha256').update(image).digest('hex')

function fixture(): Invtheme {
  const design = starterDesign('editorial', 'portable-design')
  design.resources = [{ id, name: 'Private mark', purpose: 'signature', mime: 'image/png', width: 16, height: 8 }]
  design.decorations.push({ id: 'private-mark', name: 'Private mark', kind: 'image', resourceId: id, fit: 'contain',
    anchor: { kind: 'page', scope: 'first', referenceBox: 'page' }, xMm: 168, yMm: 4,
    width: { mode: 'fixed', mm: 16 }, height: { mode: 'fixed', mm: 8 }, visible: true, locked: false, layer: 'background', zIndex: 0 })
  return { format: 'forma.invtheme', version: 1, name: 'Portfolio', design, assets: [{ id, base64: image.toString('base64') }] }
}

async function choose(page: Page, value: unknown) {
  await page.getByRole('button', { name: 'Import template', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByLabel('Template file').setInputFiles({ name: 'portfolio.invtheme', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })
  return dialog
}

test('portable imagery imports offline in a fresh profile and signatures require exact-payload consent', async ({ page, context }) => {
  await page.goto('/app/templates')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await context.setOffline(true)
  await page.reload()
  const dialog = await choose(page, fixture())
  await expect(dialog.getByText('Private mark · visual signature')).toBeVisible()
  await dialog.getByRole('button', { name: 'Import as new template' }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await expect(page.locator('.studio-paper svg image')).toHaveCount(1)
  await page.getByRole('button', { name: 'Export template', exact: true }).click()
  const signature = dialog.getByLabel('Include visual signature Private mark')
  await expect(signature).not.toBeChecked()
  await dialog.getByRole('button', { name: 'Review file' }).click()
  await expect(dialog.getByText('Private mark · visual signature')).toHaveCount(0)
  const approve = dialog.getByLabel('I approve sharing these exact contents')
  await approve.check()
  await dialog.getByRole('button', { name: 'Change contents' }).click()
  await signature.check()
  await dialog.getByRole('button', { name: 'Review file' }).click()
  await expect(dialog.getByText('Private mark · visual signature')).toBeVisible()
  await expect(approve).not.toBeChecked()
  const download = dialog.getByRole('button', { name: 'Download .invtheme' })
  await expect(download).toBeDisabled()
  await approve.check()
  const event = page.waitForEvent('download')
  await download.click()
  const file = await event
  const path = await file.path()
  if (!path) throw new Error('Missing local download path')
  const exported = JSON.parse(await readFile(path, 'utf8')) as Invtheme
  expect(exported.design.resources?.[0]?.purpose).toBe('signature')
  expect(exported.design.decorations.find(item => item.kind === 'image')?.resourceId).toBe(exported.assets[0]?.id)
  expect(exported.assets).toHaveLength(1)
  expect(exported).not.toHaveProperty('revision')
  const studio = page.url()
  await page.goto('/app/templates')
  const reimport = await choose(page, exported)
  await reimport.getByRole('button', { name: 'Import as new template' }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  expect(page.url()).not.toBe(studio)
})

test('tampered or cancelled imports leave the library empty', async ({ page }) => {
  await page.goto('/app/templates')
  const value = fixture()
  const tampered = 'a'.repeat(64)
  value.assets[0]!.id = tampered
  value.design.resources![0]!.id = tampered
  const decoration = value.design.decorations.find(item => item.kind === 'image')
  if (decoration) decoration.resourceId = tampered
  const dialog = await choose(page, value)
  await expect(dialog.getByRole('alert')).toContainText('damaged')
  await expect(dialog.getByRole('button', { name: 'Import as new template' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Import template', exact: true })).toBeFocused()
  await expect(page.getByText('Make your first reusable design.')).toBeVisible()
  await choose(page, fixture())
  await expect(dialog.getByText('Private mark · visual signature')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Make your first reusable design.')).toBeVisible()
  expect(await page.evaluate(async () => (await indexedDB.databases()).some(database => database.name === 'forma-assets'))).toBe(false)
})

test('template quota failure preserves verified bytes and retries the same import', async ({ page }) => {
  await page.goto('/app/templates')
  const dialog = await choose(page, fixture())
  await expect(dialog.getByText('Private mark · visual signature')).toBeVisible()
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add
    let failOnce = true
    IDBObjectStore.prototype.add = function (value, key) {
      if (failOnce && this.name === 'templates') {
        failOnce = false
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return original.call(this, value, key)
    }
  })
  await dialog.getByRole('button', { name: 'Import as new template' }).click()
  await expect(dialog.getByRole('alert')).toContainText('storage is full')
  await expect(page.getByText('Make your first reusable design.')).toBeAttached()
  const counts = () => page.evaluate(async () => {
    function count(dbName: string, store: string) {
      return new Promise<number>((resolve, reject) => {
        const open = indexedDB.open(dbName)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result, transaction = db.transaction(store), request = transaction.objectStore(store).count()
          transaction.oncomplete = () => { db.close(); resolve(request.result) }
          transaction.onabort = () => { db.close(); reject(transaction.error) }
        }
      })
    }
    return Promise.all([count('forma-assets', 'bytes'), count('forma-assets', 'library'), count('forma-invoices', 'templates')])
  })
  expect(await counts()).toEqual([1, 0, 0])
  await dialog.getByRole('button', { name: 'Import as new template' }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  expect(await counts()).toEqual([1, 0, 1])
})
