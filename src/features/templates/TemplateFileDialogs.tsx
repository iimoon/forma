import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { commitTemplateImport, designForSharing, prepareTemplateDownload, prepareTemplateImport } from '../../application/templates/template-interchange'
import type { DesignSnapshotV2, TemplateRecord } from '../../domain/template/model'
import type { RasterResource } from '../../domain/template/resources'
import { templatePrivacyReview } from '../../domain/template/snapshots'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import './template-files.css'

function FileDialog({ title, description, close, busy, returnFocus, children }: { title: string; description: string; close: () => void; busy: boolean; returnFocus: HTMLElement; children: ReactNode }) {
  return <AlertDialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <AlertDialogContent className="template-file-dialog" onCloseAutoFocus={event => { if (returnFocus.isConnected) { event.preventDefault(); returnFocus.focus() } }}>
      <AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription>
      {children}
    </AlertDialogContent>
  </AlertDialog>
}

function PayloadDetails({ name, design, images }: { name: string; design: DesignSnapshotV2; images: readonly RasterResource[] }) {
  const literals = templatePrivacyReview(design)
  return <div className="template-payload">
    <p><strong>{name}</strong> · {design.layout?.mode === 'freeform' ? 'Freeform' : 'Flow'} · {images.length} {images.length === 1 ? 'image' : 'images'}</p>
    {literals.length > 0 && <ul aria-label="Included literal text">{literals.map(literal => <li key={literal.decorationId}>{literal.text}</li>)}</ul>}
    {images.length > 0 && <ul aria-label="Included images" className="template-payload-images">{images.map(image => <li key={image.id}><img src={image.dataUrl} alt="" width={48} height={36} loading="lazy"/><span>{image.name} · {image.purpose === 'signature' ? 'visual signature' : image.purpose}</span></li>)}</ul>}
  </div>
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url
  link.download = `${name.replace(/[^\p{L}\p{N}\s_-]/gu, '_').trim().slice(0, 80) || 'template'}.invtheme`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function ExportTemplateDialog({ template, close, returnFocus }: { template: TemplateRecord; close: () => void; returnFocus: HTMLElement }) {
  const [name, setName] = useState(template.name)
  const [assets, setAssets] = useState(() => new Set(template.design.resources?.filter(ref => ref.purpose !== 'signature').map(ref => ref.id)))
  const [text, setText] = useState(() => new Set(templatePrivacyReview(template.design).map(literal => literal.decorationId)))
  const [review, setReview] = useState<Awaited<ReturnType<typeof prepareTemplateDownload>> | null>(null)
  const [approved, setApproved] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])
  async function verifyRevision() {
    const db = new FormaDatabase()
    try {
      const result = await new LocalTemplateRepository(db).get(template.id)
      if (result.status === 'failed') throw new Error(result.failure.message)
      if (result.status !== 'found' || result.template.revision !== template.revision) throw new Error('This template changed or was removed. Reopen export to review the saved version.')
    } finally { db.close() }
  }
  async function prepare() {
    if (operation.current || !name.trim()) return
    const controller = new AbortController()
    operation.current = controller; setBusy(true); setError(''); setApproved(false)
    try {
      await verifyRevision()
      const draft = designForSharing(template.design, assets, text)
      const prepared = await prepareTemplateDownload(name.trim(), draft, controller.signal)
      if (!controller.signal.aborted) setReview(prepared)
    } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'The export could not be prepared.') }
    finally { operation.current = null; if (!controller.signal.aborted) setBusy(false) }
  }
  async function confirm() {
    if (!review || !approved || operation.current) return
    const controller = new AbortController()
    operation.current = controller; setBusy(true); setError('')
    try {
      await verifyRevision()
      if (!controller.signal.aborted) { download(review.blob, review.name); close() }
    } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'The download could not start.') }
    finally { operation.current = null; if (!controller.signal.aborted) setBusy(false) }
  }
  function toggle(set: Set<string>, id: string, included: boolean) {
    const next = new Set(set)
    if (included) next.add(id); else next.delete(id)
    return next
  }
  const literals = templatePrivacyReview(template.design), resources = template.design.resources ?? []
  return <FileDialog title="Export template" description={review ? 'Review the exact design and images in the download.' : 'Choose what to share. Hidden text and unused images can be included. Visual signatures start excluded.'} close={close} busy={busy} returnFocus={returnFocus}>
    {review ? <>
      <PayloadDetails {...review}/>
      <label className="template-file-check"><input type="checkbox" checked={approved} disabled={busy} onChange={event => setApproved(event.target.checked)}/>I approve sharing these exact contents</label>
    </> : <fieldset disabled={busy} className="template-file-options">
      <label>Exported template name<input name="template-name" autoComplete="off" type="text" maxLength={100} value={name} onChange={event => setName(event.target.value)}/></label>
      {(template.design.decorations.length > 0 || !!template.design.palette?.length) && <details><summary>Other names in the design</summary><ul>{[...template.design.decorations.map(item => item.name), ...(template.design.palette?.map(item => item.name) ?? [])].map((label, index) => <li key={index}>{label}</li>)}</ul><p>Edit these names in Studio before exporting if they are private.</p></details>}
      {literals.map(literal => <label className="template-file-check" key={literal.decorationId}><input type="checkbox" checked={text.has(literal.decorationId)} onChange={event => setText(toggle(text, literal.decorationId, event.target.checked))}/><span>{literal.text}</span></label>)}
      {resources.map(ref => <label className="template-file-check" key={ref.id}><input type="checkbox" checked={assets.has(ref.id)} onChange={event => setAssets(toggle(assets, ref.id, event.target.checked))}/><span>{ref.purpose === 'signature' ? `Include visual signature ${ref.name}` : `Include image ${ref.name}`}</span></label>)}
    </fieldset>}
    {error && <p role="alert" className="field-error">{error}</p>}
    <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Cancel</Button></AlertDialogCancel>
      {review ? <><Button variant="ghost" disabled={busy} onClick={() => { setReview(null); setApproved(false); setError('') }}>Change contents</Button><Button disabled={!approved || busy} onClick={() => void confirm()}>Download .invtheme</Button></>
        : <Button disabled={busy || !name.trim()} onClick={() => void prepare()}>{busy ? 'Preparing file…' : 'Review file'}</Button>}
    </div>
  </FileDialog>
}

