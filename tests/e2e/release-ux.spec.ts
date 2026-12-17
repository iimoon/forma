import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('contact navigation, reset, record switches and unload require explicit discard', async ({ page, browserName }) => {
  await page.goto('/app/contacts')
  const name = page.getByLabel('Contact name', { exact: true })
  await name.fill('Saved contact')
  await page.getByRole('button', { name: 'Save contact', exact: true }).click()
  await expect(page.getByText('Saved locally.', { exact: true })).toBeVisible()
  await name.fill('Unsaved contact')
  await expect(page.getByText('Saved locally.', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'New contact', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(name).toHaveValue('Unsaved contact')
  await expect(page.getByRole('button', { name: 'New contact', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Edit Saved contact', exact: true }).click()
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await page.getByRole('button', { name: 'Archive Saved contact', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Restore Saved contact', exact: true })).toBeVisible()
  await expect(page.getByText('Contact archived.', { exact: true })).toBeVisible()
  await expect(name).toHaveValue('Unsaved contact')
  await page.getByRole('link', { name: 'Invoices', exact: true }).first().click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(name).toHaveValue('Unsaved contact')
  if (browserName === 'chromium') {
    // A dismissed reload never reaches "load". Issue it without waiting for a
    // navigation that was intentionally cancelled, while retaining the native prompt.
    const cdp = await page.context().newCDPSession(page), dialog = page.waitForEvent('dialog')
    const reload = cdp.send('Page.reload')
    const native = await dialog
    expect(native.type()).toBe('beforeunload')
    await native.dismiss(); await reload; await cdp.detach()
  } else {
    // Browser prompt UI needs physical acceptance; verify the installed guard.
    expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true)
  }
  await expect(name).toHaveValue('Unsaved contact')
  await page.getByRole('link', { name: 'Invoices', exact: true }).first().click()
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/invoices$/)
})

test('failed contact saves retain input and schema errors focus the invalid field', async ({ page }) => {
  await page.goto('/app/contacts')
  const name = page.locator('[name=contact-name]')
  await name.fill('   ')
  await page.getByRole('button', { name: 'Save contact', exact: true }).click()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expect(name).toBeFocused()
  await name.fill('Quota retained contact')
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'parties') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.getByRole('button', { name: 'Save contact', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(name).toHaveValue('Quota retained contact')
  await page.getByRole('button', { name: 'New contact', exact: true }).click()
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(name).toHaveValue('')
})

test('route metadata and responsive contact dialog retain accessible existing styling', async ({ page, browserName }, info) => {
  for (const [route, title] of [['/app/contacts', 'Business profiles & clients'], ['/app/invoices', 'Invoices'], ['/app/invoices/00000000-0000-4000-8000-000000000999', 'Archived invoice']]) {
    await page.goto(route!)
    await expect(page).toHaveTitle(`${title} · Forma`)
  }
  await page.goto('/app/contacts')
  await page.getByLabel('Contact name', { exact: true }).fill('Long synthetic business name '.repeat(5))
  await page.getByRole('button', { name: 'New contact', exact: true }).click()
  for (const theme of ['light', 'dark'] as const) for (const width of [390, 768, 1440]) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 720 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('button', { name: 'Keep editing', exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath(`contact-${theme}-${width}.png`) })
    if (browserName === 'chromium') {
      const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
      expect(scan.violations).toEqual([])
    }
  }
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
})
