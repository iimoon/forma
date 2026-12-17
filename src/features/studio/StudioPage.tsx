import {LoadingState} from '../../components/LoadingState'
import {useMobileEditor} from './mobile-editor'
import {WorkspaceViewControls} from './WorkspaceViewControls'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import fontUrl from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import { createTextMeasurer } from '../../document/text'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '../../components/ui/alert-dialog'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import { starterDesign } from '../../domain/template/snapshots'
import type { StarterDesignId } from '../../domain/template/defaults'
import { STARTER_TEMPLATES, LEGACY_STARTER_TEMPLATES, starterId } from '../../domain/template/starter-catalog'
import type { DesignSnapshotV2, TemplateRecord } from '../../domain/template/model'
import type { DesignCommand } from '../../domain/template/commands'
import {markImmediatePreview} from '../../editor/preview-priority'
import { DesignHistory } from '../../editor/design-history'
import type { TemplateSession } from '../../application/templates/template-session'
import { useTemplateSession } from './use-template-session'
import { DesignInspector } from './DesignInspector'
import { StudioCanvas } from './StudioCanvas'
import { SaveTemplateDialog } from './SaveTemplateDialog'
import './studio.css'

const ExportTemplateDialog = lazy(() => import('../templates/TemplateFileDialogs').then(module => ({ default: module.ExportTemplateDialog })))

const response = await fetch(fontUrl)
if (!response.ok) throw new Error('The bundled invoice font could not load.')
const measurer = createTextMeasurer(new Uint8Array(await response.arrayBuffer()))
const statusLabels = { editing: 'Unsaved changes', saving: 'Saving…', saved: 'Saved locally', failed: 'Save failed', conflict: 'Conflict — saving paused' }

