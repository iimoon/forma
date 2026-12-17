import { readWorkspaceCatalog, updateWorkspaceCatalog, workspaceNames, type WorkspaceCatalog } from './workspace-catalog'
import { assertCompletedDatabase } from './workspace-native'

const writeLock = 'forma:workspace-writes'
const operationsLock = 'forma:backup-operation'
const notifications = 'forma:workspace-activation'
let binding: Promise<string> | undefined
let activeSession: string | undefined
let workspaceChanged = false

function changedWorkspaceError() {
  return new Error('The active workspace changed in another tab. Preserve unsaved edits and reload Forma.')
}

export function workspaceSession() {
  return binding ??= readWorkspaceCatalog().then(async state => {
    if (state.active !== 'legacy') await Promise.all(Object.values(workspaceNames(state.active)).map(name => assertCompletedDatabase(name, state.active)))
    return activeSession = state.active
  })
}

export function boundWorkspace() { return activeSession }

export function checkWorkspaceBinding() {
  if (workspaceChanged) throw changedWorkspaceError()
}

export function announceWorkspaceActivation() {
  if (typeof BroadcastChannel === 'undefined') return
  try {
    const channel = new BroadcastChannel(notifications)
    channel.postMessage(true)
    channel.close()
  } catch { /* Focus and persistence checks still detect activation. */ }
}

export function observeWorkspaceActivation(changed: () => void) {
  let listening = true
  const check = () => {
    void readWorkspaceCatalog().then(state => {
      if (listening && activeSession && state.active !== activeSession) { workspaceChanged = true; changed() }
    }).catch(() => undefined)
  }
  let channel: BroadcastChannel | undefined
  try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(notifications) }
  catch { /* Focus and persistence checks still detect activation. */ }
  channel?.addEventListener('message', check)
  window.addEventListener('focus', check)
  window.addEventListener('forma-workspace-changed', changed)
  check()
  return () => {
    listening = false
    channel?.close()
    window.removeEventListener('focus', check)
    window.removeEventListener('forma-workspace-changed', changed)
  }
}

export async function assertWorkspaceSession(id: string): Promise<WorkspaceCatalog> {
  const state = await readWorkspaceCatalog()
  if (state.active !== id) {
    if (id === activeSession) workspaceChanged = true
    globalThis.dispatchEvent?.(new Event('forma-workspace-changed'))
    throw changedWorkspaceError()
  }
  return state
}

export function workspaceMutation<T>(id: string, run: () => Promise<T>): Promise<T> {
  const mutation = async () => {
    const state = await assertWorkspaceSession(id)
    if (!navigator.locks && state.fenced) throw new Error('Workspace write coordination is unavailable in this browser.')
    if (state.fenced) await updateWorkspaceCatalog(current => ({ ...current, revision: current.revision + 1 }))
    return run()
  }
  return navigator.locks ? navigator.locks.request(writeLock, { mode: 'shared' }, mutation) : mutation()
}

export function withWorkspaceMaintenance<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!navigator.locks) throw new Error('This browser cannot coordinate local workspace backup and restoration.')
  return navigator.locks.request(writeLock, { signal }, run)
}

export function withBackupOperation<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!navigator.locks) throw new Error('This browser cannot coordinate local workspace backup and restoration.')
  return navigator.locks.request(operationsLock, { signal }, run)
}
