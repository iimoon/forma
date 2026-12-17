import { expect, test } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { STARTER_TEMPLATES } from '../../src/domain/template/starter-catalog'

for (const starter of STARTER_TEMPLATES) test(`${starter.name}: customize, save, reuse and first PDF export offline`, async ({ page, context }) => {
  await page.goto(`/app/templates/new?starter=${starter.id}`)
  await expect(page.getByLabel('Starting design')).toHaveValue(starter.id)
  await page.getByLabel('Template name', { exact: true }).fill(`Local ${starter.name}`)
  await page.getByRole('button', { name: 'Create local template', exact: true }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  const chooseField = async () => {
    if (starter.id === 'mono') {
      await page.getByRole('button', { name: 'Table style', exact: true }).click()
      await page.getByText('Row spacing', { exact: true }).click()
    } else {
      await page.getByRole('group', { name: 'Element selection', exact: true }).getByRole('button', { name: /^invoice/i }).click()
    }
  }
  await chooseField()
  const field = starter.id === 'mono' ? page.getByLabel('Cell padding (mm)', { exact: true }) : page.getByLabel('Printed text', { exact: true })
  const original = await field.inputValue()
  const changed = starter.id === 'mono' ? String(Number(original) + .2) : `${original}.`
  await field.fill(changed)
  await field.press('Tab')
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.reload()
  await chooseField()
  await expect(field).toHaveValue(changed)
  await page.goto('/app/templates')
  await page.getByRole('link', { name: `Use Local ${starter.name}`, exact: true }).click()
  await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
  await page.getByLabel('Seller name', { exact: false }).fill('Synthetic Catalog Studio')
  await page.getByLabel('Client name', { exact: false }).fill('Synthetic Catalog Client')
  await page.getByLabel('Due date', { exact: false }).fill('2026-12-30')
  await page.getByRole('button', { name: 'Add line item', exact: true }).click()
  await page.getByLabel('Description 1', { exact: false }).fill('Catalog integration work')
  await page.getByLabel('Unit price 1', { exact: false }).fill('100.05')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByLabel('Client name', { exact: false })).toHaveValue('Synthetic Catalog Client')
  const pendingDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const path = await (await pendingDownload).path()
  if (!path) throw new Error('Missing offline PDF download')
  const task = getDocument({ data: new Uint8Array(await readFile(path)), useSystemFonts: false })
  try {
    const pdf = await task.promise
    expect(pdf.numPages).toBe(1)
    const content = await (await pdf.getPage(1)).getTextContent()
    const text = content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ')
    if (starter.id !== 'mono') expect(text).toContain(changed)
    expect(text).toContain('Synthetic Catalog Studio')
    expect(text).toContain('Synthetic Catalog Client')
    expect(text).toContain('100.05')
  } finally { await task.destroy() }
  await page.goto('/app/templates')
  const card = page.locator('.template-card').filter({ has: page.getByRole('heading', { name: starter.name, exact: true }) })
  await card.scrollIntoViewIfNeeded()
  await expect(card.locator('svg[role="img"]')).toContainText('NL-2026-024')
  await expect(card.locator('.template-preview-message')).toHaveCount(0)
})

for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) test(`catalog artwork ${width}px ${theme}: uncropped A4 and accessible controls`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 1000 })
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
  await page.goto('/app/templates')
  await expect(page.locator('.template-card')).toHaveCount(STARTER_TEMPLATES.length)
  for (const starter of STARTER_TEMPLATES) {
    const card = page.locator('.template-card').filter({ has: page.getByRole('heading', { name: starter.name, exact: true }) })
    await card.scrollIntoViewIfNeeded()
    await expect(card.locator('svg[role="img"]')).toContainText('NL-2026-024')
    await page.evaluate(() => document.fonts.ready)
    const geometry = await card.evaluate(element => {
      const card = element.getBoundingClientRect(), preview = element.querySelector('.template-preview')!.getBoundingClientRect(), paper = element.querySelector('.template-print')!.getBoundingClientRect(), svg = element.querySelector('svg[role="img"]')!.getBoundingClientRect()
      return { cardWidth: card.width, paperWidth: paper.width, ratio: svg.width / svg.height, fits: paper.left >= preview.left && paper.right <= preview.right && paper.top >= preview.top && paper.bottom <= preview.bottom }
    })
    expect(geometry.ratio).toBeCloseTo(210 / 297, 3)
    expect(geometry.paperWidth).toBeGreaterThan(geometry.cardWidth * .8)
    expect(geometry.fits).toBe(true)
    await card.screenshot({ path: testInfo.outputPath(`${starter.id}-${width}-${theme}.png`), animations: 'disabled' })
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
})

test('Blank and historical starter URLs remain usable outside the visible catalog', async ({ page }) => {
  await page.goto('/app/templates/new?starter=atelier')
  await expect(page.getByLabel('Starting design')).toHaveValue('atelier')
  await page.getByRole('button', { name: 'Create local template', exact: true }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.goto('/app/templates/new?starter=blank')
  await expect(page.getByLabel('Starting design')).toHaveValue('blank')
  await page.getByRole('button', { name: 'Create local template', exact: true }).click()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await expect(page.locator('.studio-paper svg')).toHaveCount(1)
})
