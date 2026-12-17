import { expect, test, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { setCanvasViewMenu } from '../helpers/canvas-view'

test.use({ hasTouch: true, serviceWorkers: 'block' })

async function create(page: Page, studio = false) {
  if (studio) {
    await page.goto('/app/templates/new?starter=folio')
    await page.getByRole('button', { name: 'Create local template', exact: true }).click()
    await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  } else {
    await page.goto('/app/invoices/new')
    await page.getByRole('button', { name: 'Create local draft', exact: true }).click()
    await page.getByLabel('Seller name').fill('Synthetic view controls')
    await page.getByLabel('Client name').fill('Synthetic client')
    await page.getByLabel('Due date').fill('2026-12-30')
    await page.getByRole('button', { name: 'Add line item', exact: true }).click()
    await page.getByLabel('Description 1').fill('View-only controls')
    await page.getByLabel('Unit price 1').fill('100')
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
    await page.getByRole('group', { name: 'Editor view' }).getByRole('button', { name: 'Design', exact: true }).click()
  }
  await expect(page.locator('.canvas-camera svg').first()).toBeVisible()
}

for (const width of [320, 390]) for (const theme of ['light', 'dark'] as const) test(`mobile View ${width}px ${theme}: one theme control and full-width layout aids`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 })
  await page.emulateMedia({ colorScheme: theme })
  await create(page)
  const menu = await setCanvasViewMenu(page)
  await expect(page.getByRole('button', { name: /^Switch to (light|dark) theme$/ })).toHaveCount(1)
  await expect(menu.locator('.canvas-theme-control')).toBeHidden()
  await page.screenshot({ path: info.outputPath('view-menu.png') })
  const aids = menu.locator('.canvas-aids-menu'), trigger = aids.locator(':scope > summary')
  await trigger.focus()
  await trigger.press('Enter')
  await expect(aids).toHaveJSProperty('open', true)
  const geometry = await aids.evaluate(node => {
    const bounds = node.getBoundingClientRect(), toolbar = node.parentElement!.getBoundingClientRect()
    const panel = node.querySelector<HTMLElement>('.canvas-aids-popover')!
    return { width: bounds.width, available: toolbar.width, overflow: panel.scrollWidth - panel.clientWidth, nestedScroll: getComputedStyle(panel).overflowY }
  })
  expect(geometry.width).toBeGreaterThan(geometry.available * .95)
  expect(geometry.overflow).toBeLessThanOrEqual(1)
  expect(geometry.nestedScroll).toBe('visible')
  await aids.getByRole('checkbox', { name: 'Grid', exact: true }).check()
  await expect(aids.getByRole('checkbox', { name: 'Grid', exact: true })).toBeChecked()
  for (const name of ['Add vertical guide at 105 mm', 'Add horizontal guide at 148.5 mm']) {
    const button = aids.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    expect(await button.evaluate(node => getComputedStyle(node).textAlign)).toBe('left')
    await button.click()
  }
  await aids.getByText('Guide positions', { exact: true }).click()
  await expect(aids.getByLabel('Vertical guide 1 (mm)', { exact: true })).toHaveValue('105')
  await expect(aids.getByLabel('Horizontal guide 2 (mm)', { exact: true })).toHaveValue('148.5')
  await aids.getByLabel('Vertical guide 1 (mm)', { exact: true }).fill('100')
  await expect(aids.getByLabel('Vertical guide 1 (mm)', { exact: true })).toHaveValue('100')
  await page.screenshot({ path: info.outputPath('layout-aids.png') })
  await aids.getByRole('button', { name: 'Clear guides', exact: true }).click()
  await expect(aids.getByRole('button', { name: 'Clear guides', exact: true })).toBeDisabled()
  expect((await new AxeBuilder({ page }).include('.canvas-view-popover').analyze()).violations).toEqual([])
  await menu.getByRole('button', { name: 'Close view controls', exact: true }).click()
  await expect(menu).not.toHaveAttribute('open', '')
  await expect(menu.locator(':scope > summary')).toBeFocused()
  await menu.locator(':scope > summary').press('Enter')
  await expect(menu).toHaveAttribute('open', '')
  await menu.locator(':scope > summary').press('Escape')
  await expect(menu).not.toHaveAttribute('open', '')
  await expect(menu.locator(':scope > summary')).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

for (const width of [390, 1440]) test(`Studio View ${width}px: theme remains available in fullscreen and distraction-free mode`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await create(page, true)
  let menu = await setCanvasViewMenu(page)
  await expect(menu.locator('.canvas-theme-control')).toBeHidden()
  await expect(page.getByRole('button', { name: /^Switch to (light|dark) theme$/ })).toHaveCount(1)
  if (width === 1440) {
    const aids = page.locator('.selection-surface > .canvas-main-toolbar .canvas-aids-menu')
    await aids.locator(':scope > summary').click()
    await expect(aids.getByRole('button', { name: 'Add vertical guide at 105 mm', exact: true })).toBeVisible()
    await aids.locator(':scope > summary').click()
  }
  await setCanvasViewMenu(page, false)
  await page.locator('.workspace-fullscreen-control').click()
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await setCanvasViewMenu(page)
  const fullscreenTheme = page.locator('.template-studio:fullscreen').getByRole('button', { name: /^Switch to (light|dark) theme$/ })
  await expect(fullscreenTheme).toHaveCount(1)
  const action = await fullscreenTheme.getAttribute('aria-label')
  await fullscreenTheme.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', action === 'Switch to light theme' ? 'light' : 'dark')
  await setCanvasViewMenu(page, false)
  await page.locator('.workspace-fullscreen-control').click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  menu = await setCanvasViewMenu(page)
  await menu.getByRole('button', { name: 'Distraction-free', exact: true }).click()
  menu = await setCanvasViewMenu(page)
  await expect(menu.locator('.canvas-theme-control')).toBeVisible()
  await expect(page.locator('.canvas-viewport[data-immersive=true]').getByRole('button', { name: /^Switch to (light|dark) theme$/ })).toHaveCount(1)
  expect(await page.locator('.theme-toggle').evaluateAll(buttons => buttons.filter(button => {
    const box = button.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }).length)).toBe(1)
  await menu.getByRole('button', { name: 'Exit distraction-free', exact: true }).click()
  await setCanvasViewMenu(page, false)
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
})
