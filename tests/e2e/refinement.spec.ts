import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

test('page entry consumes motion tokens and reduced motion bypasses entry movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const tokens = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement)
    return { duration: styles.getPropertyValue('--duration-page').trim(), ease: styles.getPropertyValue('--ease-standard').trim() }
  })
  // Production CSS may serialize 220ms as .22s; compare the actual duration.
  expect(parseFloat(tokens.duration) * (tokens.duration.endsWith('ms') ? 1 : 1000)).toBe(220)
  expect(tokens.ease).toBe('cubic-bezier(.2, .8, .2, 1)')
  // A long token-controlled transition makes consumption observable without
  // depending on a narrow timing window around the normal 220ms animation.
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--duration-page', '20s')
    document.documentElement.style.setProperty('--ease-standard', 'cubic-bezier(0, 0, 1, 1)')
  })
  await page.getByRole('link', { name: 'Start designing' }).click()
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible()
  await expect(page.locator('.workspace-page')).not.toHaveCSS('opacity', '1')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/app/templates')
  await expect(page.getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await expect(page.locator('.workspace-page')).toHaveCSS('opacity', '1')
  await expect(page.locator('.workspace-page')).toHaveCSS('transform', 'none')
})

test('responsive panels retain readable actions at target widths and emulated 200% browser zoom', async ({ browser }) => {
  test.setTimeout(120000)
  await mkdir('artifacts/milestone-1b-phase4', { recursive: true })
  const measurements: { width: number; zoom: number; route: string; cssWidth: number; overflow: boolean }[] = []
  for (const zoom of [1, 2]) {
    for (const width of [390, 768, 1024, 1440]) {
      // Browser page zoom halves the CSS viewport and doubles CSS-pixel size.
      // Emulate those layout/raster conditions, rather than pinch zoom (which
      // magnifies without reflow). Native browser toolbar zoom remains manual QA.
      const context = await browser.newContext({
        viewport: { width: Math.floor(width / zoom), height: Math.floor(1000 / zoom) },
        deviceScaleFactor: zoom, reducedMotion: 'reduce',
      })
      const page = await context.newPage()
      for (const route of ['/', '/app', '/app/templates']) {
        await page.goto(`http://127.0.0.1:4173${route}`)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
        measurements.push({ width, zoom, route, cssWidth: Math.floor(width / zoom), overflow })
        expect(overflow, `${route}, ${width}px at ${zoom * 100}%`).toBe(false)
        const action = page.getByRole('main').getByRole('link', { name: route === '/app' ? 'New invoice' : route === '/app/templates' ? 'Create an invoice' : 'Open the sample editor', exact: true })
        await expect(action).toBeVisible()
        await action.focus()
        await expect(action).toBeFocused()
        expect(await action.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid')
        const bounds = await action.boundingBox()
        expect(bounds).not.toBeNull()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(Math.floor(width / zoom) + 1)
        const clippedText = await page.getByRole('main').evaluate(main =>
          Array.from(main.querySelectorAll('h1, h2, h3, p')).filter(element => {
            if (element.closest('[aria-hidden="true"]') || !element.getClientRects().length) return false
            const range = document.createRange()
            range.selectNodeContents(element)
            return Array.from(range.getClientRects()).some(rect => rect.left < -1 || rect.right > innerWidth + 1)
          }).map(element => element.textContent),
        )
        expect(clippedText, `${route}, ${width}px at ${zoom * 100}% text clipping`).toEqual([])
        // Verify the content's DOM/tab order rather than merely focusing links
        // programmatically. Artwork must never interrupt this sequence.
        await page.getByRole('main').focus()
        await page.keyboard.press('Tab')
        if (route === '/') {
          await expect(page.getByRole('link', { name: 'Start designing' })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(page.getByRole('link', { name: 'See it in action' })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(page.getByRole('button', { name: 'Finished view' })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(page.getByRole('button', { name: 'Reset demonstration' })).toBeFocused()
          await page.keyboard.press('Tab')
        }
        await expect(action).toBeFocused()
        if (route === '/app') {
          await page.keyboard.press('Tab')
          await expect(page.getByRole('main').getByRole('link', { name: 'Open the sample editor', exact: true })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(page.getByRole('link', { name: /Find your starting point/ })).toBeFocused()
        }
        const welcome = page.locator('.workspace-welcome')
        if (await welcome.count()) {
          const available = await page.locator('.workspace-page').evaluate(node => parseFloat(getComputedStyle(node).width) - parseFloat(getComputedStyle(node).paddingLeft) - parseFloat(getComputedStyle(node).paddingRight))
          if (available <= 672 && await page.locator('.welcome-art').isVisible()) {
            const copy = await page.locator('.welcome-copy').boundingBox()
            const art = await page.locator('.welcome-art').boundingBox()
            const paper = await page.locator('.compact-study .study-paper').boundingBox()
            expect(art!.y).toBeGreaterThanOrEqual(copy!.y + copy!.height - 1)
            expect(paper!.x).toBeGreaterThanOrEqual(art!.x)
            expect(paper!.x + paper!.width).toBeLessThanOrEqual(art!.x + art!.width)
            expect(paper!.y + paper!.height).toBeLessThanOrEqual(art!.y + art!.height)
          }
        }
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: `artifacts/milestone-1b-phase4/${route === '/' ? 'landing' : route.endsWith('templates') ? 'templates' : 'workspace'}-${width}-${zoom * 100}.png`, fullPage: true })
        await action.focus()
        await action.press('Enter')
        await expect(page).toHaveURL(route !== '/' ? '/app/invoices/new' : '/app/sample-editor')
        if (route !== '/') await expect(page.getByRole('button', { name: 'Create local draft' })).toBeVisible()
        else await expect(page.getByLabel('Test fixture')).toHaveValue('fifty')
      }
      await context.close()
    }
  }
  await writeFile('artifacts/milestone-1b-phase4/layouts.json', JSON.stringify(measurements, null, 2))
})

test('static and navigable regions have distinct surfaces and keyboard feedback', async ({ page }) => {
  await page.goto('/app')
  const passive = page.locator('.empty-invoices')
  const action = page.getByRole('link', { name: /Find your starting point/ })
  await expect(passive).toBeVisible()
  const passiveBackground = await passive.evaluate(node => getComputedStyle(node).backgroundColor)
  const actionBackground = await action.evaluate(node => getComputedStyle(node).backgroundColor)
  expect(passiveBackground).not.toBe(actionBackground)
  expect(await passive.evaluate(node => getComputedStyle(node).boxShadow)).toBe('none')
  const restingBorder = await action.evaluate(node => getComputedStyle(node).borderColor)
  await action.hover()
  const bounds = await action.boundingBox()
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2)
  // Let hover feedback settle, then verify a distinct pressed state without
  // accidentally following the link before the keyboard-navigation check.
  await expect.poll(() => action.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(actionBackground)
  const hoverBackground = await action.evaluate(node => getComputedStyle(node).backgroundColor)
  await page.mouse.down()
  await expect.poll(() => action.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(hoverBackground)
  await page.mouse.move(0, 0)
  await page.mouse.up()
  await action.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(action).toBeFocused()
  await expect.poll(() => action.evaluate(node => getComputedStyle(node).borderColor)).not.toBe(restingBorder)
  expect(await action.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid')
  await action.press('Enter')
  await expect(page).toHaveURL('/app/templates')
})
