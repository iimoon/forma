import { useEffect, useMemo, useRef, useState } from 'react'
import type { InvoiceDraft } from '../../domain/invoice/model'
import { validateInvoice } from '../../domain/invoice/validation'
import { resolveInvoice } from '../../application/invoices/render-input'
import type { TextMeasurer } from '../../document/text'
import type { ResolvedDocument } from '../../document/model'
import { withoutColorMetadata } from '../../domain/template/color-slots'
import {hydrateAssets} from '../../services/persistence/assets'
import {loadDesignFontSet} from '../../document/font-resources'
import {schedulePreview} from '../../editor/preview-priority'
import {pageFlowTop} from '../../document/design-parameters'

export function useInvoicePreview(draft: InvoiceDraft, measurer: TextMeasurer) {
  const latest = useRef(draft)
  useEffect(() => { latest.current = draft }, [draft])
  // Form errors must describe the current input. Delaying validation can reveal
  // an obsolete error on blur and move an action between pointer down/up.
  // Only measured document resolution belongs behind the preview debounce.
  const validation = useMemo(() => validateInvoice(draft, { conflictingInvoiceNumbers: [] }), [draft])
  // Save acknowledgements only change revision/timestamps, not printable content.
  const key = JSON.stringify({ ...draft, design:draft.design.schemaVersion===2?withoutColorMetadata(draft.design):draft.design, revision: 0, createdAt: '', updatedAt: '' })
  const [state, setState] = useState<{ key: string; document: ResolvedDocument | null; milliseconds: number; runs: number;flowTop:number }>(() => ({
    key: '', document: null, milliseconds: 0, runs: 0,flowTop:18,
  }))
  useEffect(() => {
    let cancelled=false
    const cancelPreview = schedulePreview(latest.current.design.schemaVersion===2?latest.current.design:undefined,() => {void (async()=>{
      const current=latest.current
      const resources=await hydrateAssets(current.design.schemaVersion===2?current.design.resources:[]).catch(()=>[])
      const selected=await loadDesignFontSet(current.design.schemaVersion===2?current.design:undefined,measurer).catch(()=>({measurer,bytes:null}))
      if(cancelled)return
      const started = performance.now(), validation = validateInvoice(latest.current, { conflictingInvoiceNumbers: [] })
      const document = validation.ok ? resolveInvoice(validation.invoice, selected.measurer,undefined,resources) : null
      const milliseconds = performance.now() - started
      setState(previous => ({ key, document, milliseconds, runs: previous.runs + 1,flowTop:pageFlowTop(current.design.schemaVersion===2?current.design:undefined,selected.measurer) }))
    })()})
    return () => {cancelled=true;cancelPreview()}
  }, [key, measurer])
  return { ...state, validation, pending: key !== state.key }
}
