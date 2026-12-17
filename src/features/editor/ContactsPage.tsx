import {LoadingState} from '../../components/LoadingState'
import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { ArrowLeft, Plus, RefreshCw, Save } from 'lucide-react'
import { savedPartySchema, type SavedParty } from '../../domain/invoice/parties'
import { CURRENCIES, currencySchema } from '../../domain/invoice/financials'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalPartyRepository } from '../../services/persistence/party-repository'
import './invoice-editor.css'
import './business.css'
import './contacts.css'

function emptyParty(): SavedParty {
  const now = new Date().toISOString()
  return { schemaVersion: 1, id: crypto.randomUUID(), revision: 0, kind: 'business', details: { name: '', address: '', email: '' },
    paymentInstructions: '', currency: 'USD', archived: false, createdAt: now, updatedAt: now }
}
export function Component() {
  const [record, setRecord] = useState(emptyParty), [records, setRecords] = useState<SavedParty[]>([])
  const [attempt, setAttempt] = useState(0), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [defaultId, setDefaultId] = useState('')
  const [original, setOriginal] = useState(() => JSON.stringify(record)), [pending, setPending] = useState<SavedParty | null>(null)
  const [loaded, setLoaded] = useState(false), [error, setError] = useState(''), [attempted, setAttempted] = useState(false)
  const invoker = useRef<HTMLElement | null>(null), saving = useRef(false), form = useRef<HTMLFormElement>(null)
  const dirty = JSON.stringify(record) !== original
  const blocker = useBlocker(() => {
    if (!dirty && !busy) return false
    invoker.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return true
  })
  useEffect(() => { if (blocker.state === 'blocked' && !dirty && !busy) blocker.proceed() }, [blocker, dirty, busy])
  const validation = savedPartySchema.safeParse(record)
  const fieldError = (key: string) => attempted && !validation.success ? validation.error.issues.find(issue => issue.path.join('.') === `details.${key}`)?.message : undefined
  function adopt(next: SavedParty) { setRecord(next); setOriginal(JSON.stringify(next)); setAttempted(false); setError('') }
  function edit(next: SavedParty) { setRecord(next); setMessage('') }
  function replace(next: SavedParty, button: HTMLElement) {
    invoker.current = button
    if (dirty) setPending(next)
    else adopt(next)
  }
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || busy) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])
  useEffect(() => {
    let active = true
    const db = new FormaDatabase(), repo = new LocalPartyRepository(db)
    void Promise.all([repo.list('business'), repo.list('client'), repo.defaultBusiness()]).then(([businesses, clients, preferred]) => {
      if (!active) return
      if (businesses.status === 'failed' || clients.status === 'failed') throw new Error('Contacts could not load. Try again.')
      setRecords([...businesses.records, ...clients.records]); setDefaultId(preferred?.id ?? '')
    }).catch(error => { if (active) setError(error instanceof Error ? error.message : 'Contacts could not load.') }).finally(() => { db.close(); if (active) setLoaded(true) })
    return () => { active = false }
  }, [attempt])
  async function save(next: SavedParty, clearEditor = true) {
    if (saving.current) return
    saving.current = true; setBusy(true); setMessage(''); setError('')
    const db = new FormaDatabase()
    try {
      const parsed = savedPartySchema.safeParse({ ...next, updatedAt: new Date().toISOString() })
      if (!parsed.success) {
        setAttempted(true); setError('Check the highlighted fields.')
        const key = parsed.error.issues[0]?.path.at(-1)
        if (key === 'name' || key === 'email') form.current?.querySelector<HTMLInputElement>(`[name="contact-${key}"]`)?.focus()
        return
      }
      const result = await new LocalPartyRepository(db).save(parsed.data, next.revision)
      if (result.status !== 'committed') { setError(result.status === 'failed' ? result.failure.message : 'This record changed. Preserve your input and reload contacts before saving.'); return }
      if (clearEditor) adopt(emptyParty())
      setAttempt(value => value + 1); setMessage(clearEditor ? 'Saved locally.' : next.archived ? 'Contact archived.' : 'Contact restored.')
    } finally { db.close(); saving.current = false; setBusy(false) }
  }
  return <section className="workspace-page contacts-page"><Link to="/app/invoices" className="text-link contacts-back"><ArrowLeft size={16} aria-hidden="true"/>Invoices</Link><header className="contacts-intro"><h1 className="app-page-title">Business profiles & clients</h1>
    <p>Save details to reuse in new drafts. Existing invoices keep their own details.</p></header>
    <div className="contacts-toolbar"><Button variant="outline" disabled={busy} onClick={event => { replace(emptyParty(), event.currentTarget); setMessage('') }}><Plus size={16} aria-hidden="true"/>New contact</Button><Button variant="ghost" disabled={busy} onClick={() => { setError(''); setAttempt(value => value + 1) }}><RefreshCw size={16} aria-hidden="true"/>Reload contacts</Button></div>
    {error && <p role="alert" className="field-error">{error}</p>}
    {dirty && <p role="status">Unsaved contact changes</p>}
    {message && <p role="status">{message}</p>}
    <div className="contacts-layout"><form ref={form} className="invoice-form contacts-form" onSubmit={event => { event.preventDefault(); void save(record) }}><fieldset className="min-w-0" disabled={busy}>
      <section className="invoice-form-section"><h2>{record.revision ? 'Edit saved contact' : 'New contact'}</h2>
        <label className="studio-field">Contact type<select disabled={record.revision > 0} value={record.kind} onChange={event => edit({ ...record, kind: event.target.value === 'client' ? 'client' : 'business' })}><option value="business">Business profile</option><option value="client">Client</option></select></label>
        {(['name', 'address', 'email'] as const).map(key => <label className={`studio-field contact-field-${key}`} key={key}>{key === 'name' ? 'Contact name' : key === 'address' ? 'Address' : 'Email'}<input name={`contact-${key}`} autoComplete={key === 'name' ? 'organization' : key === 'address' ? 'street-address' : 'email'} spellCheck={key !== 'email'} required={key === 'name'} type={key === 'email' ? 'email' : 'text'} aria-invalid={Boolean(fieldError(key))} aria-describedby={fieldError(key) ? `contact-${key}-error` : undefined} maxLength={key === 'name' ? 200 : key === 'email' ? 254 : 2000} value={record.details[key]} onChange={event => edit({ ...record, details: { ...record.details, [key]: event.target.value } })}/>{fieldError(key) && <span id={`contact-${key}-error`} className="field-error">{fieldError(key)}</span>}</label>)}
        {record.kind === 'business' && <><label className="studio-field">Default currency<select value={record.currency} onChange={event => edit({ ...record, currency: currencySchema.parse(event.target.value) })}>{Object.keys(CURRENCIES).map(code => <option key={code}>{code}</option>)}</select></label>
          <label className="studio-field contact-field-payment">Payment instructions<textarea name="contact-payment" maxLength={20000} value={record.paymentInstructions} onChange={event => edit({ ...record, paymentInstructions: event.target.value })}/></label></>}
        <div className="contacts-save"><span>Only the contact name is required.</span><Button disabled={busy}><Save size={16} aria-hidden="true"/>{busy ? 'Saving contact…' : 'Save contact'}</Button></div>
      </section>
    </fieldset></form>
    <section className="contacts-saved" aria-labelledby="saved-contacts-heading"><h2 id="saved-contacts-heading">Saved contacts{loaded&&<span>{records.length}</span>}</h2>
    {!loaded && <LoadingState label="Reading saved contacts…"/>}
    {loaded&&!error&&!records.length&&<p className="contacts-empty">No saved contacts yet. Add your business details or a client to reuse them in drafts.</p>}
    <ul className="contacts-records">{records.map(party => <li key={party.id}><div className="contact-record-heading"><h3>{party.details.name}</h3><span>{party.kind === 'business' ? 'Business profile' : 'Client'}{party.archived ? ' · Archived' : ''}{defaultId === party.id ? ' · Default' : ''}</span></div><div className="action-row">
      <Button variant="outline" disabled={busy} onClick={event => replace(party, event.currentTarget)}>Edit {party.details.name}</Button>
      <Button variant="ghost" disabled={busy} onClick={() => void save({ ...party, archived: !party.archived }, false)}>{party.archived ? 'Restore' : 'Archive'} {party.details.name}</Button>
      {party.kind === 'business' && !party.archived && <Button variant="ghost" disabled={busy} onClick={async () => {
        const db = new FormaDatabase(); setBusy(true); setMessage('Saving default business…')
        try { await new LocalPartyRepository(db).setDefault(party.id); setAttempt(value => value + 1); setMessage('Default business saved locally.') }
        catch { setMessage('Default could not be saved. Reload contacts and retry.') }
        finally { db.close(); setBusy(false) }
      }}>Use {party.details.name} by default</Button>}
    </div></li>)}</ul></section></div>
    <AlertDialog open={pending !== null || blocker.state === 'blocked'} onOpenChange={open => { if (!open && !busy) { setPending(null); if (blocker.state === 'blocked') blocker.reset() } }}>
      <AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); if (invoker.current?.isConnected) invoker.current.focus() }}>
        <AlertDialogTitle>Discard unsaved contact changes?</AlertDialogTitle>
        <AlertDialogDescription>Your contact input has not been saved. Keep editing to save it, or explicitly discard these changes.</AlertDialogDescription>
        <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Keep editing</Button></AlertDialogCancel>
          <Button disabled={busy} onClick={() => { if (pending) { adopt(pending); setPending(null) } else if (blocker.state === 'blocked') blocker.proceed() }}>Discard changes</Button></div>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}
