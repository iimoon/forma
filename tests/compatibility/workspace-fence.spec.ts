import { test, expect, type Page } from '@playwright/test'
import { createCanvas } from '@napi-rs/canvas'
import { build } from 'vite'
import type * as FenceHarness from './fence-harness'

declare global { interface Window { FormaFence: typeof FenceHarness } }

let fenceScript: string

test.beforeAll(async () => {
  const result = await build({ configFile: false, logLevel: 'silent', build: {
    write: false, lib: { entry: 'tests/compatibility/fence-harness.ts', name: 'FormaFence', formats: ['iife'] },
  } })
  const output = (Array.isArray(result) ? result[0] : result) as { output: { code?: string }[] }
  fenceScript = output.output[0]!.code!
})

async function openImages(page: Page) {
  await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
  await page.getByRole('button', { name: 'Images & signatures', exact: true }).click()
}

async function startInvoice(page: Page) {
  try { await page.goto('/app/invoices/new', { waitUntil: 'domcontentloaded' }) }
  catch (error) {
    if (!(error instanceof Error) || !error.message.includes('interrupted by another navigation')) throw error
    await page.waitForURL('**/app/invoices/new')
  }
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
}

function png(color: string) {
  const canvas = createCanvas(20, 20), drawing = canvas.getContext('2d')
  drawing.fillStyle = color
  drawing.fillRect(0, 0, 20, 20)
  return canvas.toBuffer('image/png')
}

async function attach(page: Page, name: string, color: string) {
  await page.getByLabel('Upload PNG or JPEG', { exact: true }).setInputFiles({ name, mimeType: 'image/png', buffer: png(color) })
}

async function inventory(page: Page, assetStores: [string, string]) {
  return page.evaluate(async ([byteStore, libraryStore]) => {
    function read(name: string, stores: string[]) {
      return new Promise<{ version: number; rows: unknown[][] }>((resolve, reject) => {
        const open = indexedDB.open(name)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction(stores)
          const requests = stores.map(store => tx.objectStore(store).getAll())
          tx.oncomplete = () => { db.close(); resolve({ version: db.version, rows: requests.map(request => request.result) }) }
          tx.onabort = () => { db.close(); reject(tx.error) }
        }
      })
    }
    return { invoices: await read('forma-invoices', ['invoices', 'recovery', 'metadata']),
      assets: await read('forma-assets', [byteStore, libraryStore]) }
  }, assetStores)
}

