import {LoadingState} from '../../components/LoadingState'
import { useState, lazy, Suspense } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { createInvoiceDraft } from '../../domain/invoice/draft'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalInvoiceRepository } from '../../services/persistence/invoice-repository'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import { applyTemplate, starterDesign } from '../../domain/template/snapshots'
import { withInvoiceDesign } from '../../domain/invoice/design-editing'
import { LocalPartyRepository } from '../../services/persistence/party-repository'
import { applySavedParty } from '../../domain/invoice/parties'
import { defaultFinancialSettings } from '../../domain/invoice/financials'
import './invoice-editor.css'
const InvoiceDraftEditor=lazy(()=>import('./InvoiceDraftEditor').then(module=>({default:module.InvoiceDraftEditor})))


function StartInvoice() {
  const navigate = useNavigate(), [creating, setCreating] = useState(false), [error, setError] = useState('')
  const [params] = useSearchParams(), templateId = params.get('template')
  const create = async () => {
    if (creating) return
    setCreating(true); setError('')
    const database = new FormaDatabase(), repository = new LocalInvoiceRepository(database), now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    try {
      let draft = createInvoiceDraft({ id: crypto.randomUUID(), invoiceNumber: '', timestamp: now.toISOString() }, date)
      draft = withInvoiceDesign(draft, starterDesign('forma-classic', `invoice-${draft.id}`))
      const preferred = await new LocalPartyRepository(database).defaultBusiness()
      if (preferred) draft = { ...applySavedParty(draft, preferred), currency: preferred.currency, financial: defaultFinancialSettings }
      if (templateId) {
        const expected = Number(params.get('revision')), template = await new LocalTemplateRepository(database).get(templateId)
        if (template.status !== 'found' || !Number.isSafeInteger(expected) || expected < 1 || template.template.revision !== expected) {
          setError(template.status === 'failed' ? template.failure.message : 'This template changed or was removed. Return to Templates and review the current design.'); return
        }
        draft = withInvoiceDesign(draft, applyTemplate(template.template, `invoice-${draft.id}`))
      }
      const result = await repository.create(draft, now.getFullYear())
      if (result.status === 'committed') await navigate(`/app/invoices/${result.draft.id}/edit`, { replace: true })
      else setError(result.status === 'failed' ? result.failure.message : 'The draft could not be created safely. Try again.')
    } catch { setError('Local storage is unavailable. No invoice was opened. Try again in this browser.') }
    finally { database.close(); setCreating(false) }
  }
  return <section className="invoice-opening"><h1>Start an invoice.</h1><p>{templateId ? 'Your selected template will be copied into this invoice. Later template edits will not change it.' : 'Your draft will be saved in this browser, on this device. Begin with Forma Classic, A4 paper and USD.'}</p>
    <p>Open saved drafts again from your workspace. Drafts stay on this device.</p>
    {error && <p role="alert" className="field-error">{error}</p>}
    <div className="action-row"><Button disabled={creating} onClick={() => void create()}>{creating ? 'Creating draft…' : 'Create local draft'}</Button><Button variant="outline" asChild><Link to="/app/sample-editor">Open sample editor</Link></Button></div>
  </section>
}

export function Component() {
  const { id } = useParams()
  return id ? <Suspense fallback={<LoadingState kind="invoice" label="Opening invoice editor…"/>}><InvoiceDraftEditor key={id} id={id}/></Suspense> : <StartInvoice/>
}
