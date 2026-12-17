import {LoadingState} from '../../components/LoadingState'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Copy, FileText, PenTool, ShieldCheck, Trash2 } from 'lucide-react'
import { PageTransition } from '../../components/PageTransition'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Card } from '../../components/ui/card'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import type { InvoiceDraft } from '../../domain/invoice/model'
import { workspaceSummary } from '../../application/invoices/workspace-summary'
import { usd } from '../editor/format-usd'
import { formatCurrencyMinor } from '../../domain/invoice/financials'
import { useWorkspace } from './use-workspace'
import { backupReminder, snoozeBackup } from '../backup/backup-reminder'
import './workspace.css'

function InvoiceWorkspace({ retry }: { retry: () => void }) {
  const state = useWorkspace()
  const [reminder, setReminder] = useState(backupReminder)
  const [busy, setBusy] = useState<string | null>(null), [notice, setNotice] = useState(''), [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<InvoiceDraft | null>(null), [deleteError, setDeleteError] = useState('')
  const lock = useRef(false), deletedFocus = useRef(false), deleteTrigger = useRef<HTMLButtonElement | null>(null), heading = useRef<HTMLHeadingElement>(null)

  const duplicate = async (draft: InvoiceDraft, trigger: HTMLButtonElement) => {
    if (state.status !== 'loaded' || lock.current) return
    lock.current = true; setBusy(draft.id); setNotice(''); setError('')
    try {
      const now = new Date(), timestamp = new Date(Math.max(now.getTime(), Date.parse(draft.updatedAt))).toISOString()
      const result = await state.repository.duplicate({ sourceId: draft.id, expectedRevision: draft.revision, id: crypto.randomUUID(),
        itemIds: draft.items.map(() => crypto.randomUUID()), timestamp, numberingYear: now.getFullYear() })
      if (result.status === 'committed') setNotice(`Created independent draft ${result.draft.invoiceNumber}. Open it below to edit the copy.`)
      else setError(result.status === 'failed' ? result.failure.message : 'This invoice changed or was removed. Review the refreshed list before duplicating again.')
    } catch { setError('The copy could not be saved. The original invoice is unchanged. Try again.') }
    finally {
      lock.current = false; setBusy(null)
      requestAnimationFrame(() => { if (trigger.isConnected && document.activeElement === document.body) trigger.focus() })
    }
  }

  const remove = async () => {
    if (state.status !== 'loaded' || !deleteTarget || lock.current) return
    lock.current = true; setBusy(deleteTarget.id); setDeleteError(''); setError(''); setNotice('')
    try {
      const result = await state.repository.delete(deleteTarget.id, deleteTarget.revision)
      if (result.status === 'deleted') { deletedFocus.current = true; setNotice(`Deleted ${workspaceSummary(deleteTarget).number} from this browser.`); setDeleteTarget(null) }
      else setDeleteError(result.status === 'failed' ? result.failure.message : 'This invoice changed or was removed after you opened this confirmation. Cancel and review the refreshed list before trying again.')
    } catch { setDeleteError('Deletion could not finish. Previously committed data has been retained. Try again.') }
    finally { lock.current = false; setBusy(null) }
  }

  return <section className="workspace-invoices" aria-labelledby="recent-invoices-heading">
    <div className="section-heading"><h2 id="recent-invoices-heading" ref={heading} tabIndex={-1}>Recent invoices</h2></div>
    <p className="workspace-recent-note">Up to 20 most recently modified drafts, saved in this browser.</p>
    {state.status === 'loaded' && state.drafts.length > 0 && reminder.due && <p className="workspace-recent-note">
      <Link className="text-link" to="/app/backup">Save a workspace backup</Link> to keep a copy outside this browser.{' '}
      <button type="button" className="text-link" onClick={() => setReminder(snoozeBackup())}>Remind me next week</button>
    </p>}
    <div role="status" className="workspace-action-status">{notice}</div>
    {error && <div className="workspace-storage-error" role="alert"><h3>Action couldn’t finish</h3><p>{error}</p></div>}
    {state.status === 'loading' && <LoadingState label="Opening your saved invoices…"/>}
    {state.status === 'failed' && <div className="workspace-storage-error" role="alert"><h3>{state.failure.code === 'invalid-record' ? 'Some saved data couldn’t be read safely.' : 'Your saved invoices couldn’t open.'}</h3><p>{state.failure.message}</p><p>{state.failure.code === 'invalid-record' ? 'Original records are still here. No data has been removed or replaced, and this is not an empty workspace.' : 'A storage error is not an empty workspace. Your existing records have not been replaced.'}</p><Button variant="outline" onClick={retry}>Retry opening invoices</Button></div>}
    {state.status === 'loaded' && !state.drafts.length && <Card className="empty-invoices workspace-empty"><FileText size={24} strokeWidth={1.5} aria-hidden="true"/><h3>A home for your invoices.</h3><p>Your first draft starts with a client, a few line items, and room for the details. Use New invoice above to begin; it will be saved locally as you work.</p></Card>}
    {state.status === 'loaded' && state.drafts.length > 0 && <ul className="workspace-invoice-list" aria-label="Recent saved invoices">
      {state.drafts.map(draft => {
        const summary = workspaceSummary(draft)
        return <li key={draft.id} className="workspace-invoice-row">
          <div className="workspace-invoice-identity"><h3><Link to={`/app/invoices/${draft.id}/edit`}>{summary.number}</Link></h3><p>{summary.client}</p><Badge>Draft</Badge></div>
          <div className="workspace-invoice-amount"><span>Amount · {draft.currency}</span><strong>{summary.totalMinor === null ? 'Incomplete' : draft.financial ? formatCurrencyMinor(summary.totalMinor, draft.currency) : usd(summary.totalMinor)}</strong>{summary.totalMinor === null && <small>Complete line items to calculate</small>}</div>
          <div className="workspace-invoice-modified"><span>Last modified</span><time dateTime={draft.updatedAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.updatedAt))}</time></div>
          <div className="workspace-invoice-actions"><Button variant="outline" asChild><Link to={`/app/invoices/${draft.id}/edit`} aria-label={`Open ${summary.number}`}>Open<ArrowUpRight size={14} aria-hidden="true"/></Link></Button>
            <Button variant="ghost" disabled={busy !== null} aria-label={`Duplicate ${summary.number}`} onClick={event => void duplicate(draft, event.currentTarget)}><Copy size={15} aria-hidden="true"/>{busy === draft.id ? 'Working…' : 'Duplicate'}</Button>
            <Button variant="ghost" disabled={busy !== null} aria-label={`Delete ${summary.number}`} onClick={event => { deletedFocus.current = false; deleteTrigger.current = event.currentTarget; setDeleteError(''); setDeleteTarget(draft) }}><Trash2 size={15} aria-hidden="true"/>Delete</Button></div>
        </li>
      })}
    </ul>}
    <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open && !lock.current) setDeleteTarget(null) }}>
      <AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); (!deletedFocus.current && deleteTrigger.current?.isConnected ? deleteTrigger.current : heading.current)?.focus() }}>
        <AlertDialogTitle>Delete this invoice permanently?</AlertDialogTitle><AlertDialogDescription>{deleteTarget && `${workspaceSummary(deleteTarget).number} — ${workspaceSummary(deleteTarget).client}. `}This removes the invoice and its recovery checkpoint from this browser. It cannot be undone. Other open tabs cannot restore it with a delayed save.</AlertDialogDescription>
        {deleteError && <p role="alert" className="workspace-delete-error">{deleteError}</p>}
        <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy !== null}>Keep invoice</Button></AlertDialogCancel><Button className="workspace-delete-confirm" disabled={busy !== null || state.status !== 'loaded'} onClick={() => void remove()}>{busy !== null ? 'Deleting…' : 'Delete permanently'}</Button></div>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}