function Studio({ session, repository }: { session: TemplateSession; repository: LocalTemplateRepository }) {
  const mobile=useMobileEditor()
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot), navigate = useNavigate()
  const [history] = useState(() => new DesignHistory()), [resetKey, setResetKey] = useState(0), [inspectorEpoch, setInspectorEpoch] = useState(0)
  const [gestureActive,setGestureActive]=useState(false)
  const [pending, setPending] = useState(false), [error, setError] = useState(''), [view, setView] = useState('design')
  const [reload, setReload] = useState(false), [recovery, setRecovery] = useState<DesignSnapshotV2 | null>(null), [copy, setCopy] = useState<DesignSnapshotV2 | null>(null)
  const [share, setShare] = useState<{ template: TemplateRecord; invoker: HTMLElement } | null>(null)
  const dialogFocus = useRef<HTMLElement | null>(null), navigationFocus = useRef<HTMLElement | null>(null)
  const blocker = useBlocker(() => { if (!session.getSnapshot().dirty && !pending && !gestureActive) return false; navigationFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; return true })
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (session.getSnapshot().dirty || pending || gestureActive) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', handler); return () => window.removeEventListener('beforeunload', handler)
  }, [session, pending, gestureActive])
  useEffect(() => {
    if (blocker.state !== 'blocked' || pending || gestureActive) return
    let active = true
    void session.flush().then(saved => { if (active && saved) blocker.proceed() })
    return () => { active = false }
  }, [blocker, session, pending, gestureActive])
  const command = (value: DesignCommand, label: string, group?: string) => {
    if(session.getSnapshot().save.status==='conflict') return false
    try {
      const before = session.getSnapshot().template.design, next = history.apply(before, value, label, group)
      if (JSON.stringify(before) !== JSON.stringify(next)) session.edit(template => ({ ...template, design: next }))
      setError(''); return true
    } catch (error) { setError(error instanceof z.ZodError ? error.issues[0]?.message ?? 'Invalid design value.' : error instanceof Error ? error.message : 'This change could not be applied.'); return false }
  }
  const travel = (undo: boolean) => {
    if (pending || snapshot.save.status === 'conflict') return
    const next = undo ? history.undo() : history.redo()
    if (next) { markImmediatePreview(next); session.edit(template => ({ ...template, design: next })); setResetKey(value => value + 1); setError('') }
  }
  const restore = async (invoker: HTMLElement) => {
    dialogFocus.current = invoker
    const result = await repository.getRecovery(snapshot.template.id)
    if (result.status === 'found') setRecovery(result.checkpoint.template.design)
    else setError(result.status === 'failed' ? result.failure.message : 'No previous committed design is available yet.')
  }
  const openInvoiceFromTemplate = async () => {
    if (pending) return
    if (!await session.flush()) { setError('Save this template and resolve any storage conflict before using it.'); return }
    const current = session.getSnapshot().template
    await navigate(`/app/invoices/new?template=${current.id}&revision=${current.revision}`)
  }
  const exportTemplate = async (invoker: HTMLElement) => {
    if (pending || gestureActive) return
    if (!await session.flush() || session.getSnapshot().dirty) { setError('Save this template before exporting it.'); return }
    setError(''); setShare({ template: session.getSnapshot().template, invoker })
  }
  return <div className="template-studio" data-view={view}>
    <header className="studio-toolbar"><div><Link className="text-link" to="/app/templates">Templates</Link><h1 className="studio-heading">Template Studio</h1>{!mobile&&<label className="studio-title">Template name<input value={snapshot.template.name} maxLength={100} onChange={event => { if (event.target.value.trim()) session.edit(template => ({ ...template, name: event.target.value })) }}/></label>}</div>
      <div className="studio-toolbar-actions"><WorkspaceViewControls/><span role="status" className="studio-save-status" data-state={pending || gestureActive ? 'editing' : snapshot.save.status}>{gestureActive ? (mobile ? 'Editing…' : 'Positioning element…') : pending ? 'Unapplied property value' : statusLabels[snapshot.save.status]}</span><Button variant="outline" disabled={gestureActive || pending || snapshot.save.status === 'conflict' || snapshot.save.status === 'saving'} onClick={() => void session.retry()}>Save now</Button><Button variant="outline" disabled={gestureActive || pending} onClick={() => setCopy(structuredClone(snapshot.template.design))}>Save as template</Button><Button disabled={gestureActive || pending || ['failed', 'conflict'].includes(snapshot.save.status)} onClick={() => void openInvoiceFromTemplate()}>Use for invoice</Button></div>
    </header>
    {error && <p className="studio-notice field-error" role="alert">{error}</p>}
    {snapshot.save.status === 'failed' && <div className="studio-notice" role="alert"><h2>Your changes haven’t been saved.</h2><p>{snapshot.save.failure.message} Keep this page open; your edits are still here.</p><Button variant="outline" onClick={() => void session.retry()}>Retry saving</Button></div>}
    {snapshot.save.status === 'conflict' && <div className="studio-notice" role="alert"><h2>{snapshot.save.actualRevision === null ? 'This template was removed in another tab.' : 'This template changed in another tab.'}</h2><p>Saving is paused. Your local design will not overwrite the saved version.</p>{snapshot.save.actualRevision !== null && <Button variant="outline" onClick={event => { dialogFocus.current = event.currentTarget; setReload(true) }}>Load saved version</Button>}</div>}
    <div className="studio-view-switch" role="group" aria-label="Studio view"><Button variant={view === 'design' ? 'secondary' : 'ghost'} aria-pressed={view === 'design'} onClick={() => setView('design')}>Design</Button><Button variant={view === 'preview' ? 'secondary' : 'ghost'} aria-pressed={view === 'preview'} disabled={pending} onClick={() => setView('preview')}>Preview</Button></div>
    <DesignInspector designActions={mobile?<details className="mobile-template-actions" open><summary>Template actions</summary><label className="studio-title">Template name<input value={snapshot.template.name} maxLength={100} onChange={event => { if (event.target.value.trim()) session.edit(template => ({ ...template, name: event.target.value })) }}/></label><div className="action-row"><Button disabled={gestureActive||pending||snapshot.save.status==='conflict'} onClick={()=>void session.retry()}>Save now</Button><Button disabled={gestureActive||pending} onClick={()=>setCopy(structuredClone(snapshot.template.design))}>Save as template</Button><Button disabled={gestureActive||pending||['failed','conflict'].includes(snapshot.save.status)} onClick={()=>void openInvoiceFromTemplate()}>Use for invoice</Button><Button disabled={gestureActive||pending||['failed','conflict'].includes(snapshot.save.status)} onClick={event=>void exportTemplate(event.currentTarget)}>Export template</Button><Button disabled={gestureActive||pending||snapshot.save.status==='conflict'} onClick={event=>void restore(event.currentTarget)}>Previous committed design</Button></div></details>:undefined} readOnly={view==='preview'} templateContext onGestureChange={setGestureActive} disabled={snapshot.save.status==='conflict'} key={inspectorEpoch} design={snapshot.template.design} command={command} undo={() => travel(true)} redo={() => travel(false)} canUndo={history.canUndo && snapshot.save.status !== 'conflict'} canRedo={history.canRedo && snapshot.save.status !== 'conflict'} endGroup={() => history.endGroup()} resetKey={resetKey} onPendingChange={setPending} canvas={<StudioCanvas design={snapshot.template.design} measurer={measurer}/>}/>
    <footer className="studio-footer"><p>Saved in this browser. Invoices keep their own independent design.</p><div className="action-row"><Button variant="link" disabled={gestureActive || pending || ['failed', 'conflict'].includes(snapshot.save.status)} onClick={event => void exportTemplate(event.currentTarget)}>Export template</Button><Button variant="link" disabled={gestureActive || pending || snapshot.save.status === 'conflict'} onClick={event => void restore(event.currentTarget)}>Previous committed design</Button></div></footer>
    {copy && <SaveTemplateDialog design={copy} close={() => setCopy(null)}/>}
    {share && <Suspense fallback={<LoadingState kind="notice" label="Opening export review…"/>}><ExportTemplateDialog template={share.template} returnFocus={share.invoker} close={() => setShare(null)}/></Suspense>}
    <AlertDialog open={blocker.state === 'blocked'} onOpenChange={open => { if (!open && blocker.state === 'blocked') blocker.reset() }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); if (navigationFocus.current?.isConnected) navigationFocus.current.focus() }}><AlertDialogTitle>Keep your template changes?</AlertDialogTitle><AlertDialogDescription>Correct unapplied values or save before leaving. Your committed template remains safe if you explicitly leave without saving.</AlertDialogDescription><div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Stay here</Button></AlertDialogCancel><Button disabled={gestureActive || pending || ['failed', 'conflict'].includes(snapshot.save.status)} onClick={() => void session.flush().then(saved => { if (saved && blocker.state === 'blocked') blocker.proceed() })}>Save and leave</Button><AlertDialogAction asChild><Button variant="ghost" onClick={() => { if (blocker.state === 'blocked') blocker.proceed() }}>Leave without saving</Button></AlertDialogAction></div></AlertDialogContent></AlertDialog>
    <AlertDialog open={reload} onOpenChange={setReload}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); (dialogFocus.current?.isConnected ? dialogFocus.current : document.querySelector<HTMLButtonElement>('.studio-toolbar-actions button'))?.focus() }}><AlertDialogTitle>Load the saved version?</AlertDialogTitle><AlertDialogDescription>Unsaved local changes and design history will be replaced. Other invoices are not affected.</AlertDialogDescription><div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep local edits</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => void session.reload().then(loaded => { if (loaded) { history.clear(); setResetKey(value => value + 1); setInspectorEpoch(value => value + 1); setPending(false) } })}>Load saved version</Button></AlertDialogAction></div></AlertDialogContent></AlertDialog>
    <AlertDialog open={recovery !== null} onOpenChange={open => { if (!open) setRecovery(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); dialogFocus.current?.focus() }}><AlertDialogTitle>Restore the previous design?</AlertDialogTitle><AlertDialogDescription>This changes only the current template, through a new revision. Undo can restore the current design.</AlertDialogDescription><div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep current design</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => { if (recovery) { command({ kind: 'replace-design', design: recovery }, 'Restore previous design'); setRecovery(null); setResetKey(value => value + 1) } }}>Restore previous design</Button></AlertDialogAction></div></AlertDialogContent></AlertDialog>
  </div>
}

