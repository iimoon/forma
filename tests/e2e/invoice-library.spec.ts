import { expect, test } from '@playwright/test'
import { realDraft } from '../fixtures/real-invoices'
test('invoice library searches older records and pages results across more than 1000 invoices', async ({ page }) => {
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const records = Array.from({ length: 1005 }, (_, index) => ({ ...realDraft(), id: crypto.randomUUID(), invoiceNumber: `LIB-${String(index).padStart(4, '0')}`,
    invoiceNumberKey: `LIB-${String(index).padStart(4, '0')}`, client: { name: index === 0 ? 'Oldest Client' : 'Searchable Client', address: '', email: '' } }))
  await page.evaluate(records => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('forma-invoices')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('invoices', 'readwrite'), table = tx.objectStore('invoices')
      for (const record of records) table.add(record)
      tx.oncomplete = () => { db.close(); resolve() }; tx.onabort = () => { db.close(); reject(tx.error) }
    }
  }), records)
  await page.goto('/app/invoices')
  await expect(page.getByText('1006 invoices', { exact: true })).toBeVisible()
  await expect(page.locator('.invoice-library-records > li')).toHaveCount(20)
  await page.getByRole('button', { name: 'Next page', exact: true }).click()
  await expect(page.getByText('Page 2 of 51', { exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search invoices' }).fill('oldest')
  await expect(page.locator('.invoice-library-records > li')).toHaveCount(1)
  await expect(page.getByRole('link', { name: /^LIB-0000 Draft/ })).toBeVisible()
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('issued')
  await expect(page.getByText('No invoices match these filters.')).toBeVisible()
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('all')
  await expect(page.getByRole('navigation', { name: 'Invoice pages' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Actions for LIB-0000', exact: true }).click()
  await page.getByRole('button', { name: 'Duplicate LIB-0000', exact: true }).click()
  await expect(page.getByLabel('Client name (required)', { exact: true })).toHaveValue('Oldest Client')
})
