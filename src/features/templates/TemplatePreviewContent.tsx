import { useEffect, useState } from 'react'
import { ResolvedPageSvg } from '../../components/ResolvedPageSvg'
import { resolveInvoice } from '../../application/invoices/render-input'
import { catalogSampleInvoice } from '../../application/templates/catalog-sample'
import { sampleInvoice } from '../../application/templates/sample-invoice'
import { loadDesignFont, loadDesignFontSet } from '../../document/font-resources'
import type { ResolvedPage } from '../../document/model'
import { starterDesign } from '../../domain/template/snapshots'
import type { RasterResource } from '../../domain/template/resources'
import { readPortableRaster, validateRaster } from '../../services/persistence/assets'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import type { PreviewSource } from './TemplatePreview'

type Preview = { page: ResolvedPage; fontId: string; needsReview: boolean; weight: number }
const cache = new Map<string, Preview>()
const cacheLimit = 6_000_000
let cacheWeight = 0

function remember(key: string, preview: Preview) {
  if (preview.weight > cacheLimit) return
  for (const [oldest, value] of cache) {
    if (cache.size < 12 && cacheWeight + preview.weight <= cacheLimit) break
    cache.delete(oldest); cacheWeight -= value.weight
  }
  cache.set(key, preview); cacheWeight += preview.weight
}

type Job = () => Promise<void>
const waiting: Job[] = []
let running = false
function advance() {
  if (running || !waiting.length) return
  running = true
  window.setTimeout(() => {
    const job = waiting.shift()
    void Promise.resolve(job?.()).finally(() => { running = false; advance() })
  }, 0)
}

async function designForPreview(source: PreviewSource) {
  if ('starter' in source) return starterDesign(source.starter, `preview-${source.starter}`)
  const db = new FormaDatabase()
  try {
    const result = await new LocalTemplateRepository(db).get(source.template)
    if (result.status !== 'found' || result.template.revision !== source.revision) throw new Error('Template changed or is unavailable.')
    return result.template.design
  } finally { db.close() }
}

async function paint(source: PreviewSource, signal: AbortSignal): Promise<Preview> {
  const design = await designForPreview(source)
  signal.throwIfAborted()
  const resources: RasterResource[] = []
  const ids = new Set(design.decorations.flatMap(element => element.visible && element.kind === 'image' ? [element.resourceId] : []))
  let assetBytes = 0, pixels = 0
  for (const ref of design.resources ?? []) {
    if (!ids.has(ref.id)) continue
    pixels += ref.width * ref.height
    if (pixels > 16_000_000) throw new Error('Open Studio to preview this image-heavy template.')
    signal.throwIfAborted()
    const raster = await readPortableRaster(ref).catch(() => undefined)
    signal.throwIfAborted()
    if (!raster) continue
    assetBytes += raster.dataUrl.length
    if (assetBytes > cacheLimit) throw new Error('Open Studio to preview this image-heavy template.')
    const valid = await validateRaster(raster).catch(() => undefined)
    if (valid) resources.push(valid)
  }
  signal.throwIfAborted()
  const regular = await loadDesignFont('noto-sans-latin-regular')
  const { measurer } = await loadDesignFontSet(design, regular.measurer)
  signal.throwIfAborted()
  const document = resolveInvoice('starter' in source ? catalogSampleInvoice() : sampleInvoice(3), measurer, design, resources)
  const page = document.pages[0]
  if (!page) throw new Error('There is no sample page to preview.')
  return { page, fontId: document.fontId, needsReview: document.diagnostics.some(issue => issue.severity === 'error' || issue.severity === 'critical'),
    weight: assetBytes + page.primitives.length * 512 }
}

export default function TemplatePreviewContent({ source,onReady }: { source: PreviewSource;onReady:()=>void }) {
  const key = 'starter' in source ? source.starter : `${source.template}:${source.revision}`
  const starter = 'starter' in source ? source.starter : null
  const template = 'template' in source ? source.template : null
  const revision = 'revision' in source ? source.revision : null
  const [result, setResult] = useState<Preview | 'unavailable' | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const job = async () => {
      if (controller.signal.aborted) return
      try {
        const cached = cache.get(key)
        const next = cached ?? await paint(starter ? { starter } : { template: template!, revision: revision! }, controller.signal)
        if (controller.signal.aborted) return
        if (!cached) remember(key, next)
        setResult(next)
      } catch {
        if (!controller.signal.aborted) setResult('unavailable')
      }
    }
    waiting.push(job); advance()
    return () => {
      controller.abort()
      const index = waiting.indexOf(job)
      if (index !== -1) waiting.splice(index, 1)
    }
  }, [key, starter, template, revision])
  useEffect(()=>{if(result)onReady()},[result,onReady])
  if (!result) return null
  if (result === 'unavailable') return <span className="template-preview-message">Open Studio to preview</span>
  return <>
    <div className="template-print" aria-hidden="true" style={{ fontFamily: result.fontId }}><ResolvedPageSvg page={result.page} fontId={result.fontId}/></div>
    {result.needsReview && <span className="template-preview-message">Review layout in Studio</span>}
  </>
}
