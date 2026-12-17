import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

await mkdir('artifacts/comparison', { recursive: true })
for (const id of ['single', 'fifty', 'multiline', 'boundary', 'critical']) {
  const data = new Uint8Array(await readFile(`artifacts/rendering/${id}.pdf`))
  const task = getDocument({ data, useSystemFonts: false })
  const document = await task.promise
  for (let index = 1; index <= document.numPages; index++) {
    const page = await document.getPage(index)
    const viewport = page.getViewport({ scale: 96 / 72 })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas, viewport }).promise
    await writeFile(`artifacts/comparison/${id}-pdf-${index}.png`, canvas.toBuffer('image/png'))
    // E2E saves SVG screenshots without editor selection overlays at 100%.
    const previewPath = `artifacts/browser/${id}-preview-${index}.png`
    try {
      const preview = await loadImage(await readFile(previewPath))
      const composite = createCanvas(canvas.width * 2 + 40, canvas.height + 54)
      const context = composite.getContext('2d')
      context.fillStyle = '#eeeee8'; context.fillRect(0, 0, composite.width, composite.height)
      context.fillStyle = '#252525'; context.font = '16px sans-serif'
      context.fillText('Browser preview', 10, 28); context.fillText('PDF.js rasterization', canvas.width + 30, 28)
      context.drawImage(preview, 10, 44); context.drawImage(canvas, canvas.width + 30, 44)
      await writeFile(`artifacts/comparison/${id}-comparison-${index}.png`, composite.toBuffer('image/png'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      console.warn(`No browser screenshot for ${id} page ${index}; run npm run test:e2e first.`)
    }
  }
  await task.destroy()
}
const measurements = JSON.parse(await readFile('artifacts/rendering/metrics.json', 'utf8'))
const browser = JSON.parse(await readFile('artifacts/browser/metrics.json', 'utf8'))
await writeFile('artifacts/comparison/metrics.json', JSON.stringify({
  environment: measurements.environment,
  results: measurements.results.map(({ textRuns, ...result }) => ({ ...result, textRuns: textRuns.length, maxBrowserWidthDriftMm: browser.find(b => b.fixture === result.fixture)?.maxWidthDriftMm })),
}, null, 2))
console.info('PDF rasters, side-by-side comparisons, and metrics saved to artifacts/comparison/')