export function Component() {
  const [attempt, setAttempt] = useState(0)
  return <PageTransition className="workspace-page">
    <div className="page-intro app-page-intro workspace-management-intro"><div><h1 className="app-page-title">Workspace</h1><p>Create an invoice, or pick up where you left off. Your drafts stay on this device.</p></div><Button asChild><Link to="/app/invoices/new">New invoice<ArrowUpRight size={16} aria-hidden="true"/></Link></Button></div>
    <aside className="workspace-sample-entry"><Button variant="link" asChild><Link to="/app/sample-editor" aria-describedby="workspace-session-note">Open the sample editor</Link></Button><p id="workspace-session-note">Sample data only. Changes aren’t saved and reset when you leave or reload.</p></aside>
    <div className="workspace-cards workspace-management-layout"><InvoiceWorkspace key={attempt} retry={() => setAttempt(value => value + 1)}/>
      <Link to="/app/templates" className="template-link-card"><div className="card-heading"><div className="icon-tile"><PenTool size={20} strokeWidth={1.5} aria-hidden="true"/></div><ArrowUpRight size={19} strokeWidth={1.5} aria-hidden="true"/></div><h3>Find your starting point.</h3><p>Choose Classic, Editorial or Blank, then make it your own in Template Studio. Each invoice keeps an independent design.</p><span className="card-link-label">Explore templates<ArrowUpRight size={14} aria-hidden="true"/></span></Link></div>
    <aside className="local-reassurance"><ShieldCheck size={18} strokeWidth={1.5} aria-hidden="true"/><p><strong>Your work stays with you.</strong> Drafts are saved in this browser, on this device. Clearing browser data removes them. No account. No uploads.</p></aside>
  </PageTransition>
}
