import {LoadingState} from '../../components/LoadingState'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { FormaDatabase } from '../../services/persistence/database'
import { IssuedRepository, voidSchema, replacementSchema } from '../../services/persistence/issued-repository'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'
import './business.css'

export function Component() {
  const { id = '' } = useParams(), navigate = useNavigate()
  const [record, setRecord] = useState<Awaited<ReturnType<IssuedRepository['get']>>>(null), [url, setUrl] = useState('')
  const [error, setError] = useState(''), [loaded, setLoaded] = useState(false), [attempt, setAttempt] = useState(0)
  const [voided, setVoided] = useState<ReturnType<typeof voidSchema.parse> | null>(null), [target, setTarget] = useState('')
  const [confirm, setConfirm] = useState(false), [reason, setReason] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true, objectUrl = ''
    const db = new FormaDatabase()
    void (async () => {
      const invoice = await new IssuedRepository(db).get(id)
      const status = await db.metadata.get(`void:${id}`), link = await db.replacements.get(id)
      if (!active) return
      setRecord(invoice); setVoided(status === undefined ? null : voidSchema.parse(status)); setTarget(link === undefined ? '' : replacementSchema.parse(link).targetId)
      if (invoice) { objectUrl = URL.createObjectURL(invoice.pdf); setUrl(objectUrl) }
      setLoaded(true)
    })().catch(error => { if (active) { setError(error instanceof Error ? error.message : 'Invoice could not open.'); setLoaded(true) } }).finally(() => db.close())
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id, attempt])
  async function act(kind: 'void' | 'replace') {
    if (busy) return
    const db = new FormaDatabase(); setBusy(true); setError('')
    try {
      const repo = new IssuedRepository(db)
      if (kind === 'void') { await repo.void(id, reason); setConfirm(false); setAttempt(value => value + 1) }
      else await navigate(`/app/invoices/${await repo.replacement(id)}/edit`)
    } catch (error) { setError(error instanceof Error ? error.message : 'This action failed. Existing invoice data was retained.') }
    finally { db.close(); setBusy(false) }
  }
  return <section className="workspace-page"><Link to="/app/invoices" className="text-link">Invoices</Link><h1 className="app-page-title">{record?.snapshot.invoiceNumber ?? 'Issued invoice'}</h1>
    {error && <p role="alert" className="field-error">{error}</p>}
    {!loaded && <LoadingState kind="invoice" label="Verifying archived PDF…" longLabel="Still checking the archived PDF integrity. Keep this tab open."/>}
    {loaded && !record && !error && <p>This issued invoice is unavailable.</p>}
    {record && <><p>{voided ? 'Void' : 'Issued'} · {record.snapshot.client.name} · {record.snapshot.currency}</p><p>Issued {new Date(record.issuedAt).toLocaleString()}</p>
      <p>PDF integrity verified · {record.pdfBytes.toLocaleString()} bytes</p>
      <div className="action-row"><Button asChild><a href={url} download={`Invoice-${record.snapshot.invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '-')}.pdf`}>Download archived PDF</a></Button><Button variant="outline" asChild><a href={url} target="_blank" rel="noreferrer">Open archived PDF</a></Button>
        {!voided && <Button variant="outline" disabled={busy} onClick={() => setConfirm(true)}>Void invoice</Button>}
        {voided && <Button variant="outline" disabled={busy} onClick={() => void act('replace')}>{target ? 'Open replacement draft' : 'Create replacement draft'}</Button>}
      </div>{voided && <p>Voided {new Date(voided.voidedAt).toLocaleString()} · {voided.reason}</p>}
      <dl><dt>Business</dt><dd>{record.snapshot.seller.name}</dd><dt>Client</dt><dd>{record.snapshot.client.name}</dd><dt>Calculation policy</dt><dd>{record.calculationVersion}</dd><dt>PDF SHA-256</dt><dd style={{ overflowWrap: 'anywhere' }}>{record.sha256}</dd></dl>
    </>}
    <AlertDialog open={confirm} onOpenChange={open => { if (!busy) setConfirm(open) }}><AlertDialogContent><AlertDialogTitle>Void this invoice?</AlertDialogTitle><AlertDialogDescription>The original snapshot and PDF will remain in history. You can create a replacement with a new invoice number.</AlertDialogDescription>
      <label className="studio-field">Void reason<textarea maxLength={500} value={reason} onChange={event => setReason(event.target.value)}/></label>
      {error && <p role="alert">{error}</p>}<div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Keep issued invoice</Button></AlertDialogCancel><Button disabled={busy || !reason.trim()} onClick={() => void act('void')}>Confirm void</Button></div>
    </AlertDialogContent></AlertDialog>
  </section>
}
