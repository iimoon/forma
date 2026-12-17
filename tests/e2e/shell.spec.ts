import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

test('failed lazy navigation can retry its URL or return home', async ({ browser }) => {
  for (const recovery of ['Try again', 'Back home']) {
    const context = await browser.newContext({ serviceWorkers: 'block' })
    const page = await context.newPage()
    let fail = true
    await page.route(/\/assets\/EditorPage-[^/]+\.js$/, route => fail ? route.abort() : route.continue())
    await page.goto('http://127.0.0.1:4173/app/sample-editor')
    await expect(page.getByRole('heading', { name: 'This page couldn’t open.' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveText('Try opening this page again, or return to Forma’s home page.')
    await expect(page.getByText(/You’re offline/)).toHaveCount(0)
    if (recovery === 'Try again') {
      fail = false
      await page.getByRole('button', { name: recovery }).click()
      await expect(page).toHaveURL('/app/sample-editor')
      await expect(page.getByLabel('Test fixture')).toHaveValue('fifty')
    } else {
      await page.getByRole('link', { name: recovery }).click()
      await expect(page).toHaveURL('/')
      await expect(page.getByRole('heading', { name: /Invoicing, without/ })).toBeVisible()
    }
    await context.close()
  }
})

test('mobile sheets scroll and retain keyboard focus in short viewports and zoom', async ({ browser }) => {
  await mkdir('artifacts/milestone-1b-phase4', { recursive: true })
  for (const zoom of [1, 2]) {
    const context = await browser.newContext({ viewport: { width: 390 / zoom, height: 320 / zoom }, deviceScaleFactor: zoom, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await page.goto('http://127.0.0.1:4173/app')
    const trigger = page.getByRole('button', { name: 'Open navigation' })
    await trigger.focus()
    await trigger.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true)
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true)
    }
    await dialog.getByRole('link', { name: 'Sample editor' }).focus()
    expect(await dialog.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
    const bounds = await dialog.getByRole('link', { name: 'Sample editor' }).boundingBox()
    expect(bounds!.y).toBeGreaterThanOrEqual(0)
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320 / zoom + 1)
    await page.screenshot({ path: `artifacts/milestone-1b-phase4/sheet-short-${zoom * 100}.png` })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await context.close()
  }
})

test('sample editor entries explain the session boundary and use consistent naming', async ({ page }) => {
  for (const route of ['/', '/app', '/app/templates']) {
    await page.goto(route)
    const entry = page.getByRole('main').getByRole('link', { name: 'Open the sample editor' })
    await expect(entry).toHaveAccessibleDescription('Sample data only. Changes aren’t saved and reset when you leave or reload.')
    await expect(entry).toHaveAttribute('href', '/app/sample-editor')
    if (route !== '/') {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(route === '/app' ? 'Workspace' : 'Templates')
      await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Sample editor' })).toHaveAccessibleDescription(/Changes aren’t saved/)
    }
  }
  await page.getByRole('main').getByRole('link', { name: 'Open the sample editor' }).click()
  await expect(page).toHaveTitle('Sample editor · Forma')
  await expect(page.getByLabel('Test fixture')).toHaveValue('fifty')
})

test('landing, workspace, templates and editor have working routes and browser history', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Invoicing, without/ })).toBeVisible()
  await page.getByRole('link', { name: 'Start designing' }).click()
  await expect(page).toHaveURL('/app')
  await expect(page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveTitle('Workspace · Forma')
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Templates' }).click()
  await expect(page).toHaveURL('/app/templates')
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/app')
  await page.getByRole('link', { name: 'Open the sample editor' }).click()
  await expect(page).toHaveURL('/app/sample-editor')
  await expect(page.getByLabel('Test fixture')).toHaveValue('fifty')
  await expect(page.getByRole('main')).toHaveCount(1)
})

test('mobile navigation traps focus, closes with Escape, restores focus and navigates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app')
  const trigger = page.getByRole('button', { name: 'Open navigation' })
  await trigger.focus()
  await trigger.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await dialog.getByRole('link', { name: 'Templates' }).click()
  await expect(page).toHaveURL('/app/templates')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Templates' })).toHaveAttribute('aria-current', 'page')
})

test('keyboard skip link reaches main content and missing routes offer recovery', async ({ page }) => {
  await page.goto('/app/templates')
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await page.goto('/missing-page')
  await expect(page.getByRole('heading', { name: 'A little off the page.' })).toBeVisible()
  await page.getByRole('link', { name: 'Return to workspace' }).click()
  await expect(page).toHaveURL('/app')
})

test('landing and workspace do not request renderer chunks without service-worker precaching', async ({ browser }) => {
  // Production precaching intentionally downloads lazy routes in the background
  // for offline use. Block it here to inspect the actual route loading graph.
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('http://127.0.0.1:4173/')
  await page.getByRole('link', { name: 'Start designing' }).click()
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible()
  expect(requests.some(url => /\/(EditorPage|pdf|review)-.*\.js/.test(url))).toBe(false)
  await page.getByRole('link', { name: 'Open the sample editor' }).click()
  await expect(page.getByLabel('Test fixture')).toBeVisible()
  expect(requests.some(url => /\/EditorPage-.*\.js/.test(url))).toBe(true)
  expect(requests.some(url => /\/pdf-.*\.js/.test(url))).toBe(false)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  await download
  expect(requests.some(url => /\/pdf-.*\.js/.test(url))).toBe(true)
  await context.close()
})

test('initial landing cache supports offline deep links and first editor export', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Invoicing, without/ })).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.getByRole('link', { name: 'Start designing' }).click()
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible()
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Templates' }).click()
  await expect(page).toHaveURL('/app/templates')
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Open the sample editor' }).click()
  await expect(page.getByLabel('Test fixture')).toHaveValue('fifty')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click()
  const pdf = await download
  expect(await pdf.failure()).toBeNull()
})

test('responsive pages have no horizontal overflow, preserve reduced motion, and capture shell evidence', async ({ page }) => {
  await mkdir('artifacts/milestone-1a', { recursive: true })
  const measurements: { route: string; width: number; horizontalOverflow: boolean }[] = []
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const route of ['/', '/app', '/app/templates']) {
      await page.goto(route)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      expect(overflow, `Horizontal overflow at ${route}, ${width}px`).toBe(false)
      const button = page.locator('.ui-button').first()
      expect(await button.evaluate(node => getComputedStyle(node).transitionDuration)).toBe('0s')
      measurements.push({ route, width, horizontalOverflow: overflow })
      await page.screenshot({ path: `artifacts/milestone-1a/${route === '/' ? 'landing' : route.endsWith('templates') ? 'templates' : 'workspace'}-${width}.png`, fullPage: true, animations: 'disabled' })
    }
  }
  await writeFile('artifacts/milestone-1a/responsive.json', JSON.stringify(measurements, null, 2))
})
