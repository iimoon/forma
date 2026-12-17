import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { FormaDatabase, persistenceFailure } from '../../services/persistence/database'
import { LocalInvoiceRepository } from '../../services/persistence/invoice-repository'
import type { InvoiceDraft } from '../../domain/invoice/model'
import type { PersistenceFailure } from '../../domain/invoice/repository'

type WorkspaceState = { status: 'loading' } | { status: 'loaded'; drafts: readonly InvoiceDraft[]; repository: LocalInvoiceRepository }
  | { status: 'failed'; failure: PersistenceFailure }

export function useWorkspace(): WorkspaceState {
  const [state, setState] = useState<WorkspaceState>({ status: 'loading' })
  useEffect(() => {
    let active = true, generation = 0
    const database = new FormaDatabase(), repository = new LocalInvoiceRepository(database)
    const publish = (result: Awaited<ReturnType<LocalInvoiceRepository['listRecent']>>) => {
      if (active) setState(result.status === 'loaded' ? { ...result, repository } : result)
    }
    let subscription: { unsubscribe(): void } | undefined
    // Open outside liveQuery first: missing/blocked IndexedDB can fail before
    // Dexie establishes an observable table dependency. That must surface as a
    // storage error instead of leaving the initial loading state unresolved.
    void database.ready().then(() => {
      if (!active) return
      subscription = liveQuery(() => repository.listRecent(20)).subscribe({
        next: result => { generation++; publish(result) },
        error: error => { generation++; publish({ status: 'failed', failure: persistenceFailure(error) }) },
      })
    }).catch(error => { generation++; publish({ status: 'failed', failure: persistenceFailure(error) }) })
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      const request = ++generation, result = await repository.listRecent(20)
      if (request === generation) publish(result)
    }
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false; subscription?.unsubscribe(); database.close()
      window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return state
}
