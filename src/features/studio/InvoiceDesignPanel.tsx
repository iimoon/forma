import {useMobileEditor} from './mobile-editor'
import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '../../components/ui/alert-dialog'
import type { DraftSession } from '../../application/invoices/draft-session'
import { invoiceDesign, withInvoiceDesign } from '../../domain/invoice/design-editing'
import { starterDesign, applyTemplate } from '../../domain/template/snapshots'
import { STARTER_TEMPLATES, LEGACY_STARTER_TEMPLATES, starterId } from '../../domain/template/starter-catalog'
import type { DesignSnapshotV2,SectionDefinition } from '../../domain/template/model'
import type { DesignCommand } from '../../domain/template/commands'
import {markImmediatePreview} from '../../editor/preview-priority'
import { DesignHistory } from '../../editor/design-history'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import { useTemplates } from '../templates/use-templates'
import { DesignInspector } from './DesignInspector'
import { SaveTemplateDialog } from './SaveTemplateDialog'

export function InvoiceDesignPanel({ session, onPendingChange, canvas, onGestureChange,editContent }: { session: DraftSession; onPendingChange: (value: boolean) => void; canvas?: ReactNode; onGestureChange?:(value:boolean)=>void;editContent?:(kind:SectionDefinition['kind'])=>void }) {
  const mobile=useMobileEditor()
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const design = useMemo(() => invoiceDesign(snapshot.draft), [snapshot.draft])
  const [history] = useState(() => new DesignHistory()), [resetKey, setResetKey] = useState(0), [pending, setPending] = useState(false)
  const [selection, setSelection] = useState('starter:forma-classic'), [error, setError] = useState('')
  const [replacement, setReplacement] = useState<DesignSnapshotV2 | null>(null), [copy, setCopy] = useState<DesignSnapshotV2 | null>(null)
  const legacyStarter = LEGACY_STARTER_TEMPLATES.find(item => selection === `starter:${item.id}`)
  const applyButton = useRef<HTMLButtonElement>(null)
  const templates = useTemplates()
  const command = (value: DesignCommand, label: string, group?: string) => {
    if(session.getSnapshot().save.status==='conflict') return false
    try {
      const before = invoiceDesign(session.getSnapshot().draft), next = history.apply(before, value, label, group)
      if (JSON.stringify(before) !== JSON.stringify(next)) session.edit(draft => withInvoiceDesign(draft, next))
      setError(''); return true
    } catch (error) { setError(error instanceof z.ZodError ? error.issues[0]?.message ?? 'Invalid design value.' : error instanceof Error ? error.message : 'The change could not be applied.'); return false }
  }
  const travel = (undo: boolean) => {
    if (pending || snapshot.save.status === 'conflict') return
    const next = undo ? history.undo() : history.redo()
    if (next) { markImmediatePreview(next); session.edit(draft => withInvoiceDesign(draft, next)); setResetKey(value => value + 1); setError('') }
  }
  const choose = async () => {
    if (selection.startsWith('starter:')) { setReplacement(starterDesign(starterId(selection.slice(8)), design.id)); return }
    const [, id, revision] = selection.split(':')
    const database = new FormaDatabase()
    try {
      const result = await new LocalTemplateRepository(database).get(id ?? '')
      if (result.status === 'found' && result.template.revision === Number(revision)) setReplacement(applyTemplate(result.template, design.id))
      else setError(result.status === 'failed' ? result.failure.message : 'This template changed or was removed. Choose its refreshed version before applying.')
    } finally { database.close() }
  }
  const actions=(<div className="invoice-design-actions"><h2>Design this invoice</h2><p>Changes belong only to this invoice. Content and amounts stay separate.</p>
      <label className="studio-field">Starting design<select disabled={pending} value={selection} onChange={event => setSelection(event.target.value)}>{legacyStarter && <option value={`starter:${legacyStarter.id}`}>{legacyStarter.name} (legacy)</option>}{STARTER_TEMPLATES.map(item => <option key={item.id} value={`starter:${item.id}`}>{item.name}</option>)}<option value="starter:blank">Blank</option>{templates.status === 'loaded' && templates.templates.map(template => <option key={template.id} value={`template:${template.id}:${template.revision}`}>{template.name}</option>)}</select></label>
      {templates.status === 'failed' && <p role="alert">Saved templates could not load. {templates.failure.message}</p>}
      <div className="action-row"><Button ref={applyButton} variant="outline" disabled={pending || snapshot.save.status === 'conflict'} onClick={() => void choose()}>Apply design</Button><Button variant="outline" disabled={pending} onClick={() => setCopy(structuredClone(design))}>Save as template</Button></div>
    </div>)
  return <div className="invoice-design-pane">
    {!mobile&&actions}
    {error && <p role="alert" className="studio-notice field-error">{error}</p>}
    <DesignInspector designActions={actions} editContent={editContent} onGestureChange={onGestureChange} disabled={snapshot.save.status==='conflict'} canvas={canvas} design={design} command={command} undo={() => travel(true)} redo={() => travel(false)} canUndo={history.canUndo && snapshot.save.status !== 'conflict'} canRedo={history.canRedo && snapshot.save.status !== 'conflict'} endGroup={() => history.endGroup()} resetKey={resetKey} onPendingChange={value => { setPending(value); onPendingChange(value) }}/>
    {copy && <SaveTemplateDialog design={copy} close={() => setCopy(null)}/>}
    <AlertDialog open={replacement !== null} onOpenChange={open => { if (!open) setReplacement(null) }}><AlertDialogContent onCloseAutoFocus={event => { event.preventDefault(); applyButton.current?.focus() }}><AlertDialogTitle>Replace this invoice’s design?</AlertDialogTitle><AlertDialogDescription>Your invoice content and amounts will be retained. This replaces only its appearance; Undo can restore the current design.</AlertDialogDescription><div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Keep current design</Button></AlertDialogCancel><AlertDialogAction asChild><Button onClick={() => { if (replacement) { command({ kind: 'replace-design', design: replacement }, 'Apply design'); setResetKey(value => value + 1); setReplacement(null) } }}>Apply to this invoice</Button></AlertDialogAction></div></AlertDialogContent></AlertDialog>
  </div>
}
