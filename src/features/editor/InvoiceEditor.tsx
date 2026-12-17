import {LoadingState} from '../../components/LoadingState'
import {ToolBoundary} from '../../components/ToolBoundary'
import {useMobileEditor} from '../studio/mobile-editor'
import {WorkspaceViewControls} from '../studio/WorkspaceViewControls'
import {CanvasViewport,type CanvasView} from '../studio/CanvasViewport'
import { useEffect, useRef, useState, useSyncExternalStore, useCallback, lazy, Suspense } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { ArrowLeft, Download, FileText, PanelLeft, PenTool, Save } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { CanvasPage as ResolvedPageSvg } from '../studio/CanvasPage'
import { DraftSession } from '../../application/invoices/draft-session'
import { prepareInvoiceExport, readExportRevision } from '../../application/invoices/prepare-export'
import { validateInvoice } from '../../domain/invoice/validation'
import type { InvoiceDraft } from '../../domain/invoice/model'
import type { InvoiceRepository } from '../../domain/invoice/repository'
import type { TextMeasurer } from '../../document/text'
import type { ResolvedDocument } from '../../document/model'
import { InvoiceContentForm } from './InvoiceContentForm'
import { usd } from './format-usd'
import { IssueInvoice } from './IssueInvoice'
import { formatCurrencyMinor } from '../../domain/invoice/financials'
import { useInvoicePreview } from './use-invoice-preview'
const InvoiceDesignPanel=lazy(()=>import('../studio/InvoiceDesignPanel').then(module=>({default:module.InvoiceDesignPanel})))

const labels = { editing: 'Unsaved changes', saving: 'Saving…', saved: 'Saved locally', failed: 'Save failed', conflict: 'Conflict — saving paused' }

