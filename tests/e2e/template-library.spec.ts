import { expect, test } from '@playwright/test'
import { STARTER_TEMPLATES } from '../../src/domain/template/starter-catalog'
import { starterDesign } from '../../src/domain/template/snapshots'

test('the approved starter previews paint real sample pages, and Blank is separate', async ({ page }, testInfo) => {
  await page.goto('/app/templates')
  const gallery = page.locator('.template-gallery')
  await expect(gallery.locator('article')).toHaveCount(STARTER_TEMPLATES.length)
  await expect(page.getByRole('link', { name: 'Start from Blank', exact: true })).toBeVisible()
  for (const starter of STARTER_TEMPLATES) {
    const card = gallery.locator('article').filter({ has: page.getByRole('heading', { name: starter.name, exact: true }) })
    await card.scrollIntoViewIfNeeded()
    await expect(card.locator('svg[role="img"]')).toContainText('NL-2026-024')
    await expect(card.locator('.template-preview-message')).toHaveCount(0)
    await card.screenshot({ path: testInfo.outputPath(`${starter.id}.png`), animations: 'disabled' })
  }
  await page.getByRole('combobox', { name: 'Layout', exact: true }).selectOption('freeform')
  await expect(gallery.locator('article')).toHaveCount(STARTER_TEMPLATES.length)
  await page.getByRole('link', { name: 'Customize Folio' }).click()
  await expect(page.getByLabel('Starting design')).toHaveValue('folio')
  await page.getByRole('button', { name: 'Create local template' }).click()
  await expect(page.locator('.studio-paper svg').first()).toContainText('SAMPLE-001')
})

test('library finds older templates, bounds rows and duplicates an independent record', async ({ page }) => {
  await page.goto('/app/templates')
  await expect(page.getByText('Make your first reusable design.')).toBeVisible()
  const records = Array.from({ length: 121 }, (_, index) => {
    const time = new Date(Date.UTC(2026, 0, index + 1)).toISOString()
    return { schemaVersion: 1, id: crypto.randomUUID(), revision: 1, createdAt: time, updatedAt: time,
      name: index ? `Saved ${index}` : 'Oldest atelier', design: starterDesign(index ? 'forma-classic' : 'atelier', `design-${index}`) }
  })
  await page.evaluate(records => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result, transaction = db.transaction('templates', 'readwrite'), store = transaction.objectStore('templates')
      for (const record of records) store.add(record)
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  }), records)
  await page.reload()
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('saved')
  const rows = page.locator('.template-records > li')
  await expect(rows).toHaveCount(12)
  await expect(page.getByText('Page 1 of 11')).toBeVisible()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Page 2 of 11')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your templates' })).toBeFocused()
  await page.getByRole('combobox', { name: 'Sort by', exact: true }).selectOption('name')
  await expect(rows.first().getByRole('heading')).toHaveText('Oldest atelier')
  await page.getByRole('searchbox', { name: 'Search templates' }).fill('OLDEST')
  await expect(rows).toHaveCount(1)
  await expect(rows.locator('svg[role="img"]')).toContainText('SAMPLE-001')
  await page.getByRole('button', { name: 'Duplicate Oldest atelier' }).click()
  await expect(page.getByLabel('Template name')).toHaveValue('Oldest atelier copy')
  await expect(page).not.toHaveURL(new RegExp(records[0]!.id))
  await page.getByLabel('Template name').fill('Changed copy')
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.goto(`/app/templates/${records[0]!.id}/edit`)
  await expect(page.getByLabel('Template name')).toHaveValue('Oldest atelier')
})
