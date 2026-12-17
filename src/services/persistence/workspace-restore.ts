import { activateWorkspace, readWorkspaceCatalog, updateWorkspaceCatalog, workspaceNames } from './workspace-catalog'
import { clearWorkspace, ensureWorkspaceFence, markWorkspaceComplete, openWorkspaceData, type WorkspaceData } from './workspace-data'
import { assertCompletedDatabase } from './workspace-native'
import { announceWorkspaceActivation, assertWorkspaceSession, withBackupOperation, withWorkspaceMaintenance, workspaceSession } from './workspace-session'

export type RestoreDestination = { id: string; revision: number }

export function reviewWorkspace<T>(inspect: (data: WorkspaceData) => Promise<T>, signal?: AbortSignal) {
  return withWorkspaceMaintenance(async () => {
    const bound = await workspaceSession()
    await assertWorkspaceSession(bound)
    const state = await ensureWorkspaceFence()
    const data = await openWorkspaceData(bound)
    try { return { destination: { id: bound, revision: state.revision }, details: await inspect(data) } }
    finally { data.close() }
  }, signal)
}

export function restoreWorkspace(destination: RestoreDestination, load: (data: WorkspaceData) => Promise<void>, signal?: AbortSignal) {
  return withBackupOperation(async () => {
    signal?.throwIfAborted()
    const initial = await assertWorkspaceSession(destination.id)
    if (!initial.fenced || initial.revision !== destination.revision) throw new Error('Local data changed. Review the backup again before restoring.')
    if (initial.previous || initial.cleaning) throw new Error('Resolve the retained recovery workspace before restoring another backup.')
    if (initial.staged) {
      // An interrupted attempt has never been active. Start the next attempt
      // with an empty pair after the user reselects and confirms the file.
      await clearWorkspace(initial.staged.id)
      await updateWorkspaceCatalog(state => ({ ...state, staged: null }))
    }
    const id = crypto.randomUUID()
    await updateWorkspaceCatalog(state => ({ ...state, staged: { id, ready: false } }))
    try {
      const data = await openWorkspaceData(id, true)
      try {
        await load(data)
        signal?.throwIfAborted()
        await markWorkspaceComplete(data, id)
      } finally { data.close() }
      await Promise.all(Object.values(workspaceNames(id)).map(name => assertCompletedDatabase(name, id)))
      await updateWorkspaceCatalog(state => ({ ...state, staged: { id, ready: true } }))
      await withWorkspaceMaintenance(async () => {
        const current = await assertWorkspaceSession(destination.id)
        if (current.revision !== destination.revision) throw new Error('Local data changed during restore. Review the backup again.')
        signal?.throwIfAborted()
        await activateWorkspace(destination.id, id)
        announceWorkspaceActivation()
      }, signal)
    } catch (error) {
      const state = await readWorkspaceCatalog().catch(() => null)
      // Resolve an uncertain commit by consulting the durable pointer. Leave
      // inaccessible catalog state for the next launch instead of deleting data.
      if (state?.active === id) return id
      if (state?.staged?.id === id) {
        await clearWorkspace(id).then(() => updateWorkspaceCatalog(current => ({ ...current, staged: null }))).catch(() => undefined)
      }
      throw error
    }
    return id
  }, signal)
}

export function cleanupRecoveryWorkspace(confirmed: string) {
  return withBackupOperation(async () => {
    await assertWorkspaceSession(await workspaceSession())
    await updateWorkspaceCatalog(state => {
      if (state.previous !== confirmed && state.cleaning !== confirmed) throw new Error('The recovery workspace changed. Review it again.')
      return { ...state, previous: null, cleaning: confirmed }
    })
    await clearWorkspace(confirmed)
    await updateWorkspaceCatalog(state => ({ ...state, cleaning: null }))
  })
}
