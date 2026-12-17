import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog'
import { duplicateDesign, templatePrivacyReview } from '../../domain/template/snapshots'
import type { DesignSnapshotV2 } from '../../domain/template/model'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import {executeDesignCommand} from '../../editor/design-history'

// The caller supplies a detached design at open time, never invoice/customer data.
export function SaveTemplateDialog({ design: initial, close }: { design: DesignSnapshotV2; close: () => void }) {
  const invoker = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const [design, setDesign] = useState(initial), [name, setName] = useState(''), [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false)
  const [resourceConsent,setResourceConsent]=useState(false)
  const literals = templatePrivacyReview(design)
  const save = async () => {
    if (!name.trim() || busy || (literals.length > 0 && !reviewed)||(!!design.resources?.length&&!resourceConsent)) return
    setBusy(true); setError('')
    const database = new FormaDatabase()
    try {
      const now = new Date().toISOString()
      const result = await new LocalTemplateRepository(database).create({ schemaVersion: 1, id: crypto.randomUUID(), revision: 0, name: name.trim(), createdAt: now, updatedAt: now, design: duplicateDesign(design, crypto.randomUUID()) })
      if (result.status === 'committed') setSaved(true)
      else setError(result.status === 'failed' ? result.failure.message : 'Template creation conflicted. Try again.')
    } catch { setError('Template could not save. Your design is still here.') }
    finally { database.close(); setBusy(false) }
  }
  return <AlertDialog open onOpenChange={open => { if (!open && !busy) close() }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); (invoker.current?.isConnected ? invoker.current : document.getElementById('route-content'))?.focus() }}>
    <AlertDialogTitle>{saved ? 'Template saved locally' : 'Save as template'}</AlertDialogTitle>
    <AlertDialogDescription>{saved ? 'This independent design is available in Templates. Your invoice and other templates were not changed.' : 'Only the design is copied. Structured invoice details and amounts are excluded. Element names and printed text are copied, so review private references before making this reusable.'}</AlertDialogDescription>
    {!saved && <><label className="studio-field">Template name<input value={name} maxLength={100} onChange={event => setName(event.target.value)} autoComplete="off"/></label>
      {literals.length > 0 && <div className="studio-privacy"><h3>Review literal text</h3><p>Hidden text is included too. Names, references or bank details typed into elements may be private.</p><ul>{literals.map(value => <li key={value.decorationId}>{value.text}</li>)}</ul>
        <label className="studio-check"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)}/>I reviewed this text and want to keep it in the template</label>
        <Button variant="outline" onClick={() => { setDesign(design.decorations.reduce((current,element)=>element.kind==='text'?executeDesignCommand(current,{kind:'remove-decoration',id:element.id}):current,design)); setReviewed(false) }}>Remove literal text</Button>
      </div>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {!!design.resources?.length&&<div className="studio-privacy"><h3>Review branding and visual signatures</h3><p>Hidden and unused resource references are included too.</p><ul>{design.resources.map(resource=><li key={resource.id}>{resource.name} · {resource.purpose}</li>)}</ul><label className="studio-check"><input type="checkbox" checked={resourceConsent} onChange={event=>setResourceConsent(event.target.checked)}/>I consent to including these images and visual signatures in a reusable template</label><Button variant="outline" onClick={()=>{setDesign({...design,resources:[],decorations:design.decorations.filter(element=>element.kind!=='image')});setResourceConsent(false)}}>Remove images and signatures</Button></div>}
    </>}
    <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>{saved ? 'Done' : 'Cancel'}</Button></AlertDialogCancel>{!saved && <Button disabled={busy || !name.trim() || (!!literals.length && !reviewed)||(!!design.resources?.length&&!resourceConsent)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save independent template'}</Button>}</div>
  </AlertDialogContent></AlertDialog>
}