function OpenStudio({ id }: { id: string }) {
  const [attempt, setAttempt] = useState(0), state = useTemplateSession(id, attempt), navigate = useNavigate(), [message, setMessage] = useState('')
  const recoverCopy = async () => {
    const database = new FormaDatabase(), repository = new LocalTemplateRepository(database)
    try {
      const previous = await repository.getRecovery(id)
      if (previous.status !== 'found') { setMessage(previous.status === 'failed' ? previous.failure.message : 'No valid previous checkpoint is available. Original data retained.'); return }
      const now = new Date().toISOString(), newId = crypto.randomUUID()
      const result = await repository.create({ ...previous.checkpoint.template, id: newId, name: 'Recovered template', revision: 0, createdAt: now, updatedAt: now, design: { ...previous.checkpoint.template.design, id: crypto.randomUUID() } })
      if (result.status === 'committed') await navigate(`/app/templates/${newId}/edit`)
      else setMessage(result.status === 'failed' ? result.failure.message : 'Recovery copy could not be created.')
    } finally { database.close() }
  }
  if (state.status === 'loading') return <LoadingState kind="design" label="Reading your saved template…"/>
  if (state.status === 'ready') return <Studio key={`${id}:${attempt}`} session={state.session} repository={state.repository}/>
  return <section className="studio-opening"><h1>{state.status === 'missing' ? 'This template isn’t here.' : 'Your template couldn’t open.'}</h1><p role="alert">{state.status === 'failed' ? state.failure.message : state.status === 'missing' ? 'It may have been removed or saved in another browser.' : 'Reading the locally saved design…'}</p>{message && <p role="alert">{message}</p>}<div className="action-row"><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Try opening again</Button>{state.status === 'failed' && <Button variant="outline" onClick={() => void recoverCopy()}>Open recovery as a copy</Button>}<Button asChild><Link to="/app/templates">Templates</Link></Button></div></section>
}

