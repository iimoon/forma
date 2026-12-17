import { useRef, useState } from 'react'
import type { InvoiceDraft } from '../../domain/invoice/model'
import { CURRENCIES, currencySchema, calculateFinancials, defaultFinancialSettings, type Currency, type FinancialSettings } from '../../domain/invoice/financials'
import { Button } from '../../components/ui/button'
import './business.css'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '../../components/ui/alert-dialog'

export function FinancialControls({ draft, update }: { draft: InvoiceDraft; update: (change: (draft: InvoiceDraft) => InvoiceDraft) => void }) {
  const [currency, setCurrency] = useState<Currency | null>(null)
  const select = useRef<HTMLSelectElement>(null)
  const settings = draft.financial ?? defaultFinancialSettings
  const edit = (next: FinancialSettings) => update(current => ({ ...current, financial: next }))
  let message = ''
  if (draft.financial) {
    try { calculateFinancials(draft.currency, draft.items, settings) }
    catch (error) { message = error instanceof Error ? error.message : 'Review the monetary inputs.' }
  }
  return <section className="invoice-form-section" aria-labelledby="financial-heading">
    <h2 id="financial-heading">Currency & adjustments</h2>
    <label className="studio-field">Currency<select ref={select} value={draft.currency} onChange={event => {
      const next = currencySchema.parse(event.target.value)
      if (next !== draft.currency) setCurrency(next)
    }}>{Object.keys(CURRENCIES).map(code => <option key={code}>{code}</option>)}</select></label>
    <label className="studio-field">Discount<select value={settings.discount.kind} onChange={event => {
      const kind = event.target.value
      edit({ ...settings, discount: kind === 'fixed' || kind === 'percent' ? { kind, input: '0' } : { kind: 'none' } })
    }}><option value="none">None</option><option value="fixed">Fixed amount</option><option value="percent">Percentage</option></select></label>
    {settings.discount.kind !== 'none' && <label className="studio-field">Discount value<input name="discount" inputMode="decimal" maxLength={32} value={settings.discount.input} onChange={event => {
      if (settings.discount.kind !== 'none') edit({ ...settings, discount: { ...settings.discount, input: event.target.value } })
    }}/></label>}
    <div className="invoice-field-pair"><label className="studio-field">Tax label<input name="tax-label" maxLength={40} value={settings.tax.label} onChange={event => edit({ ...settings, tax: { ...settings.tax, label: event.target.value } })}/></label>
      <label className="studio-field">Tax rate (%)<input name="tax-rate" inputMode="decimal" maxLength={32} value={settings.tax.rateInput} onChange={event => edit({ ...settings, tax: { ...settings.tax, rateInput: event.target.value } })}/></label></div>
    <p>Discount is applied before exclusive tax. Amounts round half-up to the currency’s smallest unit.</p>
    {message && <p role="status" className="field-error">{message}</p>}
    <AlertDialog open={currency !== null} onOpenChange={open => { if (!open) setCurrency(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); select.current?.focus() }}>
      <AlertDialogTitle>Change invoice currency?</AlertDialogTitle><AlertDialogDescription>Existing price and fixed-discount inputs will be read as {currency}. No exchange rate is applied. Review every amount and its decimal precision before exporting.</AlertDialogDescription>
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep {draft.currency}</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => {
        if (currency) update(current => ({ ...current, currency, financial: current.financial ?? defaultFinancialSettings }))
        setCurrency(null)
      }}>Change currency</Button></AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </section>
}
