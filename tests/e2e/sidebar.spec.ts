import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Workspace navigation' })
async function expectWidth(page: Page, width: number) { await expect.poll(() => sidebar(page).evaluate(element => element.getBoundingClientRect().width)).toBe(width) }
async function capture(page: Page, name: string) {
  await page.mouse.move(600, 20)
  await page.evaluate(async () => { scrollTo(0, 0); await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
  await page.screenshot({ path: `artifacts/milestone-3c-sidebar/${name}.png`, fullPage: true, animations: 'disabled' })
}
test.beforeAll(async () => { await mkdir('artifacts/milestone-3c-sidebar', { recursive: true }) })

test('sidebar preference survives navigation, reloads and tabs; keyboard tooltips and active routes remain accessible', async ({ page, context }) => {
  await page.goto('/app')
  const oldWidth = await page.locator('.shell-body').evaluate(element => element.getBoundingClientRect().width)
  const toggle = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
  await toggle.focus(); await page.keyboard.press('Enter')
  await expectWidth(page, 64)
  const expand = page.getByRole('button', { name: 'Expand sidebar', exact: true })
  await expect(expand).toBeFocused(); await expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect(await page.locator('.shell-body').evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThan(oldWidth)
  const templates = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Templates', exact: true })
  await templates.focus()
  const hint = page.getByRole('tooltip', { name: 'Templates', exact: true })
  await expect(hint).toBeVisible()
  const bounds = await hint.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(64)
  await hint.hover(); await expect(hint).toBeVisible()
  await page.keyboard.press('Escape'); await expect(hint).toBeHidden(); await expect(templates).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/app/templates')
  await expect(templates).toHaveAttribute('aria-current', 'page')
  await expectWidth(page, 64)
  await page.reload(); await expectWidth(page, 64)
  const other = await context.newPage(); await other.goto('/app')
  await expectWidth(other, 64)
  await other.getByRole('button', { name: 'Expand sidebar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Collapse sidebar', exact: true })).toBeVisible()
  await expect.poll(() => sidebar(page).evaluate(element => element.getBoundingClientRect().width)).toBe(208)
  await other.close()
})

test('both states reflow invoice and Studio canvases without resolution or overflow across desktop widths and zoom', async ({ page }) => {
  test.setTimeout(180000)
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await page.getByLabel('Seller name').fill('North Studio')
  await page.getByLabel('Client name').fill('Willow Publishing')
  await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByRole('button', { name: 'Add line item' }).click()
  await page.getByLabel('Description 1').fill('Design work')
  await page.getByLabel('Unit price 1').fill('1234.56')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await expect(page.locator('.invoice-paper-stack')).toBeVisible()
  const invoice = page.url()
  await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
  const before = await page.locator('.invoice-paper-stack').getAttribute('data-resolve-count')
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click(); await expectWidth(page, 64)
  await expect(page.locator('.invoice-paper-stack')).toHaveAttribute('data-resolve-count', before!)
  await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'New invoice', exact: true })).toHaveAttribute('aria-current', 'location')
  await page.goto('/app/templates/new')
  await page.getByRole('button', { name: 'Create local template' }).click()
  await expect(page.locator('.studio-paper svg')).toBeVisible()
  const studio = page.url()
  const modeWidths = new Map<string, number>()
  for (const route of ['/app', '/app/templates', '/app/invoices/new', invoice, studio, '/app/sample-editor']) {
    await page.goto(route)
    await expect(sidebar(page)).toBeVisible()
    if (route === invoice) await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
    if (route === studio) await expect(page.locator('.studio-preview-status')).not.toHaveText('Updating preview…')
    const resolution = route === studio ? page.locator('.studio-paper-stack') : route === invoice ? page.locator('.invoice-paper-stack') : null
    const resolutionCount = resolution ? await resolution.getAttribute('data-resolve-count') : null
    for (const width of [768, 1024, 1440, 1920]) for (const collapsed of [false, true]) {
      await page.setViewportSize({ width, height: 900 })
      const action = page.getByRole('button', { name: collapsed ? 'Collapse sidebar' : 'Expand sidebar', exact: true })
      if (await action.isVisible()) await action.click()
      if (collapsed) await expectWidth(page, 64)
      else await expect.poll(() => sidebar(page).evaluate(element => element.getBoundingClientRect().width)).toBe(width >= 1600 ? 232 : width <= 1100 ? 184 : 208)
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
      const fill = await page.locator('.shell-body').evaluate(element => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, viewport: innerWidth }))
      expect(fill.right).toBeCloseTo(fill.viewport, 0)
      if (collapsed) expect(fill.left).toBe(64)
      if (resolution) await expect(resolution).toHaveAttribute('data-resolve-count', resolutionCount!)
      if (width === 1440 && route === invoice) {
        const count = await page.locator('.invoice-paper-stack').getAttribute('data-resolve-count')
        for (const mode of ['Content', 'Design', 'Preview']) {
          await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: mode, exact: true }).click()
          await expect(page.locator('.invoice-paper-stack')).toHaveAttribute('data-resolve-count', count!)
          const canvasWidth = await page.locator('.invoice-preview-pane').evaluate(element => element.getBoundingClientRect().width)
          if (!collapsed) modeWidths.set(mode, canvasWidth)
          else expect(canvasWidth).toBeGreaterThan(modeWidths.get(mode)!)
          await capture(page, `invoice-${mode.toLowerCase()}-${collapsed ? 'rail' : 'expanded'}`)
        }
        await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
      } else if (width === 1440 && [studio, '/app'].includes(route)) await capture(page, `${route === studio ? 'studio' : 'workspace'}-${collapsed ? 'rail' : 'expanded'}`)
    }
  }
  for (const route of ['/app', invoice, studio]) {
    await page.goto(route)
    await expect(sidebar(page)).toBeVisible()
    for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width: Math.floor(width / 2), height: 450 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    if (width / 2 < 768) {
      await expect(sidebar(page)).toBeHidden()
      const menu = page.getByRole('button', { name: 'Open navigation' })
      await menu.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape'); await expect(menu).toBeFocused()
    } else {
      await expectWidth(page, 64)
      expect(await page.locator('.forma-shell').evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0s')
      await page.getByRole('button', { name: 'Expand sidebar', exact: true }).focus(); await page.keyboard.press('Space')
      await expectWidth(page, 184)
      await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).focus(); await page.keyboard.press('Space')
      await expectWidth(page, 64)
    }
    }
    await page.setViewportSize({ width:1440, height:900 })
  }
})

test('unavailable preference storage does not break sidebar controls or invoice storage', async ({ page }) => {
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem, write = Storage.prototype.setItem
    Storage.prototype.getItem = function (key) { if (key === 'forma.sidebar.collapsed') throw new DOMException('Blocked preference', 'SecurityError'); return read.call(this, key) }
    Storage.prototype.setItem = function (key, value) { if (key === 'forma.sidebar.collapsed') throw new DOMException('Blocked preference', 'QuotaExceededError'); return write.call(this, key, value) }
  })
  await page.goto('/app')
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click(); await expectWidth(page, 64)
  await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click(); await expectWidth(page, 208)
  await page.goto('/app/invoices/new')
  await page.getByRole('button', { name: 'Create local draft' }).click()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
})
