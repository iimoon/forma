import {LoadingState} from '../../components/LoadingState'
import { lazy, Suspense, useDeferredValue, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Plus } from 'lucide-react'
import { PageTransition } from '../../components/PageTransition'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import { STARTER_TEMPLATES } from '../../domain/template/starter-catalog'
import type { TemplateRecord } from '../../domain/template/model'
import type { TemplateSummary } from '../../domain/template/repository'
import { TemplatePreview } from './TemplatePreview'
import { useTemplateLibrary } from './use-templates'
import './templates.css'

const ImportTemplateDialog = lazy(() => import('./TemplateFileDialogs').then(module => ({ default: module.ImportTemplateDialog })))
const ExportTemplateDialog = lazy(() => import('./TemplateFileDialogs').then(module => ({ default: module.ExportTemplateDialog })))
const perPage = 12
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
type FileDialog = { mode: 'import'; invoker: HTMLElement } | { mode: 'export'; invoker: HTMLElement; template: TemplateRecord }

export function Component() {
  const navigate = useNavigate()
  const [fileDialog, setFileDialog] = useState<FileDialog | null>(null)
  const [attempt, setAttempt] = useState(0), state = useTemplateLibrary(attempt)
  const [query, setQuery] = useState(''), term = useDeferredValue(query.trim().toLocaleLowerCase())
  const [source, setSource] = useState('all'), [layout, setLayout] = useState('all'), [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)
  const [remove, setRemove] = useState<TemplateSummary | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null), trigger = useRef<HTMLElement | null>(null), deleted = useRef(false)
  const saved = useMemo(() => {
    if (state.status !== 'loaded' || source === 'starter') return []
    return state.templates.filter(item => item.name.toLocaleLowerCase().includes(term) && (layout === 'all' || item.mode === layout))
      .sort((a, b) => (sort === 'name' ? names.compare(a.name, b.name) : b.updatedAt.localeCompare(a.updatedAt)) || a.id.localeCompare(b.id))
  }, [state, source, term, layout, sort])
  const starters = source === 'saved' ? [] : STARTER_TEMPLATES.filter(item =>
    item.name.toLocaleLowerCase().includes(term) && (layout === 'all' || item.mode === layout))
  if (sort === 'name') starters.sort((a, b) => names.compare(a.name, b.name))
  const pages = Math.max(1, Math.ceil(saved.length / perPage)), currentPage = Math.min(page, pages)
  const filtered = Boolean(term || layout !== 'all')
  const pageItems = saved.slice((currentPage - 1) * perPage, currentPage * perPage)
  const deleteTemplate = async () => {
    if (!remove || busy) return
    setBusy(true); setError('')
    const database = new FormaDatabase()
    try {
      const result = await new LocalTemplateRepository(database).delete(remove.id, remove.revision)
      if (result.status === 'deleted') { deleted.current = true; setRemove(null) }
      else setError(result.status === 'failed' ? result.failure.message : 'This template changed or was removed. Cancel and review the refreshed list before deleting.')
    } finally { database.close(); setBusy(false) }
  }
  const openSaved = async (item: TemplateSummary, action: 'export' | 'duplicate', invoker: HTMLElement) => {
    if (busy) return
    setBusy(true); setError('')
    const database = new FormaDatabase(), repository = new LocalTemplateRepository(database)
    try {
      const current = await repository.get(item.id)
      if (current.status !== 'found' || current.template.revision !== item.revision) {
        setError(current.status === 'failed' ? current.failure.message : 'This template changed or was removed. Review the latest library before continuing.')
        return
      }
      if (action === 'export') { setFileDialog({ mode: 'export', invoker, template: current.template }); return }
      const { duplicateTemplateRecord } = await import('../../application/templates/template-interchange')
      const result = await repository.create(duplicateTemplateRecord(current.template))
      if (result.status === 'committed') await navigate('/app/templates/' + result.template.id + '/edit')
      else setError(result.status === 'failed' ? result.failure.message : 'The copy could not be saved. Try duplicating again.')
    } catch {
      setError('The template action could not finish. Try again.')
    } finally { database.close(); setBusy(false) }
  }
  const resetPage = (value: number) => {
    setPage(value)
    heading.current?.focus()
  }
  return <PageTransition className="workspace-page templates-page">
    <div className="page-intro app-page-intro">
      <div><h1 className="app-page-title">Templates</h1><p>Start with a design, or reuse one you’ve made.</p></div>
      <div className="action-row">
        <Button variant="outline" asChild><Link to="/app/invoices/new">Create an invoice</Link></Button>
        <Button variant="outline" onClick={event => setFileDialog({ mode: 'import', invoker: event.currentTarget })}>Import template</Button>
        <Button asChild><Link to="/app/templates/new?starter=blank"><Plus size={16} aria-hidden="true"/>New template</Link></Button>
      </div>
    </div>
    <div className="template-search" role="search" aria-label="Template library">
      <label className="template-query">Search templates<input name="template-search" autoComplete="off" type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(1) }}/></label>
      <label>Source<select name="template-source" value={source} onChange={event => { setSource(event.target.value); setPage(1) }}><option value="all">All templates</option><option value="starter">Starters</option><option value="saved">Saved locally</option></select></label>
      <label>Layout<select name="template-layout" value={layout} onChange={event => { setLayout(event.target.value); setPage(1) }}><option value="all">All layouts</option><option value="flow">Flow</option><option value="freeform">Freeform</option></select></label>
      <label>Sort by<select name="template-sort" value={sort} onChange={event => { setSort(event.target.value); setPage(1) }}><option value="recent">Recently modified</option><option value="name">Name</option></select></label>
    </div>
    {source !== 'saved' && <section aria-labelledby="starter-designs-heading">
      <div className="template-section-heading"><h2 id="starter-designs-heading">Start with a design</h2><p>Previews use sample invoice content.</p></div>
      {starters.length ? <div className="template-gallery">{starters.map(starter => <article className="template-card" key={starter.id}>
        <TemplatePreview source={{ starter: starter.id }}/>
        <div className="template-card-copy"><h3>{starter.name}</h3><p>{starter.description}</p>
          <Button variant="outline" size="sm" asChild><Link to={'/app/templates/new?starter=' + starter.id}>Customize {starter.name}<ArrowUpRight aria-hidden="true" size={14}/></Link></Button>
        </div>
      </article>)}</div> : <p className="template-empty">No starter designs match your search.</p>}
      {!filtered && <Link className="text-link template-blank-link" to="/app/templates/new?starter=blank">Start from Blank</Link>}
    </section>}
    {source !== 'starter' && <section className="saved-templates" aria-labelledby="saved-templates-heading">
      <div className="template-section-heading"><h2 id="saved-templates-heading" tabIndex={-1} ref={heading}>Your templates</h2>{state.status === 'loaded' && <p role="status">{saved.length} {saved.length === 1 ? 'template' : 'templates'} · saved in this browser</p>}</div>
      {state.status === 'loading' && <LoadingState label="Reading saved templates…"/>}
      {state.status === 'failed' && <div className="template-feedback" role="alert"><h3>Templates couldn’t load.</h3><p>{state.failure.message}</p><p>No records were removed or replaced.</p><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Try loading again</Button></div>}
      {error && !remove && <p role="alert" className="field-error">{error}</p>}
      {state.status === 'loaded' && (pageItems.length ? <ul className="template-records">{pageItems.map(template => <li key={template.id}>
        <TemplatePreview key={template.revision} source={{ template: template.id, revision: template.revision }}/>
        <div className="template-record-title"><h3><Link to={'/app/templates/' + template.id + '/edit'}>{template.name}</Link></h3>
          <p>{template.mode === 'flow' ? 'Flow' : 'Freeform'} · Modified {dates.format(new Date(template.updatedAt))}</p></div>
        <div className="action-row">
          <Button size="sm" variant="outline" asChild><Link aria-label={'Edit ' + template.name} to={'/app/templates/' + template.id + '/edit'}>Edit</Link></Button>
          <Button size="sm" variant="outline" asChild><Link aria-label={'Use ' + template.name} to={'/app/invoices/new?template=' + template.id + '&revision=' + template.revision}>Use</Link></Button>
          <Button size="sm" variant="ghost" disabled={busy} aria-label={'Duplicate ' + template.name} onClick={event => void openSaved(template, 'duplicate', event.currentTarget)}>Duplicate</Button>
          <Button size="sm" variant="ghost" aria-disabled={busy} aria-label={'Export ' + template.name} onClick={event => void openSaved(template, 'export', event.currentTarget)}>Export</Button>
          <Button size="sm" variant="ghost" disabled={busy} aria-label={'Delete ' + template.name} onClick={event => { trigger.current = event.currentTarget; deleted.current = false; setError(''); setRemove(template) }}>Delete</Button>
        </div>
      </li>)}</ul> : <div className="template-empty">{filtered ? <h3>No saved templates match your search.</h3> : <><h3>Make your first reusable design.</h3><p>Customize a starter, import a template, or save a design from an invoice.</p></>}</div>)}
      {pages > 1 && <nav className="template-pagination" aria-label="Saved template pages">
        <Button size="sm" variant="outline" disabled={currentPage === 1} onClick={() => resetPage(currentPage - 1)}>Previous</Button>
        <span>Page {currentPage} of {pages}</span>
        <Button size="sm" variant="outline" disabled={currentPage === pages} onClick={() => resetPage(currentPage + 1)}>Next</Button>
      </nav>}
    </section>}
    <AlertDialog open={remove !== null} onOpenChange={open => { if (!open && !busy) setRemove(null) }}>
      <AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); if (deleted.current) heading.current?.focus(); else trigger.current?.focus() }}>
        <AlertDialogTitle>Delete this template permanently?</AlertDialogTitle>
        <AlertDialogDescription>{remove?.name} will be removed with its recovery checkpoint. Existing invoices keep their own designs.</AlertDialogDescription>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Keep template</Button></AlertDialogCancel><Button disabled={busy} onClick={() => void deleteTemplate()}>{busy ? 'Deleting…' : 'Delete permanently'}</Button></div>
      </AlertDialogContent>
    </AlertDialog>
    <div className="template-sample-entry"><Link className="text-link" to="/app/sample-editor" aria-describedby="template-sample-note">Open the sample editor</Link><p id="template-sample-note">Sample data only. Changes aren’t saved and reset when you leave or reload.</p></div>
    {fileDialog && <Suspense fallback={<LoadingState kind="notice" label="Opening template file options…"/>}>
      {fileDialog.mode === 'import' ? <ImportTemplateDialog returnFocus={fileDialog.invoker} close={() => setFileDialog(null)} imported={record => { setFileDialog(null); void navigate('/app/templates/' + record.id + '/edit') }}/>
        : <ExportTemplateDialog template={fileDialog.template} returnFocus={fileDialog.invoker} close={() => setFileDialog(null)}/>}
    </Suspense>}
  </PageTransition>
}
