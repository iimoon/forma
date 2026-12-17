import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { fixtures } from '../domain/fixtures'
import { createTextMeasurer } from './text'
import { resolveDocument } from './layout'
import { exportPdf } from './pdf'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

it('preserves pre-extension legacy geometry and decoded PDF output', async () => {
  const bytes = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  const measurer = createTextMeasurer(bytes)
  const baseline = []
  for (const fixture of fixtures) {
    const document = resolveDocument(fixture, measurer)
    let pdfContent: unknown = null
    if (!document.diagnostics.some(d => d.severity === 'error')) {
      const task = getDocument({ data: await exportPdf(document, bytes, { revision: 1, acknowledgedRevision: 1 }), useSystemFonts: false })
      const pdf = await task.promise
      const pages = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        pages.push({ view: page.view, text: (await page.getTextContent()).items.map(item => 'str' in item ? { str: item.str, dir: item.dir, transform: item.transform, width: item.width, height: item.height, hasEOL: item.hasEOL } : item) })
      }
      pdfContent = { pages, info: Object.fromEntries(Object.entries((await pdf.getMetadata()).info).filter(([key]) => !['CreationDate', 'ModDate'].includes(key))) }
      await task.destroy()
    }
    baseline.push({ fixture: fixture.id, document, pdfContent })
  }
  const expected: unknown = JSON.parse(await readFile('docs/evidence/milestone-2c/legacy-layout.json', 'utf8'))
  expect(JSON.parse(JSON.stringify(baseline))).toEqual(expected)
})