export function InvoiceEditor({ session, repository, measurer, fontBytes }: {
  session: DraftSession; repository: InvoiceRepository; measurer: TextMeasurer; fontBytes: Uint8Array
}) {
  const mobile=useMobileEditor()
  const cameraView=useRef<CanvasView|null>(null)
  const previewCameraView=useRef<CanvasView|null>(null)
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const [view, setView] = useState<'content' | 'design' | 'preview'>('content'), [showErrors, setShowErrors] = useState(false)
  const [designOpened, setDesignOpened] = useState(false)
  const [gestureActive,setGestureActive]=useState(false)
  const [pendingDesign, setPendingDesign] = useState(false), [designEpoch, setDesignEpoch] = useState(0)
  const scheduled = useInvoicePreview(snapshot.draft, measurer)
  const [zoom, setZoom] = useState('fit')
  const [previewZoom,setPreviewZoom]=useState('page')
  const activeZoom=view==='preview'?previewZoom:zoom
  const [exporting, setExporting] = useState(false), [exportError, setExportError] = useState('')
  const [review, setReview] = useState<Awaited<ReturnType<typeof prepareInvoiceExport>> | null>(null)
  const [reloadConfirm, setReloadConfirm] = useState(false), [leaving, setLeaving] = useState(false)
  const exportButton = useRef<HTMLButtonElement>(null), reloadButton = useRef<HTMLButtonElement>(null)
  const navigationFocus = useRef<HTMLElement | null>(null), active = useRef(true), busy = useRef(false)
  const blocker = useBlocker(() => {
    if (!session.getSnapshot().dirty && !pendingDesign && !gestureActive) return false
    navigationFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return true
  })
  const validation = scheduled.validation
  const preview: ResolvedDocument | null = scheduled.document
  const issues = validation.ok ? [] : validation.issues
  const errors = preview?.diagnostics.filter(d => d.severity === 'error') ?? []

  useEffect(() => {
    active.current = true
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (session.getSnapshot().dirty || pendingDesign || gestureActive) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => { active.current = false; window.removeEventListener('beforeunload', beforeUnload) }
  }, [session, pendingDesign, gestureActive])

  useEffect(() => {
    if (blocker.state !== 'blocked' || pendingDesign || gestureActive) return
    let cancelled = false
    // Internal navigation flushes pending changes. If storage cannot commit,
    // retain the block and let the user stay or explicitly discard local edits.
    void session.flush().then(saved => { if (saved && !cancelled) blocker.proceed() })
    return () => { cancelled = true }
  }, [blocker, session, pendingDesign, gestureActive])

  const download = async (prepared: Awaited<ReturnType<typeof prepareInvoiceExport>>, acknowledged: boolean) => {
    const before = session.getSnapshot()
    if (before.dirty || before.save.status !== 'saved' || before.draft.revision !== prepared.invoice.revision) throw new Error('The draft changed. Prepare the export again.')
    const { exportPdf } = await import('../../document/pdf')
    const bytes = await exportPdf(prepared.document, fontBytes, { revision: prepared.invoice.revision, acknowledgedRevision: acknowledged ? prepared.invoice.revision : null,
      documentKey: prepared.document.exportKey, acknowledgedDocumentKey: acknowledged ? prepared.document.exportKey : undefined })
    // Do not download an overtaken local/remote revision after asynchronous PDF work.
    await readExportRevision(repository, prepared.invoice.id, prepared.invoice.revision)
    const latest = session.getSnapshot()
    if (!active.current) return
    if (latest.dirty || latest.draft.revision !== prepared.invoice.revision || latest.save.status !== 'saved') {
      await session.checkRemote()
      throw new Error('The draft changed during export. Review the latest version and export again.')
    }
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
    const anchor = document.createElement('a')
    anchor.href = url; anchor.download = `Invoice-${prepared.invoice.invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '-')}.pdf`
    document.body.append(anchor); anchor.click(); anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const exportInvoice = async () => {
    if (busy.current || pendingDesign || gestureActive) return
    busy.current = true; setExporting(true); setExportError(''); setShowErrors(true)
    try {
      if (!await session.flush()) throw new Error('Save this draft and resolve any storage conflict before exporting.')
      const expected = session.getSnapshot()
      const prepared = await prepareInvoiceExport(repository, expected.draft.id, expected.draft.revision, measurer)
      if (!active.current) return
      const current = session.getSnapshot()
      if (current.dirty || current.draft.revision !== expected.draft.revision || current.save.status !== 'saved') throw new Error('The draft changed. Prepare the export again.')
      if (prepared.document.diagnostics.some(d => d.severity === 'critical' || d.requiresAcknowledgement)) setReview(prepared)
      else await download(prepared, false)
    } catch (error) {
      if (active.current) {
        setExportError(error instanceof Error ? error.message : 'PDF export failed. Your draft has been retained.')
        if (!validateInvoice(session.getSnapshot().draft, { conflictingInvoiceNumbers: [] }).ok) {
          setView('content')
          requestAnimationFrame(() => { if (active.current) document.querySelector<HTMLElement>('.invoice-form [aria-invalid="true"]')?.focus() })
        }
        await session.checkRemote()
      }
    }
    finally { busy.current = false; if (active.current) setExporting(false) }
  }

  const acknowledge = async () => {
    if (!review || busy.current) return
    busy.current = true; setExporting(true); setReview(null)
    try { await download(review, true) }
    catch (error) { if (active.current) setExportError(error instanceof Error ? error.message : 'PDF export failed.') }
    finally { busy.current = false; if (active.current) setExporting(false) }
  }

  const leaveAfterSave = async () => {
    setLeaving(true)
    const saved = await session.flush()
    setLeaving(false)
    if (saved && blocker.state === 'blocked') blocker.proceed()
  }

  const updateContent=useCallback((change:(draft:InvoiceDraft)=>InvoiceDraft)=>{
    session.edit(change);setExportError('');setReview(null)
  },[session])

  const documentPreview = <section className="invoice-preview-pane" aria-labelledby="live-preview-heading" tabIndex={0}>
        <div className="invoice-preview-controls"><div className="invoice-preview-heading"><h2 id="live-preview-heading">{view === 'preview' ? 'Document preview' : 'Live preview'}</h2><span>{preview && !errors.length ? `${preview.pages.length} ${preview.pages.length === 1 ? 'page' : 'pages'} · A4` : `A4 · ${snapshot.draft.currency}`}</span></div>
        <label className="invoice-preview-size">Preview size <select value={activeZoom} onChange={event => (view==='preview'?setPreviewZoom:setZoom)(event.target.value)}><option value="fit">Fit width</option><option value="page">Fit page</option><option value="actual">100% — scroll to inspect</option><option value="double">200%</option></select></label></div>
        <p className="invoice-preview-note" role="status">{scheduled.pending ? 'Updating preview…' : snapshot.dirty ? 'Preview of your unsaved edits. Export saves and checks a committed version.' : 'Preview of this draft. Export checks the saved version.'}</p>
        {validation.ok && view !== 'preview' && <p className="invoice-preview-total">Total <strong>{validation.invoice.financial ? formatCurrencyMinor(validation.invoice.totalMinor, validation.invoice.currency) : usd(validation.invoice.totalMinor)}</strong></p>}
        {!preview && <div className="invoice-preview-empty"><FileText size={28} aria-hidden="true"/><h3>Your invoice takes shape here.</h3><p>Complete the required details and add a line item to see your invoice. Incomplete drafts are saved as you work.</p>
          <ul>{issues.slice(0, 5).map((issue, index) => <li key={index}>{issue.path.slice(0, 2).join(' ')}: {issue.message}</li>)}</ul>
          <Button variant="outline" onClick={() => { setShowErrors(true); setView('content') }}>Complete invoice content</Button></div>}
        {errors.length > 0 && <div className="invoice-notice invoice-error" role="alert"><h3>Preview needs attention</h3><ul>{errors.map((error, index) => <li key={index}>{error.message}</li>)}</ul><p>All draft content is retained. Resolve these issues before export.</p></div>}
        {preview && (!errors.length || snapshot.draft.schemaVersion === 2) && <div className="invoice-paper-stack" data-zoom={activeZoom} data-resolve-ms={scheduled.milliseconds.toFixed(1)} data-resolve-count={scheduled.runs} tabIndex={activeZoom === 'actual' || activeZoom === 'double' ? 0 : undefined} role="region" aria-label="Invoice pages" onKeyDown={event=>{
          if(event.target!==event.currentTarget||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return
          // WebKit does not natively arrow-scroll this focused nested region.
          event.preventDefault();event.currentTarget.scrollBy({left:event.key==='ArrowRight'?40:event.key==='ArrowLeft'?-40:0,top:event.key==='ArrowDown'?40:event.key==='ArrowUp'?-40:0})
        }}><CanvasViewport fit={activeZoom} rememberRef={view==='preview'?previewCameraView:cameraView}>{preview.pages.map(page => <figure className="invoice-paper" key={page.index}><ResolvedPageSvg readOnly={view==='preview'} document={preview} flowTopMm={scheduled.flowTop} fontId={preview.fontId} page={page} pages={preview.pages} pending={scheduled.pending}/><figcaption>Page {page.index + 1} of {preview.pages.length}</figcaption></figure>)}</CanvasViewport></div>}
      </section>

  return <div className="invoice-editor" data-view={view}>
    <header className="invoice-toolbar">
      <div><Link to="/app" aria-label="Workspace" className="text-link"><ArrowLeft size={15} aria-hidden="true"/><span className="workspace-label">Workspace</span></Link>
        <h1>{snapshot.draft.invoiceNumber || 'Untitled invoice'}</h1><p>Draft invoice</p></div>
      <div className="invoice-toolbar-actions"><WorkspaceViewControls/><div className="invoice-document-actions"><IssueInvoice session={session} repository={repository} measurer={measurer} fontBytes={fontBytes} disabled={pendingDesign || gestureActive || exporting}/><span role="status" className="invoice-save-status" data-state={pendingDesign || gestureActive ? 'editing' : snapshot.save.status}>{gestureActive ? (mobile ? 'Editing…' : 'Positioning element…') : pendingDesign ? 'Unapplied design value' : labels[snapshot.save.status]}</span>
        <Button className="invoice-save-button" variant="outline" aria-label="Save now" disabled={gestureActive || pendingDesign || snapshot.save.status === 'saving' || snapshot.save.status === 'conflict' || (!snapshot.dirty && snapshot.save.status === 'saved')} onClick={() => void session.retry()}><Save className="invoice-save-icon" size={16} aria-hidden="true"/><span className="invoice-save-label">Save now</span></Button></div>
        <Button ref={exportButton} className="invoice-export-button" aria-label={exporting ? 'Preparing PDF…' : 'Export PDF'} disabled={gestureActive || exporting || pendingDesign || snapshot.save.status === 'failed' || snapshot.save.status === 'conflict'} onClick={() => void exportInvoice()}><Download size={16} aria-hidden="true"/><span className="invoice-export-label">{exporting ? 'Preparing PDF…' : 'Export PDF'}</span></Button>
      </div>
    </header>
    <p className="invoice-local-note">Saved in this browser, on this device. Clearing browser data removes local invoices.</p>
    {pendingDesign && <div className="invoice-notice" role="alert"><p>A design property has an unapplied value. Correct it before leaving or exporting.</p><Button variant="outline" onClick={() => setView('design')}>Review design value</Button></div>}
    {snapshot.save.status === 'failed' && <div className="invoice-notice invoice-error" role="alert"><h2>Your changes haven’t been saved.</h2><p>{snapshot.save.failure.message}</p><p>Keep this page open. Your current edits are still here.</p><Button variant="outline" onClick={() => void session.retry()}>Retry saving</Button></div>}
    {snapshot.save.status === 'conflict' && <div className="invoice-notice invoice-error" role="alert"><h2>{snapshot.save.actualRevision === null ? 'This invoice was removed in another tab.' : 'This invoice changed in another tab.'}</h2>
      <p>Saving is paused. Your local edits remain here and won’t overwrite the saved version.</p>
      {snapshot.save.actualRevision !== null && <Button ref={reloadButton} variant="outline" onClick={() => setReloadConfirm(true)}>Load saved version</Button>}</div>}
    {exportError && <div className="invoice-notice invoice-error" role="alert"><h2>PDF not exported</h2><p>{exportError}</p><Button variant="ghost" onClick={() => { setView('content'); setShowErrors(true); requestAnimationFrame(() => document.querySelector<HTMLElement>('.invoice-form [aria-invalid="true"]')?.focus()) }}>Review content</Button></div>}
    <div className="invoice-view-switch" role="group" aria-label="Editor view">
      <Button variant={view === 'content' ? 'secondary' : 'ghost'} aria-pressed={view === 'content'} disabled={pendingDesign} onClick={() => setView('content')}><PanelLeft size={16} aria-hidden="true"/>Content</Button>
      <Button variant={view === 'design' ? 'secondary' : 'ghost'} aria-pressed={view === 'design'} onClick={() => { setDesignOpened(true); setView('design') }}><PenTool size={16} aria-hidden="true"/>Design</Button>
      <Button variant={view === 'preview' ? 'secondary' : 'ghost'} aria-pressed={view === 'preview'} disabled={pendingDesign} onClick={() => setView('preview')}><FileText size={16} aria-hidden="true"/>Preview</Button>
    </div>
    <div className="invoice-editor-columns">
      <div className="invoice-content-pane" hidden={view !== 'content'}><InvoiceContentForm draft={snapshot.draft} update={updateContent} issues={issues} showErrors={showErrors}/></div>
      <div className="invoice-design-workspace" hidden={view !== 'design'}>{(designOpened || view === 'design') && <ToolBoundary label="Design tools"><Suspense fallback={<LoadingState kind="design" label="Opening design tools…"/>}><InvoiceDesignPanel editContent={kind=>{setView('content');const names={identity:'Invoice number',dates:'Issue date',seller:'Seller name',client:'Client name','items-totals':'Description 1',notes:'Notes',payment:'Payment instructions'};requestAnimationFrame(()=>{const input=document.querySelector<HTMLElement>(`.invoice-form [name="${names[kind]}"]`);input?.scrollIntoView({block:'center'});input?.focus()})}} onGestureChange={setGestureActive} key={designEpoch} session={session} onPendingChange={setPendingDesign} canvas={view === 'design' ? documentPreview : undefined}/></Suspense></ToolBoundary>}</div>
      {view !== 'design' && documentPreview}
    </div>
    <AlertDialog open={blocker.state === 'blocked'} onOpenChange={open => { if (!open && blocker.state === 'blocked') blocker.reset() }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); if (active.current && navigationFocus.current?.isConnected) navigationFocus.current.focus() }}>
      <AlertDialogTitle>Save your changes before leaving?</AlertDialogTitle><AlertDialogDescription>Stay to keep working, or save this draft before continuing. Leaving without saving loses only edits that haven’t been committed.</AlertDialogDescription>
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Stay here</Button></AlertDialogCancel>
        <Button disabled={leaving || pendingDesign || ['failed', 'conflict'].includes(snapshot.save.status)} onClick={() => void leaveAfterSave()}>{leaving ? 'Saving…' : 'Save and leave'}</Button>
        <AlertDialogAction asChild><Button variant="ghost" disabled={leaving} onClick={() => { if (blocker.state === 'blocked') blocker.proceed() }}>Leave without saving</Button></AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
    <AlertDialog open={reloadConfirm} onOpenChange={setReloadConfirm}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); reloadButton.current?.focus() }}><AlertDialogTitle>Load the saved version?</AlertDialogTitle><AlertDialogDescription>Your local version will be replaced with the latest saved draft. Unsaved edits in this tab will be lost.</AlertDialogDescription>
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep local edits</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => void session.reload().then(loaded => { if (loaded) { setDesignEpoch(value => value + 1); setPendingDesign(false) } })}>Load saved version</Button></AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
    <AlertDialog open={review !== null} onOpenChange={open => { if (!open) setReview(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); exportButton.current?.focus() }}>
      <AlertDialogTitle>{review?.document.diagnostics.some(d => d.requiresAcknowledgement) ? 'Review export warnings' : 'Review possible overlaps'}</AlertDialogTitle><AlertDialogDescription>Review layout risks and any populated content hidden by this design before exporting this committed revision.</AlertDialogDescription>
      <ul>{review?.document.diagnostics.filter(d => d.severity === 'critical' || d.requiresAcknowledgement).map((d, index) => <li key={index}>{d.message}</li>)}</ul>
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Back to invoice</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => void acknowledge()}>{review?.document.diagnostics.some(d => d.requiresAcknowledgement) ? 'Export reviewed revision' : 'Export with overlaps'}</Button></AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </div>
}

