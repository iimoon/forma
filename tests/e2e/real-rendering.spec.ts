import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { PDFDocument } from 'pdf-lib'

let server: ViteDevServer | undefined
test.beforeAll(async () => {
  // Test-only source loading: no application route or production entry point.
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-render-tests',
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@pdf-lib/fontkit', 'pdf-lib', 'zod', 'decimal.js'] },
    server: { host: '127.0.0.1', port: 4175, strictPort: true, watch: null, hmr: false },
  })
  server.middlewares.use('/render-test', (_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>Real-content rendering tests</title><div id="root"></div>')
  })
  await server.listen()
})
test.afterAll(async () => { await server?.close() })

for (const count of [1, 50, 200]) {
  test(`shared SVG painter and browser PDF agree for ${count} real items`, async ({ page }) => {
    await page.goto('http://127.0.0.1:4175/render-test')
    const result = await page.evaluate(async count => {
      // Source loading is test-only: no production route or alternate renderer.
      const fixtureUrl = '/tests/fixtures/real-invoices.ts', inputUrl = '/src/application/invoices/render-input.ts'
      const textUrl = '/src/document/text.ts', pdfUrl = '/src/document/pdf.ts', painterUrl = '/src/components/ResolvedPageSvg.tsx'
      const reactUrl = '/node_modules/.vite-render-tests/deps/react.js', domUrl = '/node_modules/.vite-render-tests/deps/react-dom_client.js'
      const { realInvoice } = await import(fixtureUrl) as typeof import('../fixtures/real-invoices')
      const { resolveInvoice } = await import(inputUrl) as typeof import('../../src/application/invoices/render-input')
      const { createTextMeasurer } = await import(textUrl) as typeof import('../../src/document/text')
      const { exportPdf } = await import(pdfUrl) as typeof import('../../src/document/pdf')
      const { ResolvedPageSvg } = await import(painterUrl) as typeof import('../../src/components/ResolvedPageSvg')
      const { default: { createElement } } = await import(reactUrl) as { default: typeof import('react') }
      const { default: { createRoot } } = await import(domUrl) as { default: typeof import('react-dom/client') }
      const fontUrl = '/node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
      const bytes = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer())
      const style = document.createElement('style')
      style.textContent = `@font-face{font-family:InvoiceTest;src:url(${fontUrl})}svg{width:794px;display:block;font-family:InvoiceTest;font-kerning:none;font-variant-ligatures:none}`
      document.head.append(style)
      await document.fonts.load('12px InvoiceTest')
      const resolved = resolveInvoice(realInvoice(count), createTextMeasurer(bytes))
      createRoot(document.getElementById('root')!).render(createElement('div', {}, ...resolved.pages.map(p => createElement(ResolvedPageSvg, { key: p.index, page: p }))))
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const texts = Array.from(document.querySelectorAll('svg text')).map(el => {
        const text = el as SVGTextElement
        return { text: text.textContent, x: Number(text.getAttribute('x')), baseline: Number(text.getAttribute('y')), width: text.getComputedTextLength() }
      })
      const expected = resolved.pages.flatMap(p => p.primitives).filter(p => p.kind === 'text')
      return { texts, expected, pages: resolved.pages.length, errors: resolved.diagnostics.filter(d => d.severity === 'error'),
        pdf: Array.from(await exportPdf(resolved, bytes, { revision: 7, acknowledgedRevision: 7 })) }
    }, count)
    expect(result.errors).toEqual([])
    expect(result.texts).toHaveLength(result.expected.length)
    for (const [index, actual] of result.texts.entries()) {
      const expected = result.expected[index]!
      expect(actual.text).toBe(expected.text)
      expect(actual.x).toBe(expected.x)
      expect(actual.baseline).toBe(expected.baseline)
      expect(Math.abs(actual.width - expected.width)).toBeLessThan(0.5)
    }
    const pdf = await PDFDocument.load(new Uint8Array(result.pdf))
    expect(pdf.getPageCount()).toBe(result.pages)
    expect(pdf.getTitle()).toBe('Invoice REAL-2026-001')
    expect(pdf.getAuthor()).toBe('Harbor Design Studio')
    for (const pdfPage of pdf.getPages()) {
      expect(pdfPage.getWidth()).toBeCloseTo(210 * 72 / 25.4, 6)
      expect(pdfPage.getHeight()).toBeCloseTo(297 * 72 / 25.4, 6)
    }
    await expect(page.getByRole('img')).toHaveCount(result.pages)
    if (count === 1) await page.screenshot({ path: 'artifacts/milestone-2c/real-content-preview.png', fullPage: true })
  })
}
