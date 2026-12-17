import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../../components/ui/alert-dialog'
import { prepareBackupDownload } from '../../services/backup/backup-download'
import { applyBackup, backupStatus, exportBackup, reviewBackup, type BackupReview } from '../../services/backup/workspace-backup'
import { cleanupRecoveryWorkspace } from '../../services/persistence/workspace-restore'
import { backupReminder, recordBackup, snoozeBackup } from './backup-reminder'
import './backup.css'

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`
  return `${(bytes / 1024).toFixed(1)} KiB`
}
const messageFor = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError'
  ? 'Local storage filled up. Free space and retry. The active workspace was retained.'
  : error instanceof Error && error.name !== 'ZodError' ? error.message : 'This backup contains invalid or unsupported records. The active workspace was retained.'

export function Component() {
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof backupStatus>>>()
  const [review, setReview] = useState<BackupReview>()
  const [remove, setRemove] = useState<string>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<{ label: string; done: number; total: number; cancellable: boolean }>()
  const [reloaded, setReloaded] = useState(false)
  const [reminder, setReminder] = useState(backupReminder)
  const cancel = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = Boolean(progress)

  useEffect(() => {
    let mounted = true
    void backupStatus().then(value => { if (mounted) setStorage(value) }, problem => { if (mounted) setError(messageFor(problem)) })
    return () => { mounted = false; cancel.current?.abort() }
  }, [])

  async function run(label: string, action: (signal: AbortSignal, report: (done: number, total: number) => void) => Promise<void>, cancellable = true) {
    if (cancel.current) return
    const controller = new AbortController()
    cancel.current = controller
    setError(''); setNotice(''); setProgress({ label, done: 0, total: 0, cancellable })
    try { await action(controller.signal, (done, total) => { if (done === total || done % 10 === 0) setProgress({ label, done, total, cancellable }) }) }
    catch (problem) {
      if (controller.signal.aborted || (problem instanceof DOMException && problem.name === 'AbortError')) setNotice('Operation cancelled.')
      else setError(messageFor(problem))
    } finally {
      cancel.current = null
      setProgress(undefined)
      await backupStatus().then(setStorage, () => undefined)
    }
  }

  function save(previous: boolean) {
    void run('Creating backup', async (signal, report) => {
      const file = await prepareBackupDownload(`forma-${previous ? 'recovery-' : ''}${new Date().toISOString().slice(0, 10)}.formabackup`)
      try {
        await exportBackup(file.stream, previous, signal, report)
        const result = await file.finish()
        if (!previous) setReminder(recordBackup(result))
        setNotice(result === 'saved' ? 'Backup saved.' : 'Backup sent to Downloads. Check that the file finished downloading.')
      } catch (problem) { await file.discard(); throw problem }
    })
  }

  function select(file?: File) {
    if (!file) return
    setReview(undefined)
    void run('Reviewing backup', async signal => setReview(await reviewBackup(file, signal)))
  }

  function restore() {
    if (!review) return
    void run('Verifying and restoring backup', async (signal, report) => {
      await applyBackup(review, signal, report)
      setReview(undefined)
      setReloaded(true)
      setNotice('Backup restored. Open the restored workspace to continue.')
    })
  }

  const retained = storage?.catalog.previous ?? storage?.catalog.cleaning
  const estimate = storage?.estimate
  const limit = estimate?.quota ?? 0
  const usage = estimate?.usage ?? 0
  const operation = progress && <div className="backup-progress">
    <span role="status">{progress.label}{progress.total > 0 ? ` (${progress.done} of ${progress.total})` : '…'}</span>
    <progress aria-label={progress.label} max={progress.total || 1} value={progress.total ? progress.done : undefined}/>
    {progress.cancellable && <Button variant="outline" onClick={() => cancel.current?.abort()}>Cancel operation</Button>}
  </div>

  return <section className="workspace-page backup-page">
    <header><h1 ref={heading} tabIndex={-1} className="app-page-title">Backup &amp; storage</h1><p>Save a portable copy of your Forma workspace, or restore it from a backup file.</p></header>
    {notice && <p role="status">{notice}</p>}
    {!review && !remove && error && <p role="alert" className="field-error">{error}</p>}
    {reloaded && <Button onClick={() => location.reload()}>Open restored workspace</Button>}
    {!review && !remove && operation}
    <section className="backup-section" aria-labelledby="backup-create-heading">
      <h2 id="backup-create-heading">Create a backup</h2>
      <p>The unencrypted file includes saved invoices, issued PDFs, contacts, templates, images and visual signatures. Keep it somewhere private.</p>
      {reminder.last && <p>{reminder.result === 'saved' ? 'Last backup saved' : 'Last download requested'} on {date.format(reminder.last)}.</p>}
      {reminder.due && <p>A recent backup helps if this browser’s site data is cleared. <button type="button" className="text-link" onClick={() => setReminder(snoozeBackup())}>Remind me next week</button></p>}
      <Button disabled={busy || reloaded} onClick={() => save(false)}>Save workspace backup</Button>
    </section>
    <section className="backup-section" aria-labelledby="backup-restore-heading">
      <h2 id="backup-restore-heading">Restore a backup</h2>
      <p>Choose a <code>.formabackup</code> file to review its contents and how it will replace this workspace.</p>
      <input ref={input} type="file" accept=".formabackup,application/zip" aria-label="Workspace backup file" className="sr-only" tabIndex={-1}
        onChange={event => { select(event.currentTarget.files?.[0]); event.currentTarget.value = '' }}/>
      <Button ref={choose} variant="outline" disabled={busy || reloaded || Boolean(retained)} onClick={() => input.current?.click()}>Choose backup file</Button>
      {retained && <p>Back up or remove the retained recovery workspace before restoring again.</p>}
      {storage?.catalog.staged && !busy && <p>A restore was interrupted. Your current workspace is still active. Choose a backup file to start again.</p>}
    </section>
    <section className="backup-section" aria-labelledby="backup-storage-heading">
      <h2 id="backup-storage-heading">Browser storage</h2>
      <p className="backup-storage-value">{limit ? `${formatBytes(usage)} used of about ${formatBytes(limit)}` : 'Storage usage estimate unavailable'}</p>
      {limit > 0 && <meter aria-label="Estimated browser storage used" min={0} max={limit} value={Math.min(usage, limit)}/>}
      <p>Estimates include this site’s data and offline files. A restore needs extra space for both workspace copies.</p>
      <p>{storage?.persistent ? 'Persistent storage is enabled for this site.' : 'Browser and device settings can clear local data.'}</p>
      {storage?.persistent === false && <Button variant="outline" disabled={busy || reloaded} onClick={() => void run('Requesting storage', async () => {
        const granted = await navigator.storage.persist()
        setNotice(granted ? 'The browser granted persistent storage.' : 'The browser kept best-effort storage. Keep a separate backup file.')
      }, false)}>Request persistent storage</Button>}
    </section>
    {retained && <section className="backup-section" aria-labelledby="backup-recovery-heading">
      <h2 id="backup-recovery-heading">Retained recovery workspace</h2>
      <p>{storage?.catalog.cleaning ? 'Cleanup was interrupted. Resume the confirmed cleanup to reclaim storage.' : 'Forma kept the data that was active before restoration. Save a backup of it before removing it if you still need that history.'}</p>
      <div className="action-row">
        {!storage?.catalog.cleaning && <Button variant="outline" disabled={busy || reloaded} onClick={() => save(true)}>Back up recovery workspace</Button>}
        <Button variant="outline" disabled={busy || reloaded} onClick={() => { setError(''); setRemove(retained) }}>Remove recovery workspace</Button>
      </div>
    </section>}
    {review && <AlertDialog open onOpenChange={open => { if (!open && !busy) setReview(undefined) }}>
      <AlertDialogContent className="backup-dialog" onCloseAutoFocus={event => { event.preventDefault(); (choose.current?.disabled ? heading.current : choose.current)?.focus() }}>
        <AlertDialogTitle>Replace this workspace?</AlertDialogTitle>
        <AlertDialogDescription>Forma will verify the whole file before switching to it. The current workspace will be kept for recovery.</AlertDialogDescription>
        <p className="backup-filename">{review.file.name} · {formatBytes(review.file.size)} · {date.format(new Date(review.manifest.createdAt))}</p>
        <dl className="backup-review-summary">
          <div><dt>Invoices</dt><dd>{review.manifest.counts.invoices} incoming, {review.local.invoices} local</dd></div>
          <div><dt>Issued PDFs</dt><dd>{review.manifest.counts.issued} incoming, {review.local.issued} local</dd></div>
          <div><dt>Templates</dt><dd>{review.manifest.counts.templates} incoming, {review.local.templates} local</dd></div>
          <div><dt>Profiles and clients</dt><dd>{review.manifest.counts.parties} incoming, {review.local.parties} local</dd></div>
          <div><dt>Vault images</dt><dd>{review.manifest.counts.assetBytes} incoming, {review.local.assetBytes} local</dd></div>
        </dl>
        <p>Restoring an older backup can roll back invoice history and number reservations. Forma could reuse a number assigned after the backup was made.</p>
        {review.losesReservations && <p>This backup is missing some local numbering records.</p>}
        {review.unreadableIssued && <p>Some local issued records could not be compared. The recovery copy will retain them.</p>}
        {review.conflicts.length > 0 && <p role="alert" className="field-error">Different issued invoices share these numbers: {review.conflicts.slice(0, 8).join(', ')}{review.conflicts.length > 8 ? ' and others' : ''}. Use an empty workspace to restore this file.</p>}
        {estimate?.quota && review.file.size > limit - usage && <p>This browser reports less free storage than the backup file needs. Free space before restoring.</p>}
        {error && <p role="alert" className="field-error">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {operation}
        <div className="action-row">
          <AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Cancel</Button></AlertDialogCancel>
          <Button variant="outline" disabled={busy} onClick={() => save(false)}>Back up current workspace</Button>
          <Button className="backup-destructive" disabled={busy || review.conflicts.length > 0 || Boolean(retained)} onClick={restore}>Replace workspace</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>}
    {remove && <AlertDialog open onOpenChange={open => { if (!open && !busy) setRemove(undefined) }}>
      <AlertDialogContent className="backup-dialog" onCloseAutoFocus={event => { event.preventDefault(); heading.current?.focus() }}>
        <AlertDialogTitle>Remove the recovery workspace?</AlertDialogTitle>
        <AlertDialogDescription>This permanently removes the retained records and assets from this browser. The active workspace stays available.</AlertDialogDescription>
        {error && <p role="alert" className="field-error">{error}</p>}
        {operation}
        <div className="action-row"><AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Keep recovery workspace</Button></AlertDialogCancel>
          <Button className="backup-destructive" disabled={busy} onClick={() => void run('Removing recovery workspace', async () => {
            await cleanupRecoveryWorkspace(remove); setRemove(undefined); setNotice('Recovery workspace removed.')
          }, false)}>Remove permanently</Button></div>
      </AlertDialogContent>
    </AlertDialog>}
  </section>
}
