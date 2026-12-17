import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'

let server: ViteDevServer | undefined
test.beforeAll(async () => {
  server = await createServer({ configFile: false, appType: 'custom', cacheDir: 'node_modules/.vite-custom-render-tests',
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@pdf-lib/fontkit', 'pdf-lib', 'zod', 'decimal.js'] },
    server: { host: '127.0.0.1', port: 4176, strictPort: true, watch: null, hmr: false },
  })
  server.middlewares.use('/custom-render-test', (_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>Custom design rendering verification</title><div id="root"></div>')
  })
  await server.listen()
  await mkdir('artifacts/milestone-3b', { recursive: true })
})
test.afterAll(async () => { await server?.close() })

for (const variant of [1, 50, 200, 'long'] as const) {
  test(`customized ${variant} content shares SVG/PDF text geometry, styling and selectable text`, async ({ page }) => {
    test.setTimeout(120000)
    await page.goto('http://127.0.0.1:4176/custom-render-test')
    const result = await page.evaluate(async variant => {
      const fixtureUrl = '/tests/fixtures/real-invoices.ts', designUrl = '/tests/fixtures/custom-designs.ts'
      const adapterUrl = '/src/application/invoices/render-input.ts', textUrl = '/src/document/text.ts'
      const pdfUrl = '/src/document/pdf.ts', painterUrl = '/src/components/ResolvedPageSvg.tsx'
      const { realInvoice } = await import(fixtureUrl) as typeof import('../fixtures/real-invoices')
      const { customizedDesign } = await import(designUrl) as typeof import('../fixtures/custom-designs')
      const { resolveInvoice } = await import(adapterUrl) as typeof import('../../src/application/invoices/render-input')
      const { createTextMeasurer } = await import(textUrl) as typeof import('../../src/document/text')
      const { exportPdf } = await import(pdfUrl) as typeof import('../../src/document/pdf')
      const { ResolvedPageSvg } = await import(painterUrl) as typeof import('../../src/components/ResolvedPageSvg')
      const reactUrl = '/node_modules/.vite-custom-render-tests/deps/react.js', domUrl = '/node_modules/.vite-custom-render-tests/deps/react-dom_client.js'
      const { default: { createElement } } = await import(reactUrl) as { default: typeof import('react') }
      const { default: { createRoot } } = await import(domUrl) as { default: typeof import('react-dom/client') }
      const fontUrl = '/node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
      const bytes = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer())
      const style = document.createElement('style')
      style.textContent = `@font-face{font-family:CustomInvoiceTest;src:url(${fontUrl})}body{margin:0;background:#ddd}svg{width:794px;display:block;font-family:CustomInvoiceTest;font-kerning:none;font-variant-ligatures:none}`
      document.head.append(style)
      await document.fonts.load('12px CustomInvoiceTest')
      const invoice = typeof variant === 'number' ? realInvoice(variant) : realInvoice(50, {
        seller: { name: 'Harbor Design Studio', address: 'Long seller address line\n'.repeat(25), email: 'hello@harbor.example' },
        client: { name: 'Willow Publishing', address: 'Long client address line\n'.repeat(25), email: '' },
        notes: 'A detailed editorial project note. '.repeat(180), paymentInstructions: 'Bank transfer instructions. '.repeat(150),
      })
      const measurer = createTextMeasurer(bytes), resolveStart = performance.now()
      const resolved = resolveInvoice(invoice, measurer, customizedDesign())
      const resolveMilliseconds = performance.now() - resolveStart
      createRoot(document.getElementById('root')!).render(createElement('div', {}, ...resolved.pages.map(p => createElement(ResolvedPageSvg, { key: p.index, page: p }))))
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      await document.fonts.ready
      const actual = Array.from(document.querySelectorAll('svg')).map(svg => ({
        background: svg.querySelector('rect')?.getAttribute('fill'),
        text: Array.from(svg.querySelectorAll('text')).map(text => ({ text: text.textContent, x: Number(text.getAttribute('x')), baseline: Number(text.getAttribute('y')), width: text.getComputedTextLength(), color: text.getAttribute('fill') })),
        shapes: Array.from(svg.querySelectorAll('rect')).slice(1).map(rect => ({ x: Number(rect.getAttribute('x')), y: Number(rect.getAttribute('y')), width: Number(rect.getAttribute('width')), height: Number(rect.getAttribute('height')), color: rect.getAttribute('fill') })),
      }))
      const exportStart = performance.now()
      const pdf = await exportPdf(resolved, bytes, { revision: 7, acknowledgedRevision: 7, documentKey: resolved.exportKey, acknowledgedDocumentKey: resolved.exportKey })
      return { actual, pages: resolved.pages, diagnostics: resolved.diagnostics, pdf: Array.from(pdf),
        metrics: { variant, pages: resolved.pages.length, resolveMilliseconds, exportMilliseconds: performance.now() - exportStart, pdfBytes: pdf.length } }
    }, variant)
    expect(result.diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
    for (const [index, actual] of result.actual.entries()) {
      const expected = result.pages[index]!
      expect(actual.background).toBe(expected.background)
      const texts = expected.primitives.filter(primitive => primitive.kind === 'text')
      expect(actual.text).toHaveLength(texts.length)
      for (const [textIndex, text] of actual.text.entries()) {
        const run = texts[textIndex]!
        expect(text.text).toBe(run.text); expect(text.x).toBe(run.x); expect(text.baseline).toBe(run.baseline)
        expect(text.color).toBe(run.color); expect(Math.abs(text.width - run.width)).toBeLessThan(0.5)
      }
      expect(actual.shapes).toEqual(expected.primitives.filter(primitive => primitive.kind === 'shape').map(({ x, y, width, height, color }) => ({ x, y, width, height, color })))
    }
    const pdfBytes = new Uint8Array(result.pdf), task = getDocument({ data: new Uint8Array(pdfBytes), useSystemFonts: false })
    try {
      const pdf = await task.promise
      expect(pdf.numPages).toBe(result.pages.length)
      for (let index = 1; index <= pdf.numPages; index++) {
        const pdfPage = await pdf.getPage(index), expected = result.pages[index - 1]!
        expect(pdfPage.view[2]).toBeCloseTo(210 * 72 / 25.4, 6)
        expect(pdfPage.view[3]).toBeCloseTo(297 * 72 / 25.4, 6)
        const text = (await pdfPage.getTextContent()).items.filter(item => 'str' in item && item.str.trim())
        const printed = expected.primitives.filter(primitive => primitive.kind === 'text' && primitive.text.trim())
        expect(text).toHaveLength(printed.length)
        for (const run of printed) {
          if (run.kind !== 'text') continue
          const actual = text.find(item => 'str' in item && item.str === run.text && Math.abs(item.transform[4]! - run.x * 72 / 25.4) < 0.001 && Math.abs(item.transform[5]! - (297 - run.baseline) * 72 / 25.4) < 0.001)
          expect(actual, `PDF baseline for ${run.text}`).toBeDefined()
        }
        if (index === 1 && variant === 1) {
          const viewport = pdfPage.getViewport({ scale: 1.3333333333 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
          const context = canvas.getContext('2d')
          // PDF.js browser types and the installed native canvas share the render
          // API, but their canvas/context declarations are structurally different.
          await pdfPage.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<typeof pdfPage.render>[0]).promise
          expect(Array.from(context.getImageData(1, 1, 1, 1).data)).toEqual([250, 249, 245, 255])
          const header = expected.primitives.find(primitive => primitive.kind === 'shape' && primitive.id === 'table-header-0')!
          const pixelsPerMm = 96 / 25.4
          expect(Array.from(context.getImageData(Math.floor((header.x + header.width / 2) * pixelsPerMm), Math.floor((header.y + 0.5) * pixelsPerMm), 1, 1).data)).toEqual([228, 235, 237, 255])
          const divider = expected.primitives.find(primitive => primitive.sourceId === 'divider')!
          expect(Array.from(context.getImageData(Math.floor((divider.x + divider.width / 2) * pixelsPerMm), Math.floor((divider.y + divider.height / 2) * pixelsPerMm), 1, 1).data)).toEqual([122, 142, 155, 255])
          await writeFile('artifacts/milestone-3b/custom-pdf-page1.png', canvas.toBuffer('image/png'))
        }
      }
    } finally { await task.destroy() }
    await writeFile(`artifacts/milestone-3b/custom-${variant}.pdf`, pdfBytes)
    await writeFile(`artifacts/milestone-3b/metrics-${variant}.json`, JSON.stringify(result.metrics, null, 2))
    await expect(page.getByRole('img')).toHaveCount(result.pages.length)
    if (variant === 1 || variant === 'long') await page.screenshot({ path: `artifacts/milestone-3b/custom-svg-${variant}.png`, fullPage: true })
  })
}
