import { useId, useRef, useState, memo, type InputHTMLAttributes } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import type { InvoiceDraft } from '../../domain/invoice/model'
import type { InvoiceValidationIssue } from '../../domain/invoice/validation'
import { calculateLineMinor, parseQuantity, parseUnitPriceMinor } from '../../domain/invoice/money'
import { usd } from './format-usd'
import { SavedPartyPicker } from './SavedPartyPicker'
import { FinancialControls } from './FinancialControls'
import { calculateFinancials, formatCurrencyMinor, defaultFinancialSettings, type Currency } from '../../domain/invoice/financials'

function Field({ label, value, onValue, error, multiline = false, showErrors, ...props }: {
  label: string; value: string; onValue: (value: string) => void; error?: string; multiline?: boolean; showErrors: boolean
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  const id = useId(), [touched, setTouched] = useState(false), [inputError, setInputError] = useState('')
  const visibleError = inputError || ((touched || showErrors) && error)
  const common = { id, name: props.name ?? label, value, onChange: (event: { target: { value: string } }) => {
    // Native date inputs ignore maxLength and can emit five/six-digit years.
    // Reject that unsupported range explicitly before the draft schema boundary.
    if (props.type === 'date' && event.target.value.length > 10) { setInputError('Use a year from 0001 to 9999. This date was not applied.'); return }
    setInputError(''); onValue(event.target.value)
  },
    onBlur: () => setTouched(true), 'aria-invalid': !!visibleError, 'aria-describedby': visibleError ? `${id}-error` : undefined }
  return <div className="invoice-field"><label htmlFor={id}>{label}{props.required && <span className="field-required"> (required)</span>}</label>
    {multiline ? <textarea {...common} maxLength={props.maxLength} rows={3} autoComplete={props.autoComplete ?? 'off'} required={props.required}/>
      : <input {...props} {...common} autoComplete={props.autoComplete ?? 'off'}/>}
    {visibleError && <p id={`${id}-error`} className="field-error">{visibleError}</p>}
  </div>
}


// Scalar edits must not rerender 200 unchanged rows. Compare rendered item/error
// values; update always applies a functional change to the current draft.
const InvoiceLineItems=memo(function InvoiceLineItems({items,update,issues,showErrors,currency,financial}:{
 currency:Currency;financial:boolean;
 items:InvoiceDraft['items'];update:(change:(draft:InvoiceDraft)=>InvoiceDraft)=>void;
 issues:readonly InvoiceValidationIssue[];showErrors:boolean
}){
  const [removeId, setRemoveId] = useState<string | null>(null)
  const removeButton = useRef<HTMLButtonElement | null>(null), addButton = useRef<HTMLButtonElement>(null)
  const error=(path:string)=>issues.find(issue=>issue.path.join('.')===path)?.message
  return <>
    <section className="invoice-form-section" aria-labelledby="line-items-heading">
      <h2 id="line-items-heading">Line items <span className="invoice-count">{items.length}/200</span></h2>
      {!items.length && <p>Add a service or product to begin your invoice. Empty drafts are saved too.</p>}
      {showErrors && error('items') && <p className="field-error">{error('items')}</p>}
      {items.map((item, index) => {
        const change = (key: 'description' | 'quantityInput' | 'unitPriceInput', value: string) => update(d => ({ ...d, items: d.items.map(row => row.id === item.id ? { ...row, [key]: value } : row) }))
        let amount = 'Complete quantity and price'
        try { amount = financial ? formatCurrencyMinor(calculateFinancials(currency, [item], defaultFinancialSettings).totalMinor, currency) : usd(calculateLineMinor(parseQuantity(item.quantityInput), parseUnitPriceMinor(item.unitPriceInput))) } catch { /* Incomplete monetary inputs remain editable and saveable. */ }
        return <fieldset className="invoice-item" key={item.id}><legend>Item {index + 1}</legend>
          <Field label={`Description ${index + 1}`} required multiline maxLength={20000} value={item.description} onValue={value => change('description', value)} error={error(`items.${index}.description`)} showErrors={showErrors}/>
          <div className="invoice-field-pair"><Field label={`Quantity ${index + 1}`} required inputMode="decimal" maxLength={32} value={item.quantityInput} onValue={value => change('quantityInput', value)} error={error(`items.${index}.quantityInput`)} showErrors={showErrors}/>
            <Field label={`Unit price ${index + 1} (${currency})`} required inputMode="decimal" maxLength={32} value={item.unitPriceInput} onValue={value => change('unitPriceInput', value)} error={error(`items.${index}.unitPriceInput`)} showErrors={showErrors}/></div>
          <div className="invoice-item-footer"><output aria-label={`Amount ${index + 1}`}>{amount}</output><Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${index + 1}`} onClick={event => { removeButton.current = event.currentTarget; setRemoveId(item.id) }}><Trash2 size={17} aria-hidden="true"/></Button></div>
        </fieldset>
      })}
      <Button ref={addButton} type="button" variant="outline" disabled={items.length >= 200} onClick={() => update(d => ({ ...d, items: [...d.items, { id: crypto.randomUUID(), description: '', quantityInput: '1', unitPriceInput: '' }] }))}><Plus size={16} aria-hidden="true"/>Add line item</Button>
      {items.length >= 200 && <p>This invoice has reached the 200-item limit.</p>}
    </section>
    <AlertDialog open={removeId !== null} onOpenChange={open => { if (!open) setRemoveId(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); (removeButton.current?.isConnected ? removeButton.current : addButton.current)?.focus() }}>
      <AlertDialogTitle>Remove this line item?</AlertDialogTitle><AlertDialogDescription>The item will be removed from this draft and the change saved locally.</AlertDialogDescription>
      <div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep item</Button></AlertDialogCancel>
        <AlertDialogAction asChild><Button onClick={() => { update(d => ({ ...d, items: d.items.filter(item => item.id !== removeId) })); setRemoveId(null) }}>Remove item</Button></AlertDialogAction></div>
    </AlertDialogContent></AlertDialog>
  </>
},(before,after)=>before.currency===after.currency&&before.financial===after.financial&&before.update===after.update&&before.showErrors===after.showErrors&&
 before.items.length===after.items.length&&before.items.every((item,index)=>{
  const next=after.items[index]!
  return item.id===next.id&&item.description===next.description&&item.quantityInput===next.quantityInput&&item.unitPriceInput===next.unitPriceInput
 })&&before.issues.length===after.issues.length&&before.issues.every((issue,index)=>{
  const next=after.issues[index]!
  return issue.message===next.message&&issue.path.join('.')===next.path.join('.')
 }))

export function InvoiceContentForm({ draft, update, issues, showErrors }: {
  draft: InvoiceDraft; update: (change: (draft: InvoiceDraft) => InvoiceDraft) => void;
  issues: readonly InvoiceValidationIssue[]; showErrors: boolean
}) {
  const error = (path: string) => issues.find(issue => issue.path.join('.') === path)?.message
  const scalar = (key: 'invoiceNumber' | 'issueDate' | 'dueDate' | 'notes' | 'paymentInstructions', value: string) => update(d => ({ ...d, [key]: value }))
  return <form className="invoice-form" noValidate onSubmit={event => event.preventDefault()} aria-label="Invoice content">
    <section className="invoice-form-section" aria-labelledby="invoice-details-heading">
      <h2 id="invoice-details-heading">Invoice details</h2><p>A4 · {draft.currency} · {draft.schemaVersion === 1 ? 'Forma Classic' : 'Custom design'}</p>
      <Field label="Invoice number" required maxLength={100} spellCheck={false} value={draft.invoiceNumber} onValue={value => scalar('invoiceNumber', value)} error={error('invoiceNumber')} showErrors={showErrors}/>
      <div className="invoice-field-pair">
        <Field label="Issue date" type="date" required min="0001-01-01" max="9999-12-31" maxLength={10} value={draft.issueDate} onValue={value => scalar('issueDate', value)} error={error('issueDate')} showErrors={showErrors}/>
        <Field label="Due date" type="date" required min="0001-01-01" max="9999-12-31" maxLength={10} value={draft.dueDate} onValue={value => scalar('dueDate', value)} error={error('dueDate')} showErrors={showErrors}/>
      </div>
    </section>
    {(['seller', 'client'] as const).map(party => <section className="invoice-form-section" key={party} aria-labelledby={`${party}-heading`}>
      <h2 id={`${party}-heading`}>{party === 'seller' ? 'From' : 'Bill to'}</h2>
      <SavedPartyPicker kind={party === 'seller' ? 'business' : 'client'} update={update}/>
      {(['name', 'address', 'email'] as const).map(key => <Field key={key} label={`${party === 'seller' ? 'Seller' : 'Client'} ${key}`} required={key === 'name'}
        multiline={key === 'address'} type={key === 'email' ? 'email' : 'text'} spellCheck={key !== 'email'} maxLength={key === 'name' ? 200 : key === 'address' ? 2000 : 254}
        value={draft[party][key]} onValue={value => update(d => ({ ...d, [party]: { ...d[party], [key]: value } }))} error={error(`${party}.${key}`)} showErrors={showErrors}/>) }
    </section>)}
    <FinancialControls draft={draft} update={update}/><InvoiceLineItems currency={draft.currency} financial={!!draft.financial} items={draft.items} update={update} issues={issues.filter(issue=>issue.path[0]==='items')} showErrors={showErrors}/>
    <section className="invoice-form-section" aria-labelledby="payment-heading"><h2 id="payment-heading">Payment & notes</h2>
      <Field label="Payment instructions" multiline maxLength={20000} value={draft.paymentInstructions} onValue={value => scalar('paymentInstructions', value)} showErrors={showErrors}/>
      <Field label="Notes" multiline maxLength={20000} value={draft.notes} onValue={value => scalar('notes', value)} showErrors={showErrors}/>
    </section>

  </form>
}
