import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { Worker } from 'node:worker_threads'

// Synthetic, bounded host contention for the M7 WebKit investigation; never app code.
const loadWorkers: Worker[] = []
test.beforeAll(() => {
  if (process.env.FORMA_OFFLINE_LOAD === '1') for (let i = 0; i < 2; i++) loadWorkers.push(new Worker(
    'const {performance}=require("node:perf_hooks"); const wait=new Int32Array(new SharedArrayBuffer(4)); for(;;){const end=performance.now()+4;while(performance.now()<end){} Atomics.wait(wait,0,0,12)}', { eval: true }))
})
test.afterAll(async () => { await Promise.all(loadWorkers.map(worker => worker.terminate())) })
const diagnostics = new WeakMap<Page, { event: string; at: number; detail: string }[]>()
test.beforeEach(({ page }) => {
  const events: { event: string; at: number; detail: string }[] = []
  diagnostics.set(page, events)
  const record = (event: string, detail: string) => { if (events.length < 200) events.push({ event, at: Date.now(), detail }) }
  page.on('domcontentloaded', () => record('domcontentloaded', new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/g, ':id')))
  page.on('pageerror', error => record('pageerror', error.message))
  page.on('requestfailed', request => record('requestfailed', `${new URL(request.url()).pathname}: ${request.failure()?.errorText}`))
})
test.afterEach(async ({ page }, info) => {
  await info.attach('offline-navigation-events', { body: JSON.stringify({ load: process.env.FORMA_OFFLINE_LOAD === '1', events: diagnostics.get(page) }), contentType: 'application/json' })
})

async function createDraft(page: Page, seller: string) {
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
  await page.getByRole('textbox', { name: 'Seller name (required)', exact: true }).fill(seller)
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  return page.url()
}

test('offline backup and full replacement keep the former workspace until confirmed cleanup', async ({ page, context }, testInfo) => {
  await context.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }))
  const first = await createDraft(page, 'Saved to the backup')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.goto('/app/backup')
  await expect(page.getByRole('heading', { name: 'Backup & storage' })).toBeVisible()
  await expect(page.getByText(/unencrypted file/)).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save workspace backup' }).click()
  const original = await downloaded
  const path = testInfo.outputPath('original.formabackup')
  await original.saveAs(path)
  await expect(page.getByText(/Backup sent to Downloads/)).toBeVisible()
  const second = await createDraft(page, 'Created after backup')
  const otherTab = await context.newPage()
  await otherTab.goto(second)
  await expect(otherTab.getByRole('textbox', { name: 'Seller name (required)', exact: true })).toHaveValue('Created after backup')

  await page.goto('/app/backup')
  const file = page.getByLabel('Workspace backup file')
  const tampered = Buffer.from(await readFile(path))
  const last = tampered.length - 1
  tampered[last] = tampered[last]! ^ 1
  const corruptPath = testInfo.outputPath('damaged.formabackup')
  await writeFile(corruptPath, tampered)
  await file.setInputFiles(corruptPath)
  await expect(page.getByRole('alert')).toBeVisible()
  await file.setInputFiles(path)
  const review = page.getByRole('alertdialog')
  await expect(review.getByRole('heading', { name: 'Replace this workspace?' })).toBeVisible()
  await expect(review.getByText('1 incoming, 2 local')).toBeVisible()
  await expect(review.getByText(/roll back invoice history and number reservations/)).toBeVisible()
  if (testInfo.project.use.browserName === 'chromium' || testInfo.project.name === '') {
    const scan = await new AxeBuilder({ page }).include('[role=alertdialog]').withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(scan.violations).toEqual([])
    await page.screenshot({ path: testInfo.outputPath('restore-review-desktop.png') })
  }
  await review.getByRole('button', { name: 'Replace workspace' }).click()
  await expect(page.getByRole('button', { name: 'Open restored workspace' })).toBeVisible()
  await expect(otherTab.getByText(/workspace was restored in another tab/)).toBeVisible()
  await otherTab.getByRole('textbox', { name: 'Seller name (required)', exact: true }).fill('Stale change')
  await expect(otherTab.locator('.invoice-save-status')).not.toHaveText('Saved locally')
  await page.getByRole('button', { name: 'Open restored workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Retained recovery workspace' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose backup file' })).toBeDisabled()

  await page.goto(first)
  await expect(page.getByRole('textbox', { name: 'Seller name (required)', exact: true })).toHaveValue('Saved to the backup')
  await page.goto('/app/backup')
  await page.getByRole('button', { name: 'Remove recovery workspace' }).click()
  await page.getByRole('button', { name: 'Keep recovery workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Retained recovery workspace' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove recovery workspace' }).click()
  await page.getByRole('button', { name: 'Remove permanently' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Recovery workspace removed.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose backup file' })).toBeEnabled()
  if (testInfo.project.name === '') {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const chooser = page.getByRole('button', { name: 'Choose backup file' })
    await chooser.focus()
    const event = page.waitForEvent('filechooser')
    await chooser.press('Enter')
    await event
    await page.screenshot({ path: testInfo.outputPath('backup-mobile-dark.png'), fullPage: true })
  }
})