test('cached v0.4.0-alpha cannot overwrite a fenced invoice or its asset vault', async ({ page, context }) => {
  await startInvoice(page)
  const editor = page.getByRole('textbox', { name: 'Seller name (required)', exact: true })
  await editor.fill('Committed seller')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')

  await openImages(page)
  await attach(page, 'Preserved.png', '#123456')
  await expect(page.getByText('Reusable local assets (1)', { exact: true })).toBeVisible()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByText('Reusable local assets (1)', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove from library', exact: true })).toBeVisible()
  const before = await inventory(page, ['bytes', 'library'])
  expect(before.invoices.version).toBe(40)
  expect(before.assets.version).toBe(10)
  expect(before.assets.rows.map(rows => rows.length)).toEqual([1, 1])
  const staleEditor = await context.newPage()
  await staleEditor.goto(page.url())
  await expect(staleEditor.getByRole('textbox', { name: 'Seller name (required)', exact: true })).toHaveValue('Committed seller')
  await expect(staleEditor.locator('.invoice-save-status')).toHaveText('Saved locally')

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await context.setOffline(true)
  await page.addScriptTag({ content: fenceScript })
  await page.evaluate(() => window.FormaFence.fenceLegacyWorkspace())
  const preserved = await inventory(page, ['vaultBytes', 'vaultLibrary'])
  expect(preserved).toEqual({ invoices: { ...before.invoices, version: 50 }, assets: { ...before.assets, version: 20 } })
  const staged = await page.evaluate(async () => {
    const id = crypto.randomUUID(), names = window.FormaFence.workspaceNames(id)
    await window.FormaFence.updateWorkspaceCatalog(state => ({ ...state, fenced: true, staged: { id, ready: false } }))
    return { id, names, current: (await window.FormaFence.readWorkspaceCatalog()).active }
  })
  expect(staged.current).toBe('legacy')
  await expect(page.evaluate(id => window.FormaFence.activateWorkspace('legacy', id), staged.id)).rejects.toThrow('staged workspace')
  await page.evaluate(async ({ id, names }) => {
    for (const name of Object.values(names)) await new Promise<void>((resolve, reject) => {
      const db = indexedDB.open(name, 1)
      db.onupgradeneeded = () => db.result.createObjectStore('probe').add(name, 'generation')
      db.onerror = () => reject(db.error)
      db.onsuccess = () => { db.result.close(); resolve() }
    })
    await window.FormaFence.updateWorkspaceCatalog(state => ({ ...state, staged: { id, ready: true } }))
    await window.FormaFence.activateWorkspace('legacy', id)
  }, staged)

  await staleEditor.getByRole('textbox', { name: 'Seller name (required)', exact: true }).fill('Stale seller')
  await expect(staleEditor.locator('.invoice-save-status')).not.toHaveText('Saved locally')
  await expect(staleEditor.getByText(/preserve unsaved edits|matching application version|local invoice storage is unavailable/i).first()).toBeVisible()
  await page.getByRole('button', { name: 'Remove from library', exact: true }).click()
  await attach(page, 'Must not persist.png', '#654321')
  await expect(page.getByRole('region', { name: 'Design properties' }).getByRole('alert')).toBeVisible()

  const freshCachedTab = await context.newPage()
  await startInvoice(freshCachedTab)
  await expect(freshCachedTab.getByRole('alert')).toContainText('No invoice was opened')
  await freshCachedTab.addScriptTag({ content: fenceScript })
  const active = await freshCachedTab.evaluate(async () => {
    const state = await window.FormaFence.readWorkspaceCatalog(), names = window.FormaFence.workspaceNames(state.active)
    const probes = await Promise.all(Object.values(names).map(name => new Promise((resolve, reject) => {
      const open = indexedDB.open(name)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const conn = open.result, tx = conn.transaction('probe'), read = tx.objectStore('probe').get('generation')
        tx.oncomplete = () => { conn.close(); resolve(read.result) }
        tx.onabort = () => { conn.close(); reject(tx.error) }
      }
    })))
    return { state, probes }
  })
  expect(active.state).toMatchObject({ active: staged.id, previous: 'legacy', staged: null })
  expect(active.probes).toEqual(Object.values(staged.names))
  expect(await inventory(page, ['vaultBytes', 'vaultLibrary'])).toEqual(preserved)
  expect((await inventory(page, ['bytes', 'library'])).assets).toEqual({ version: 20, rows: [[], []] })
})

test('an uncooperative connection blocks the upgrade without a delayed mutation and permits retry', async ({ page }) => {
  await startInvoice(page)
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('forma-invoices')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => { Object.assign(window, { fenceHolder: request.result }); resolve() }
  }))
  await page.addScriptTag({ content: fenceScript })
  await expect(page.evaluate(() => window.FormaFence.fenceLegacyWorkspace())).rejects.toThrow('Another tab')
  await page.evaluate(() => (window as unknown as { fenceHolder: IDBDatabase }).fenceHolder.close())
  const interrupted = await inventory(page, ['vaultBytes', 'vaultLibrary'])
  expect(interrupted.invoices.version).toBe(40)
  expect(interrupted.assets).toEqual({ version: 20, rows: [[], []] })
  await page.evaluate(() => window.FormaFence.fenceLegacyWorkspace())
  expect(await inventory(page, ['vaultBytes', 'vaultLibrary'])).toEqual({ ...interrupted, invoices: { ...interrupted.invoices, version: 50 } })
})