function NewStudio() {
  const [params] = useSearchParams(), navigate = useNavigate()
  const initial = starterId(params.get('starter'))
  const [starter, setStarter] = useState<StarterDesignId>(initial), [name, setName] = useState('Untitled template'), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const legacyStarter = LEGACY_STARTER_TEMPLATES.find(item => item.id === starter)
  const create = async () => {
    if (busy || !name.trim()) return
    setBusy(true); setError('')
    const database = new FormaDatabase(), id = crypto.randomUUID(), now = new Date().toISOString()
    try {
      const result = await new LocalTemplateRepository(database).create({ schemaVersion: 1, id, name, revision: 0, createdAt: now, updatedAt: now, design: starterDesign(starter, crypto.randomUUID()) })
      if (result.status === 'committed') await navigate(`/app/templates/${id}/edit`, { replace: true })
      else setError(result.status === 'failed' ? result.failure.message : 'This template could not be created safely.')
    } finally { database.close(); setBusy(false) }
  }
  return <section className="studio-opening"><Link className="text-link" to="/app/templates">Templates</Link><h1>A design of your own.</h1><p>Start with a tested design or a blank page. Changes stay local, and invoices keep independent copies.</p><label className="studio-field">Template name<input value={name} maxLength={100} onChange={event => setName(event.target.value)}/></label><label className="studio-field">Starting design<select value={starter} onChange={event => setStarter(starterId(event.target.value))}>{legacyStarter && <option value={legacyStarter.id}>{legacyStarter.name} (legacy)</option>}{STARTER_TEMPLATES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="blank">Blank</option></select></label>{error && <p role="alert" className="field-error">{error}</p>}<Button disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? 'Creating template…' : 'Create local template'}</Button></section>
}

export function Component() { const { id } = useParams(); return id ? <OpenStudio key={id} id={id}/> : <NewStudio/> }
