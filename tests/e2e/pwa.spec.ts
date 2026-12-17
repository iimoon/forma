import { expect, test } from '@playwright/test'

test('production manifest and local installation imagery remain available offline', async ({ page, context, browserName }) => {
  await page.goto('/app')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json()) as { id: string; scope: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] }
  expect([manifest.id, manifest.scope, manifest.start_url]).toEqual(['/', '/', '/'])
  expect(manifest.icons.map(icon => icon.sizes)).toEqual(['192x192', '512x512'])
  expect(manifest.icons[1]?.purpose).toContain('maskable')
  for (const size of [180, 192, 512]) {
    const dimensions = await page.evaluate(async size => {
      const image = new Image(); image.src = `/icons/forma-${size}.png`; await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, size)
    expect(dimensions).toEqual([size, size])
  }
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(page)
    const result = await cdp.send('Page.getInstallabilityErrors')
    expect(result.installabilityErrors).toEqual([])
  }
})
