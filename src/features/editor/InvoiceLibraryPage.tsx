import {LoadingState} from '../../components/LoadingState'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { liveQuery } from 'dexie'
import { FormaDatabase } from '../../services/persistence/database'
import { readStoredInvoice } from '../../services/persistence/stored-invoice'
import { voidSchema, replacementSchema } from '../../services/persistence/issued-repository'
import { workspaceSummary } from '../../application/invoices/workspace-summary'
import { formatCurrencyMinor, CURRENCIES } from '../../domain/invoice/financials'
import { Button } from '../../components/ui/button'
import { useNavigate } from 'react-router-dom'
import { LocalInvoiceRepository } from '../../services/persistence/invoice-repository'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'
import { ChevronLeft, ChevronRight, Copy, Ellipsis, Plus, Search, SlidersHorizontal, Trash2, Users } from 'lucide-react'
import { isCalendarDate } from '../../domain/invoice/validation'
import './invoice-library.css'

type Summary = { id: string; revision: number; number: string; client: string; date: string; updated: string; currency: string; amount: string; status: string; replacement: string }
const dateFormat = new Intl.DateTimeFormat(undefined, { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' })
const statusLabels:Record<string,string> = { draft:'Draft', issued:'Issued', void:'Void' }
function displayDate(value:string) { return isCalendarDate(value) ? dateFormat.format(new Date(`${value}T00:00:00Z`)) : 'Date incomplete' }
function InvoiceRecord({row,busy,expanded,toggle,close,duplicate,remove}:{row:Summary;busy:boolean;expanded:boolean;toggle:(target:HTMLElement)=>void;close:()=>void;duplicate:()=>void;remove:(target:HTMLElement|null)=>void}) {
  const id=useId(), trigger=useRef<HTMLButtonElement>(null)
  const closeAndFocus=()=>{close();trigger.current?.focus({preventScroll:true})}
  return <li className="invoice-record" onBlur={event=>{if(expanded&&!event.currentTarget.contains(event.relatedTarget))close()}} onKeyDown={event=>{if(expanded&&event.key==='Escape'){event.preventDefault();event.stopPropagation();closeAndFocus()}}}>
    <Link className="invoice-record-link" to={`/app/invoices/${row.id}${row.status==='draft'?'/edit':''}`}>
      <div className="invoice-record-heading"><h2>{row.number}</h2><span id={`${id}-status`} className="invoice-record-status" data-status={row.status}>{statusLabels[row.status]}</span></div>
      <div id={id}><p className="invoice-record-client">{row.client}</p><div className="invoice-record-facts">{isCalendarDate(row.date)?<time dateTime={row.date}>{displayDate(row.date)}</time>:<span className="invoice-record-date">Date incomplete</span>}<strong className="invoice-record-amount">{row.amount}</strong></div></div>
    </Link>
    {row.status==='draft'&&<><Button ref={trigger} variant="ghost" size="icon" className="invoice-row-more" aria-label={`Actions for ${row.number}`} aria-expanded={expanded} aria-controls={`${id}-actions`} aria-disabled={busy} onClick={event=>{if(!busy)toggle(event.currentTarget)}}><Ellipsis size={19} aria-hidden="true"/></Button>
      <div className="invoice-record-actions" id={`${id}-actions`} role="group" aria-label={`Actions for ${row.number}`} hidden={!expanded}>
        <Button variant="ghost" disabled={busy} aria-label={`Duplicate ${row.number}`} onClick={()=>{closeAndFocus();duplicate()}}><Copy size={16} aria-hidden="true"/>Duplicate</Button>
        <Button variant="ghost" className="invoice-delete-action" disabled={busy} aria-label={`Delete ${row.number}`} onClick={()=>{closeAndFocus();remove(trigger.current)}}><Trash2 size={16} aria-hidden="true"/>Delete</Button>
      </div></>}
    {row.replacement&&<Link className="invoice-record-original" to={`/app/invoices/${row.replacement}`}>Original invoice</Link>}
  </li>
}

export function Component() {
  const navigate = useNavigate(), [remove, setRemove] = useState<Summary | null>(null), [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Summary[]>([]), [error, setError] = useState(''), [loaded, setLoaded] = useState(false), [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all'), [currency, setCurrency] = useState('all'), [sort, setSort] = useState('updated')
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [page, setPage] = useState(1)
  const [filtersOpen,setFiltersOpen]=useState(false), [actionsFor,setActionsFor]=useState<string|null>(null)
  const filtersId=useId(), activeRow=useRef<HTMLElement|null>(null), returnFocus=useRef<HTMLElement|null>(null), neighbor=useRef<HTMLElement|null>(null), results=useRef<HTMLParagraphElement>(null), searchInput=useRef<HTMLInputElement>(null)
  const activeFilters=Number(status!=='all')+Number(currency!=='all')+Number(!!(from||to))
  const clearFilters=()=>{setQuery('');setStatus('all');setCurrency('all');setFrom('');setTo('');setPage(1);requestAnimationFrame(()=>results.current?.focus())}
  useEffect(()=>{const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!activeRow.current?.contains(event.target))setActionsFor(null)};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)},[])

  useEffect(() => {
    const db = new FormaDatabase()
    const subscription = liveQuery(async () => {
      await db.ready()
      return db.transaction('r', db.invoices, db.issued, db.metadata, db.replacements, async () => {
      const issued = new Map<string, string>(), links = new Map<string, string>()
      for (const id of await db.issued.toCollection().primaryKeys()) issued.set(id, 'issued')
      await db.metadata.where('key').startsWith('void:').each(raw => { const row = voidSchema.parse(raw); issued.set(row.invoiceId, 'void') })
      await db.replacements.each(raw => { const row = replacementSchema.parse(raw); links.set(row.targetId, row.sourceId) })
      const result: Summary[] = []
      let lastId: string | null = null
      for (;;) {
        const batch: unknown[] = lastId === null ? await db.invoices.orderBy('id').limit(100).toArray() : await db.invoices.where('id').above(lastId).limit(100).toArray()
        if (!batch.length) break
        for (const raw of batch) {
        const draft = readStoredInvoice(raw), summary = workspaceSummary(draft)
        lastId = draft.id
        result.push({ id: draft.id, revision: draft.revision, number: summary.number, client: summary.client, date: draft.issueDate, updated: draft.updatedAt,
          currency: draft.currency, amount: summary.totalMinor === null ? 'Incomplete' : formatCurrencyMinor(summary.totalMinor, draft.currency),
          status: issued.get(draft.id) ?? 'draft', replacement: links.get(draft.id) ?? '' })
        }
      }
      return result
      })
    }).subscribe({ next: result => { setRows(result); setLoaded(true); setError('') }, error: () => { setError('Invoices could not load. Preserve local data and retry.'); setLoaded(true) } })
    return () => { subscription.unsubscribe(); db.close() }
  }, [attempt])
  const filtered = useMemo(() => rows.filter(row => `${row.number} ${row.client}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (status === 'all' || row.status === status) && (currency === 'all' || row.currency === currency) && (!from || row.date >= from) && (!to || row.date <= to))
    .sort((a, b) => (sort === 'number' ? a.number.localeCompare(b.number, undefined, { numeric: true }) : sort === 'client' ? a.client.localeCompare(b.client) : sort === 'date' ? b.date.localeCompare(a.date) : b.updated.localeCompare(a.updated)) || a.id.localeCompare(b.id)), [rows, query, status, currency, from, to, sort])
  const pages = Math.max(1, Math.ceil(filtered.length / 20)), current = Math.min(page, pages)
  const changePage=(next:number)=>{setPage(next);setActionsFor(null);requestAnimationFrame(()=>{results.current?.focus({preventScroll:true});results.current?.scrollIntoView({block:'start',behavior:'instant'})})}
  async function mutate(row: Summary, action: 'duplicate' | 'delete') {
    if (busy) return
    setBusy(true); setError('')
    const db = new FormaDatabase(), repo = new LocalInvoiceRepository(db)
    try {
      if (action === 'delete') {
        const result = await repo.delete(row.id, row.revision)
        if (result.status !== 'deleted') throw new Error(result.status === 'failed' ? result.failure.message : 'This invoice changed. Reload and review its latest revision.')
        returnFocus.current=null;neighbor.current=null;setRemove(null)
      } else {
        const read = await repo.get(row.id)
        if (read.status !== 'found' || read.draft.revision !== row.revision) throw new Error('This invoice changed. Reload before duplicating.')
        const now = new Date()
        const result = await repo.duplicate({ sourceId: row.id, expectedRevision: row.revision, id: crypto.randomUUID(),
          itemIds: read.draft.items.map(() => crypto.randomUUID()), timestamp: now.toISOString(), numberingYear: now.getFullYear() })
        if (result.status !== 'committed') throw new Error(result.status === 'failed' ? result.failure.message : 'Duplication conflicted with another change.')
        await navigate(`/app/invoices/${result.draft.id}/edit`)
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Invoice action failed.') }
    finally { db.close(); setBusy(false) }
  }
  return <section className="workspace-page invoice-library-page">
    <div className="page-intro app-page-intro invoice-library-intro"><h1 className="app-page-title">Invoices</h1><Button className="invoice-library-create" asChild><Link to="/app/invoices/new"><Plus size={16} aria-hidden="true"/>New invoice</Link></Button>
      <Link className="invoice-library-contacts text-link" to="/app/contacts"><Users size={16} aria-hidden="true"/>Business profiles & clients</Link></div>
    <div className="invoice-library-toolbar" data-expanded={filtersOpen}>
      <label className="invoice-library-field invoice-library-search">Search invoices<span className="invoice-search-control"><Search size={16} aria-hidden="true"/><input ref={searchInput} type="search" placeholder="Number, client…" autoComplete="off" value={query} onChange={event=>{setQuery(event.target.value);setPage(1)}}/></span></label>
      <Button variant="outline" className="invoice-filter-toggle" aria-label={activeFilters?`Filters (${activeFilters} active)`:'Filters'} aria-expanded={filtersOpen} aria-controls={filtersId} onClick={()=>setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={16} aria-hidden="true"/>Filters{activeFilters>0&&<span className="invoice-filter-count" aria-hidden="true">{activeFilters}</span>}</Button>
      <div id={filtersId} role="region" aria-label="Invoice filters" className="invoice-library-filters" onFocusCapture={()=>setFiltersOpen(true)}>
        <label className="invoice-library-field">Status<select value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}><option value="all">All statuses</option><option value="draft">Drafts</option><option value="issued">Issued</option><option value="void">Void</option></select></label>
        <label className="invoice-library-field">Currency<select value={currency} onChange={event=>{setCurrency(event.target.value);setPage(1)}}><option value="all">All currencies</option>{Object.keys(CURRENCIES).map(code=><option key={code}>{code}</option>)}</select></label>
        <label className="invoice-library-field">Issued from<input type="date" value={from} onChange={event=>{setFrom(event.target.value);setPage(1)}}/></label>
        <label className="invoice-library-field">Issued through<input type="date" value={to} onChange={event=>{setTo(event.target.value);setPage(1)}}/></label>
      </div>
    </div>
    {error?<div role="alert"><p>{error}</p><Button onClick={()=>setAttempt(value=>value+1)}>Retry invoices</Button></div>:!loaded?<LoadingState label="Reading saved invoices…"/>:<>
      <div className="invoice-library-results"><div className="invoice-result-summary"><p ref={results} tabIndex={-1} role="status" aria-describedby={pages>1?`${filtersId}-page`:undefined}>{filtered.length} {filtered.length===1?'invoice':'invoices'}</p>{(activeFilters>0||query.trim())&&<Button variant="ghost" className="invoice-clear-filters" onClick={clearFilters}>Clear filters</Button>}</div>
        <label className="invoice-library-sort">Sort<select aria-label="Sort invoices" value={sort} onChange={event=>setSort(event.target.value)}><option value="updated">Recently modified</option><option value="date">Issue date</option><option value="number">Invoice number</option><option value="client">Client</option></select></label></div>
      <ul className="invoice-library-records">{filtered.slice((current-1)*20,current*20).map(row=><InvoiceRecord key={row.id} row={row} busy={busy} expanded={actionsFor===row.id} close={()=>setActionsFor(null)} toggle={target=>{activeRow.current=target.closest('li');setActionsFor(actionsFor===row.id?null:row.id)}} duplicate={()=>void mutate(row,'duplicate')} remove={target=>{returnFocus.current=target;const item=target?.closest('li');neighbor.current=(item?.nextElementSibling??item?.previousElementSibling)?.querySelector<HTMLElement>('.invoice-record-link')??null;setRemove(row)}}/>)}</ul>
      {!filtered.length&&<p className="invoice-library-empty">{rows.length?'No invoices match these filters.':'No invoices yet. Create a new invoice to get started.'}</p>}
      {pages>1&&<nav aria-label="Invoice pages" className="invoice-library-pagination"><Button variant="ghost" size="icon" aria-label="Previous page" title="Previous page" disabled={current<=1} onClick={()=>changePage(current-1)}><ChevronLeft size={19} aria-hidden="true"/></Button><span id={`${filtersId}-page`} role="status">Page {current} of {pages}</span><Button variant="ghost" size="icon" aria-label="Next page" title="Next page" disabled={current>=pages} onClick={()=>changePage(current+1)}><ChevronRight size={19} aria-hidden="true"/></Button></nav>}
    </>}
    <AlertDialog open={remove!==null} onOpenChange={open=>{if(!busy&&!open)setRemove(null)}}><AlertDialogContent onCloseAutoFocus={event=>{event.preventDefault();if(returnFocus.current?.isConnected)returnFocus.current.focus({preventScroll:true});else if(neighbor.current?.isConnected)neighbor.current.focus();else (results.current??searchInput.current)?.focus()}}><AlertDialogTitle>Delete this draft?</AlertDialogTitle><AlertDialogDescription>{remove?.number} and its recovery checkpoint will be removed. Its number remains reserved.</AlertDialogDescription>{error&&<p role="alert">{error}</p>}<div className="action-row"><AlertDialogCancel asChild><Button disabled={busy} variant="outline">Keep draft</Button></AlertDialogCancel><Button className="invoice-library-delete-confirm" disabled={busy} onClick={()=>{if(remove)void mutate(remove,'delete')}}>Delete draft permanently</Button></div></AlertDialogContent></AlertDialog>
  </section>
}