export function ImportTemplateDialog({ close, imported, returnFocus }: { close: () => void; imported: (record: TemplateRecord) => void; returnFocus: HTMLElement }) {
  const [review, setReview] = useState<Awaited<ReturnType<typeof prepareTemplateImport>> | null>(null)
  const [reading, setReading] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const operation = useRef<AbortController | null>(null), committing = useRef(false)
  useEffect(() => () => operation.current?.abort(), [])
  async function inspect(file: File) {
    operation.current?.abort()
    const controller = new AbortController()
    operation.current = controller; setReading(true); setError(''); setReview(null)
    try {
      const prepared = await prepareTemplateImport(file, controller.signal)
      if (!controller.signal.aborted) setReview(prepared)
    } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'This file could not be read.') }
    finally { if (!controller.signal.aborted) { operation.current = null; setReading(false) } }
  }
  async function commit() {
    if (!review || committing.current) return
    committing.current = true; setSaving(true); setError('')
    const db = new FormaDatabase()
    try {
      const result = await commitTemplateImport(new LocalTemplateRepository(db), review)
      if (result.status === 'committed') imported(result.template)
      else if (result.status === 'failed') setError(result.failure.code === 'quota' ? 'Local storage is full. Free storage before retrying this import.' : result.failure.message)
      else setError('This import could not be saved. Choose the file again to start a new import.')
    } catch (error) {
      setError(error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'Local storage is full. Free storage before retrying.' : 'The image vault could not save this import. Existing templates are safe. You can retry.')
    } finally { db.close(); committing.current = false; setSaving(false) }
  }
  return <FileDialog title="Import template" description="Choose an .invtheme file. Import creates a separate local template with its own design." close={close} busy={saving} returnFocus={returnFocus}>
    <label className="template-file-picker">Template file<input name="template-file" type="file" accept=".invtheme,application/json" disabled={saving} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void inspect(file)
    }}/></label>
    {reading && <p role="status">Checking template and images…</p>}
    {review && <PayloadDetails name={review.record.name} design={review.record.design} images={review.images}/>}
    {error && <p role="alert" className="field-error">{error}</p>}
    <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={saving}>Cancel</Button></AlertDialogCancel>
      <Button onClick={() => void commit()} disabled={!review || saving}>{saving ? 'Importing…' : 'Import as new template'}</Button></div>
  </FileDialog>
}
