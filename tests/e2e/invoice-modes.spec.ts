import { expect, test } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'

test('invoice modes are distinct, inspect without reflow, and export aligned selectable totals', async ({ page }) => {
  test.setTimeout(120000)
  await mkdir('artifacts/milestone-3c-correction', { recursive: true })
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await page.getByLabel('Seller name').fill('North Studio')
  await page.getByLabel('Client name').fill('Willow Publishing')
  await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByRole('button', { name: 'Add line item' }).click()
  await page.getByLabel('Description 1').fill('Editorial design')
  await page.getByLabel('Unit price 1').fill('1234.56')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await expect(page.locator('.invoice-paper svg')).toHaveCount(1)
  const switcher = page.getByRole('group', { name: 'Editor view' })
  const resolveCount = await page.locator('.invoice-paper-stack').getAttribute('data-resolve-count')
  for (const width of [390, 768, 1024, 1440]) for (const zoom of [1, 2]) {
    await page.setViewportSize({ width: Math.floor(width / zoom), height: Math.floor(900 / zoom) })
    for (const mode of ['Content', 'Design', 'Preview']) {
      await switcher.getByRole('button', { name: mode, exact: true }).click()
      await expect(page.locator('.invoice-paper svg')).toBeVisible()
      if (mode === 'Content') { await expect(page.getByRole('form', { name: 'Invoice content' })).toBeVisible(); await expect(page.getByRole('region', { name: 'Design properties' })).toBeHidden() }
      if (mode === 'Design') { await expect(page.getByRole('form', { name: 'Invoice content' })).toBeHidden(); await expect(page.getByRole('complementary', { name: 'Sections and elements' })).toBeVisible(); await expect(page.getByRole('region', { name: 'Design properties' })).toBeVisible() }
      if (mode === 'Preview') {
        await expect(page.getByRole('heading', { name: 'Document preview', exact: true })).toBeVisible()
        await expect(page.getByRole('form', { name: 'Invoice content' })).toBeHidden()
        await expect(page.getByRole('region', { name: 'Design properties' })).toBeHidden()
        await expect(page.getByRole('button', { name: 'Apply design', exact: true })).toBeHidden()
        await page.getByLabel('Preview size').selectOption('page')
        const pageFit = await page.locator('.invoice-paper-stack').evaluate(stack => ({ available: stack.clientHeight, paper: stack.querySelector('svg')!.getBoundingClientRect().height }))
        expect(pageFit.paper).toBeLessThanOrEqual(pageFit.available + 1)
        await page.getByLabel('Preview size').selectOption('double')
        await page.getByRole('region', { name: 'Invoice pages' }).focus(); await page.keyboard.press('ArrowRight')
        await expect.poll(() => page.getByRole('region', { name: 'Invoice pages' }).evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
        await page.getByLabel('Preview size').selectOption('fit')
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
      await expect(page.locator('.invoice-paper-stack')).toHaveAttribute('data-resolve-count', resolveCount!)
      if (zoom === 1 && [390, 1440].includes(width)) {
        if (mode === 'Preview') await page.getByLabel('Preview size').selectOption('page')
        await page.evaluate(async () => { scrollTo(0, 0); await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
        await page.screenshot({ path: `artifacts/milestone-3c-correction/mode-${mode.toLowerCase()}-${width}.png`, fullPage: true })
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const starter of ['forma-classic', 'editorial']) {
    if (starter === 'editorial') {
      await switcher.getByRole('button', { name: 'Design', exact: true }).click()
      await page.getByRole('combobox', { name: 'Starting design', exact: true }).selectOption('starter:editorial')
      await page.getByRole('button', { name: 'Apply design', exact: true }).click()
      await page.getByRole('button', { name: 'Apply to this invoice', exact: true }).click()
      await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
    }
    await switcher.getByRole('button', { name: 'Preview', exact: true }).click()
    await page.getByLabel('Preview size').selectOption('page')
    await expect(page.locator('.invoice-preview-note')).not.toHaveText('Updating preview…')
    await page.evaluate(async () => { await document.fonts.load('12px "Forma Invoice Preview"'); await document.fonts.ready })
    const totals = await page.locator('.invoice-paper svg text').evaluateAll(elements => elements.filter(element => element.textContent === 'TOTAL DUE · USD' || (element.textContent === '$1234.56' && Number(element.getAttribute('font-size')) > 4)).map(element => ({ text: element.textContent, right: element.getBoundingClientRect().right })))
    expect(totals).toHaveLength(2)
    // Fitted SVG glyph bounds are browser-quantized; require agreement within
    // one CSS pixel. Unit/PDF checks assert exact resolved advance coordinates.
    expect(Math.abs(totals[0]!.right - totals[1]!.right)).toBeLessThan(1)
    await page.locator('.invoice-paper svg').screenshot({ path: `artifacts/milestone-3c-correction/totals-${starter}-preview.png` })
    const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
    const bytes = new Uint8Array(await readFile((await (await download).path())!))
    await writeFile(`artifacts/milestone-3c-correction/totals-${starter}.pdf`, bytes)
    const task = getDocument({ data: bytes, useSystemFonts: false })
    try {
      const pdf = await task.promise, pdfPage = await pdf.getPage(1), content = await pdfPage.getTextContent()
      const label = content.items.find(item => 'str' in item && item.str === 'TOTAL DUE · USD'), amount = content.items.filter(item => 'str' in item && item.str === '$1234.56').at(-1)
      if (!label || !('str' in label) || !amount || !('str' in amount)) throw new Error('Missing selectable totals text.')
      expect(label.transform[4] + label.width).toBeCloseTo(amount.transform[4] + amount.width, 4)
      const viewport = pdfPage.getViewport({ scale: 4 / 3 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      await pdfPage.render({ canvas, canvasContext: canvas.getContext('2d'), viewport } as unknown as Parameters<typeof pdfPage.render>[0]).promise
      await writeFile(`artifacts/milestone-3c-correction/totals-${starter}-pdf.png`, canvas.toBuffer('image/png'))
    } finally { await task.destroy() }
  }
})
