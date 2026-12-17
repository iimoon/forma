import {useMobileEditor} from './mobile-editor'
import {CanvasViewport} from './CanvasViewport'
import { useEffect, useState } from 'react'
import { CanvasPage } from './CanvasPage'
import { resolveInvoice } from '../../application/invoices/render-input'
import { sampleInvoice } from '../../application/templates/sample-invoice'
import type { DesignSnapshotV2 } from '../../domain/template/model'
import type { ResolvedDocument } from '../../document/model'
import type { TextMeasurer } from '../../document/text'
import { withoutColorMetadata } from '../../domain/template/color-slots'
import {hydrateAssets} from '../../services/persistence/assets'
import {loadDesignFontSet} from '../../document/font-resources'
import {schedulePreview} from '../../editor/preview-priority'
import {pageFlowTop} from '../../document/design-parameters'

export function StudioCanvas({ design, measurer }: { design: DesignSnapshotV2; measurer: TextMeasurer }) {
  const mobile=useMobileEditor()
  const [count, setCount] = useState(1), [zoom, setZoom] = useState('fit')
  const key = JSON.stringify(withoutColorMetadata(design))
  const [preview, setPreview] = useState<{ key: string; count: number; document: ResolvedDocument; milliseconds: number; runs: number;flowTop:number } | null>(null)
  useEffect(() => {
    let cancelled=false
    const cancelPreview = schedulePreview(JSON.parse(key),() => {void(async()=>{
      const design:DesignSnapshotV2=JSON.parse(key),resources=await hydrateAssets(design.resources).catch(()=>[])
      const selected=await loadDesignFontSet(design,measurer).catch(()=>({measurer,bytes:null}))
      if(cancelled)return
      const start = performance.now(), document = resolveInvoice(sampleInvoice(count), selected.measurer, design,resources)
      const milliseconds = performance.now() - start
      setPreview(previous => ({ key, count, document, milliseconds, runs: (previous?.runs ?? 0) + 1,flowTop:pageFlowTop(design,selected.measurer) }))
    })()})
    return () => {cancelled=true;cancelPreview()}
  }, [key, count, measurer])
  const pending = preview?.key !== key || preview?.count !== count
  const options=<> <div className="studio-canvas-toolbar"><div><h2>Live preview</h2><p>Sample content · never your customer data</p></div><div className="studio-canvas-controls"><label>Sample length<select value={count} onChange={event => setCount(Number(event.target.value))}><option value={1}>1 item</option><option value={50}>50 items</option><option value={200}>200 items</option></select></label><label>Preview size<select value={zoom} onChange={event => setZoom(event.target.value)}><option value="fit">Fit page</option><option value="width">Fit width</option><option value="actual">100%</option></select></label></div></div>
    <p className="studio-preview-status" role="status">{pending ? 'Updating preview…' : `${preview?.document.pages.length} ${preview?.document.pages.length === 1 ? 'page' : 'pages'} · A4`}</p>
    {preview && preview.document.diagnostics.length > 0 && <details className="studio-diagnostics"><summary>Review layout · {preview.document.diagnostics.length} {preview.document.diagnostics.length === 1 ? 'issue' : 'issues'}</summary><ul>{preview.document.diagnostics.map((issue, index) => <li key={index}><strong>{issue.severity}{issue.pageIndex !== undefined ? ` · page ${issue.pageIndex + 1}` : ''}</strong> {issue.message}</li>)}</ul><p>Incomplete designs can be saved. Required sections and layout errors must be resolved before exporting an invoice.</p></details>}
    {!design.sections.length && <p className="studio-notice">Your blank page is ready. Add invoice identity, parties, dates and Items & total from the section list.</p>}
 </>
  return <section className="studio-canvas" aria-label="Template preview">
    {!mobile&&options}
    <div className="studio-paper-stack" data-zoom={zoom} tabIndex={zoom === 'actual' ? 0 : undefined} role="region" aria-label="Sample invoice pages" data-resolve-ms={preview?.milliseconds.toFixed(1)} data-resolve-count={preview?.runs}>
      <CanvasViewport fit={zoom} viewOptions={mobile?options:undefined}>{preview?.document.pages.map(page => <figure className="studio-paper" key={page.index}><CanvasPage document={preview.document} flowTopMm={preview.flowTop} fontId={preview.document.fontId} page={page} pages={preview.document.pages} pending={pending}/><figcaption>Page {page.index + 1} of {preview.document.pages.length}</figcaption></figure>)}</CanvasViewport>
    </div>
  </section>
}
