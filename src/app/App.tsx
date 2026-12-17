import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowDown, ArrowUp, Download, Layers3, MousePointer2, RotateCcw, Undo2, Redo2, Check, TriangleAlert, SlidersHorizontal } from 'lucide-react'
import { MotionConfig, motion } from 'motion/react'
import { Button } from '../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel } from '../components/ui/alert-dialog'
import { fixtures, getFixture } from '../domain/fixtures'
import type { Fixture } from '../domain/model'
import { resolveDocument } from '../document/layout'
import type { TextMeasurer } from '../document/text'
import type { Box, Diagnostic, ResolvedPage } from '../document/model'

import { snap, targetsForPage, type Guide } from '../editor/snapping'
import { ResolvedPageSvg } from '../components/ResolvedPageSvg'
import { canExport } from '../editor/review'

type Drag = { id: string; pageIndex: number; startX: number; startY: number; initial: Box; box: Box; guides: Guide[] }
export function App({ fontBytes, measurer }: { fontBytes: Uint8Array; measurer: TextMeasurer }) {
  const [fixture, setFixture] = useState(() => getFixture('fifty'))
  const [past, setPast] = useState<Fixture[]>([]), [future, setFuture] = useState<Fixture[]>([])
  const [revision, setRevision] = useState(0), [acknowledgedRevision, setAcknowledged] = useState<number | null>(null)
  const [selected, setSelected] = useState('section-accent'), [zoom, setZoom] = useState(0.8), [snapping, setSnapping] = useState(true)
  const [drag, setDrag] = useState<Drag | null>(null), dragRef = useRef<Drag | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false), [checked, setChecked] = useState(false)
  const [status, setStatus] = useState('Sample data · changes are session only'), [busy, setBusy] = useState(false)
  const [highlight, setHighlight] = useState<Diagnostic | null>(null)
  const [offlineReady, setOfflineReady] = useState(false)
  useEffect(() => {
    let active = true
    const ready = () => { if (active) setOfflineReady(true) }
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then(ready)
      navigator.serviceWorker.addEventListener('controllerchange', ready)
    }
    window.addEventListener('forma-offline-ready', ready)
    return () => { active = false; navigator.serviceWorker?.removeEventListener('controllerchange', ready); window.removeEventListener('forma-offline-ready', ready) }
  }, [])
  const resolved = useMemo(() => resolveDocument(fixture, measurer), [fixture, measurer])
  const critical = resolved.diagnostics.filter(d => d.severity === 'critical')
  const errors = resolved.diagnostics.filter(d => d.severity === 'error')
  const decoration = fixture.decorations.find(d => d.id === selected)
  const commit = (next: Fixture) => {
    setPast(p => [...p.slice(-29), fixture]); setFuture([]); setFixture(next)
    setRevision(r => r + 1); setAcknowledged(null); setHighlight(null); setStatus('Changed · session only')
  }
  const changePosition = (axis: 'x' | 'y', value: number) => {
    if (!Number.isFinite(value) || !decoration || value < -1000 || value > 1000) return
    commit({ ...fixture, decorations: fixture.decorations.map(d => d.id === selected ? { ...d, [axis]: value } : d) })
  }
  const history = (undo: boolean) => {
    const source = undo ? past : future, next = source.at(-1)
    if (!next) return
    if (undo) { setPast(source.slice(0, -1)); setFuture(f => [...f, fixture]) }
    else { setFuture(source.slice(0, -1)); setPast(p => [...p, fixture]) }
    setFixture(next); setRevision(r => r + 1); setAcknowledged(null); setHighlight(null)
  }
  const reorder = (index: number, delta: number) => {
    const order = [...fixture.sectionOrder], target = index + delta
    if (target < 0 || target >= order.length) return
    ;[order[index], order[target]] = [order[target]!, order[index]!]
    if (order.indexOf('payment') < order.indexOf('items')) { setStatus('Payment must remain after items and totals.'); return }
    commit({ ...fixture, sectionOrder: order })
  }
  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, page: ResolvedPage, box: Box, id: string) => {
    if (event.button !== 0) return
    event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId)
    setSelected(id)
    const next = { id, pageIndex: page.index, startX: event.clientX, startY: event.clientY, initial: box, box, guides: [] }
    dragRef.current = next; setDrag(next)
  }
  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>, page: ResolvedPage) => {
    const current = dragRef.current
    if (!current) return
    const pageElement = event.currentTarget.closest('.paper')!
    const pxPerMm = pageElement.getBoundingClientRect().width / 210
    const box = { ...current.initial, x: current.initial.x + (event.clientX - current.startX) / pxPerMm, y: current.initial.y + (event.clientY - current.startY) / pxPerMm }
    const result = snap(box, targetsForPage(page, current.id), pxPerMm, !snapping || event.altKey)
    const next = { ...current, box: result.box, guides: result.guides }
    dragRef.current = next; setDrag(next)
  }
  const endDrag = () => {
    const current = dragRef.current
    if (current && (current.box.x !== current.initial.x || current.box.y !== current.initial.y)) commit({ ...fixture, decorations: fixture.decorations.map(d => d.id === current.id ? { ...d, x: d.x + current.box.x - current.initial.x, y: d.y + current.box.y - current.initial.y } : d) })
    dragRef.current = null; setDrag(null)
  }
  const download = async () => {
    if (errors.length) { setStatus('Resolve rendering errors before export.'); return }
    if (!canExport(resolved, { revision, acknowledgedRevision })) { setChecked(false); setReviewOpen(true); return }
    setBusy(true)
    try {
      const { exportPdf } = await import('../document/pdf')
      const bytes = await exportPdf(resolved, fontBytes, { revision, acknowledgedRevision })
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
      const a = document.createElement('a'); a.href = url; a.download = `forma-${fixture.id}.pdf`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      setStatus(`PDF exported · ${resolved.pages.length} pages · ${(bytes.length / 1024).toFixed(1)} KB`)
    } catch (error) { setStatus(`Export failed: ${error instanceof Error ? error.message : String(error)}`) }
    finally { setBusy(false) }
  }
  const focusWarning = (warning: Diagnostic) => {
    setSelected(warning.sourceId); setHighlight(warning)
    const target = document.getElementById(`page-${warning.pageIndex ?? 0}`)
    target?.scrollIntoView({ block: 'center', behavior: 'instant' }); target?.focus({ preventScroll: true })
  }
  return <MotionConfig reducedMotion="user"><div className="rendering-harness">
    <header className="app-header"><a className="wordmark" href="#main">forma<span> / rendering lab</span></a><div className="header-actions"><span className="milestone">MILESTONE 00</span><Button variant="outline" size="icon" aria-label="Undo" disabled={!past.length} onClick={() => history(true)}><Undo2 size={16} aria-hidden="true"/></Button><Button variant="outline" size="icon" aria-label="Redo" disabled={!future.length} onClick={() => history(false)}><Redo2 size={16} aria-hidden="true"/></Button><Button id="export-pdf" onClick={() => void download()} disabled={busy || !!errors.length || !!drag}><Download size={16} aria-hidden="true"/>{busy ? 'Exporting…' : 'Export PDF'}</Button></div></header>
    <div id="main" className="workspace">
      <aside className="sidebar left-sidebar" aria-label="Document controls">
        <div className="eyebrow">DOCUMENT EXPERIMENT</div><h1>One layout.<br/>Every page.</h1><p className="intro">A small proof of precise, local invoice rendering.</p>
        <label className="field-label" htmlFor="fixture">Test fixture</label><select id="fixture" value={fixture.id} onChange={e => { setSelected('section-accent'); commit(getFixture(e.target.value)) }}>{fixtures.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
        <div className="fixture-meta"><span>A4 · 210 × 297 mm</span><span>{fixture.items.length} items</span></div>
        <div className="panel-heading"><Layers3 size={15} aria-hidden="true"/><h2>Flow sections</h2></div><p className="hint">Totals stay with items. Move a section and its decoration follows.</p>
        <ol className="section-list">{fixture.sectionOrder.map((id, i) => <li key={id}><span className="section-index">0{i + 1}</span><span className="capitalize">{id === 'items' ? 'Items + totals' : id}</span><div className="ml-auto flex"><Button variant="ghost" size="icon" aria-label={`Move ${id} up`} disabled={i === 0 || (id === 'payment' && fixture.sectionOrder[i - 1] === 'items')} onClick={() => reorder(i, -1)}><ArrowUp size={14} aria-hidden="true"/></Button><Button variant="ghost" size="icon" aria-label={`Move ${id} down`} disabled={i === 3 || (id === 'items' && fixture.sectionOrder[i + 1] === 'payment')} onClick={() => reorder(i, 1)}><ArrowDown size={14} aria-hidden="true"/></Button></div></li>)}</ol>
        <div className="panel-heading"><MousePointer2 size={15} aria-hidden="true"/><h2>Anchored elements</h2></div><div className="element-list" role="group" aria-label="Anchored element selection">{fixture.decorations.map(d => <button key={d.id} aria-pressed={selected === d.id} className={selected === d.id ? 'element selected' : 'element'} onClick={() => setSelected(d.id)}><span className="swatch"/><span>{d.label}<small>{d.anchor.kind === 'page' ? `Page · ${d.anchor.scope}` : `Section · ${d.anchor.sectionId}`}</small></span></button>)}</div>
        <Button className="mt-5 w-full" variant="outline" onClick={() => commit(getFixture(fixture.id))}><RotateCcw size={14} aria-hidden="true"/>Reset fixture</Button>
        <p className="local-note">Sample data only. No upload. No account.<br/>This spike does not save edits on reload.</p>
      </aside>
      <section className="canvas-area" aria-label="Invoice preview"><div className="canvas-toolbar"><div><span className="status-dot"/>Resolved preview <span className="page-count">{resolved.pages.length} {resolved.pages.length === 1 ? 'page' : 'pages'}</span></div><label>Zoom <select aria-label="Zoom" value={zoom} onChange={e => setZoom(Number(e.target.value))}><option value="0.6">60%</option><option value="0.8">80%</option><option value="1">100%</option></select></label></div>
        <div className="pages">{resolved.pages.map(page => <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} className="page-wrap" key={`${fixture.id}-${page.index}`}><div className="page-caption">PAGE {String(page.index + 1).padStart(2, '0')}<span>A4 / PORTRAIT</span></div><div className="paper" tabIndex={-1} id={`page-${page.index}`} style={{ width: `${210 * 3.7795275591 * zoom}px` }}>
          <ResolvedPageSvg page={page} shapeBox={p => drag?.id === p.sourceId && drag.pageIndex === page.index ? drag.box : p}>
            {highlight?.pageIndex === page.index && highlight.region && <rect {...highlight.region} fill="none" stroke="#be5935" strokeWidth="0.7" strokeDasharray="2 1"/>}
            {drag?.pageIndex === page.index && drag.guides.map(g => <line key={`${g.axis}-${g.id}`} x1={g.axis === 'x' ? g.value : 0} x2={g.axis === 'x' ? g.value : 210} y1={g.axis === 'y' ? g.value : 0} y2={g.axis === 'y' ? g.value : 297} stroke="#527d9d" strokeWidth="0.35"/>)}
          </ResolvedPageSvg>
          {page.primitives.filter(p => p.kind === 'shape' && p.decoration).map(p => { const b = drag?.id === p.sourceId && drag.pageIndex === page.index ? drag.box : p; return <button key={p.id} aria-label={`Move ${fixture.decorations.find(d => d.id === p.sourceId)?.label ?? p.sourceId} on page ${page.index + 1}`} className={`decoration-hit ${selected === p.sourceId ? 'active' : ''}`} style={{ left: `${b.x / 210 * 100}%`, top: `${b.y / 297 * 100}%`, width: `${b.width / 210 * 100}%`, height: `${b.height / 297 * 100}%` }} onFocus={() => setSelected(p.sourceId)} onPointerDown={e => startDrag(e, page, p, p.sourceId)} onPointerMove={e => moveDrag(e, page)} onPointerUp={endDrag} onPointerCancel={() => { dragRef.current = null; setDrag(null) }} onKeyDown={e => { if (e.key === 'Escape') { dragRef.current = null; setDrag(null); return } const delta = e.shiftKey ? 5 : 1; const axis = ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 'x' : ['ArrowUp', 'ArrowDown'].includes(e.key) ? 'y' : null; if (axis && decoration) { e.preventDefault(); changePosition(axis, decoration[axis] + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -delta : delta)) } }}/>} )}
        </div></motion.div>)}{!resolved.pages.length && <p role="alert">Document validation failed. Review the diagnostics.</p>}</div>
      </section>
      <aside className="sidebar right-sidebar" aria-label="Properties and diagnostics"><div className="panel-heading"><SlidersHorizontal size={15} aria-hidden="true"/><h2>Element properties</h2></div>{decoration ? <><h3>{decoration.label}</h3><p className="hint">{decoration.anchor.kind === 'page' ? `${decoration.anchor.scope === 'all' ? 'Every page' : 'First page'} · ${decoration.anchor.referenceBox} coordinates` : `Follows ${decoration.anchor.sectionId} · first fragment`}</p><div className="position-fields">{(['x', 'y'] as const).map(axis => <label key={axis}>{axis.toUpperCase()} <span>mm</span><input aria-label={`${axis.toUpperCase()} position`} type="number" min="-1000" max="1000" step="1" value={Number(decoration[axis].toFixed(2))} onChange={e => { if (e.target.value !== '') changePosition(axis, Number(e.target.value)) }}/></label>)}</div><p className="hint">Drag on the page or use arrow keys to move 1 mm. Shift moves 5 mm.</p></> : <p className="hint">Select an anchored element.</p>}
        <label className="check-row"><input type="checkbox" checked={snapping} onChange={e => setSnapping(e.target.checked)}/>Smart snapping <span>7 px</span></label><p className="hint">Hold Alt / Option to bypass during drag.</p>
        <div className="review-heading"><h2>Layout review</h2><span>{resolved.diagnostics.length}</span></div><p className="hint">Geometry flags risk. Review the printed result before sending.</p>
        {acknowledgedRevision === revision && !!critical.length && <p className="acknowledged" role="status"><Check size={15} aria-hidden="true"/>Critical warnings acknowledged</p>}
        {resolved.diagnostics.length ? <ul className="warning-list">{resolved.diagnostics.map((d, i) => <li key={`${d.code}-${i}`}><button className={`warning ${d.severity}`} onClick={() => focusWarning(d)}><span className="warning-title"><TriangleAlert size={13} aria-hidden="true"/>{d.severity} {d.pageIndex !== undefined && <span>· p{d.pageIndex + 1}</span>}</span><strong>{d.code.replaceAll('_', ' ')}</strong><span>{d.message}</span></button></li>)}</ul> : <div className="clear-state"><Check size={18} aria-hidden="true"/><span>No layout issues detected</span></div>}
      </aside>
    </div><footer className="app-footer"><span role="status" aria-live="polite">{status}</span><span>{offlineReady ? "OFFLINE READY" : "OFFLINE CACHE PENDING"} · VECTOR PDF</span></footer>
    <AlertDialog open={reviewOpen} onOpenChange={setReviewOpen}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); document.getElementById('export-pdf')?.focus() }}><AlertDialogTitle className="text-lg font-semibold">Review critical overlaps</AlertDialogTitle><AlertDialogDescription className="mt-3 text-sm text-muted-foreground">{critical.length} critical warning(s) may obscure financial or payment information. Confirm that you have reviewed the highlighted regions. Any document edit clears this acknowledgement.</AlertDialogDescription><label className="check-row my-5"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}/>I reviewed the critical warnings</label><div className="flex justify-end gap-2"><AlertDialogCancel asChild><Button variant="outline">Cancel</Button></AlertDialogCancel><AlertDialogAction asChild><Button disabled={!checked} onClick={() => { setAcknowledged(revision); setStatus('Review confirmed for this revision. Select Export PDF to download.') }}>Confirm review</Button></AlertDialogAction></div></AlertDialogContent></AlertDialog>
  </div></MotionConfig>
}
