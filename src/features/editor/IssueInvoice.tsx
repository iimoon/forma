import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { DraftSession } from '../../application/invoices/draft-session'
import { prepareInvoiceExport } from '../../application/invoices/prepare-export'
import type { InvoiceRepository } from '../../domain/invoice/repository'
import type { TextMeasurer } from '../../document/text'
import type { InvoiceDraft } from '../../domain/invoice/model'
import { FormaDatabase } from '../../services/persistence/database'
import { IssuedRepository } from '../../services/persistence/issued-repository'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'

export function IssueInvoice({ session, repository, measurer, fontBytes, disabled }: { session: DraftSession; repository: InvoiceRepository; measurer: TextMeasurer; fontBytes: Uint8Array; disabled: boolean }) {
  const navigate = useNavigate(), [busy, setBusy] = useState(false), [error, setError] = useState(''), [consent, setConsent] = useState(false)
  const [review, setReview] = useState<{ snapshot: InvoiceDraft; pdf: Blob; key: string; warnings: string[]; url: string } | null>(null)
  const invoker = useRef<HTMLButtonElement>(null), working = useRef(false)
  useEffect(() => () => { if (review) URL.revokeObjectURL(review.url) }, [review])
  async function prepare() {
    if (working.current || disabled) return
    working.current = true; setBusy(true); setError(''); setConsent(false)
    try {
      if (!await session.flush()) throw new Error('Save the current revision before issuing.')
      const current = session.getSnapshot()
      const prepared = await prepareInvoiceExport(repository, current.draft.id, current.draft.revision, measurer)
      const { exportPdf } = await import('../../document/pdf')
      const bytes = await exportPdf(prepared.document, fontBytes, { revision: prepared.invoice.revision, acknowledgedRevision: prepared.invoice.revision,
        documentKey: prepared.document.exportKey, acknowledgedDocumentKey: prepared.document.exportKey })
      const latest = session.getSnapshot()
      if (latest.dirty || latest.draft.revision !== current.draft.revision) throw new Error('The draft changed. Prepare issuance again.')
      const pdf = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
      setReview({ snapshot: structuredClone(current.draft), pdf, key: prepared.document.exportKey ?? JSON.stringify(prepared.invoice),
        warnings: prepared.document.diagnostics.filter(issue => issue.severity === 'critical' || issue.requiresAcknowledgement).map(issue => issue.message), url: URL.createObjectURL(pdf) })
    } catch (error) { setError(error instanceof Error ? error.message : 'Issuance could not be prepared.') }
    finally { working.current = false; setBusy(false) }
  }
  async function issue() {
    if (!review || !consent || working.current) return
    working.current = true; setBusy(true); setError('')
    const db = new FormaDatabase()
    try {
      const latest = session.getSnapshot()
      if (latest.dirty || JSON.stringify(latest.draft) !== JSON.stringify(review.snapshot)) throw new Error('The draft changed. Close review and prepare issuance again.')
      await new IssuedRepository(db).issue(review.snapshot, review.pdf, review.key)
      setReview(null)
      await navigate(`/app/invoices/${review.snapshot.id}`)
    } catch (error) { setError(error instanceof DOMException && error.name === 'QuotaExceededError' ? 'Local storage is full. Issuance was rolled back. Free storage and retry.' : error instanceof Error ? error.message : 'Issuance failed. The committed draft was retained.') }
    finally { db.close(); working.current = false; setBusy(false) }
  }
  return <><Button ref={invoker} variant="outline" disabled={disabled || busy} onClick={() => void prepare()}>{busy ? 'Preparing issuance…' : 'Issue invoice'}</Button>
    {!review && error && <p role="alert" className="field-error">{error}</p>}
    <AlertDialog open={review !== null} onOpenChange={open => { if (!open && !busy) setReview(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); invoker.current?.focus() }}>
      <AlertDialogTitle>Review and issue this invoice?</AlertDialogTitle><AlertDialogDescription>The reviewed PDF and invoice revision will be archived together. Issued invoices are read-only.</AlertDialogDescription>
      {review && <><a href={review.url} target="_blank" rel="noreferrer" className="text-link">Open reviewed PDF</a>{review.warnings.length > 0 && <ul>{review.warnings.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        <label className="invoice-issue-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/><span>I reviewed this PDF and approve this revision, including the listed layout warnings</span></label></>}
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Keep draft</Button></AlertDialogCancel><Button disabled={!consent || busy} onClick={() => void issue()}>Confirm issuance</Button></div>
    </AlertDialogContent></AlertDialog>
  </>
}
