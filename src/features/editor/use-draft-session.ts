import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { useNavigate } from 'react-router-dom'
import { DraftSession } from '../../application/invoices/draft-session'
import { FormaDatabase, persistenceFailure } from '../../services/persistence/database'
import { LocalInvoiceRepository } from '../../services/persistence/invoice-repository'
import type { PersistenceFailure } from '../../domain/invoice/repository'

type Hydration = { status: 'loading' } | { status: 'missing' } | { status: 'failed'; failure: PersistenceFailure }
  | { status: 'ready'; session: DraftSession; repository: LocalInvoiceRepository }

export function useDraftSession(id: string, attempt: number): Hydration {
  const navigate = useNavigate()
  const [state, setState] = useState<Hydration>({ status: 'loading' })
  useEffect(() => {
    let active = true, session: DraftSession | undefined
    const database = new FormaDatabase(), repository = new LocalInvoiceRepository(database)
    const hydrate = async () => {
      await database.ready()
      if (await database.issued.get(id)) { if (active) await navigate('/app/invoices/' + id, { replace: true }); return }
      const result = await repository.get(id)
      if (!active) return
      if (result.status === 'found') {
        session = new DraftSession(repository, result.draft)
        setState({ status: 'ready', session, repository })
        void session.checkRemote()
      } else setState(result)
    }
    void hydrate().catch(error => { if (active) setState({ status: 'failed', failure: persistenceFailure(error) }) })
    // Dexie observes actual committed changes across tabs, including deletion.
    // Reads never write, refresh local content, or bypass revision checks.
    const subscription = liveQuery(() => repository.get(id)).subscribe({
      next: () => { if (active && session) void session.checkRemote() },
      error: () => { if (active && session) void session.checkRemote() },
    })
    const check = () => { if (document.visibilityState === 'visible') void session?.checkRemote() }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      active = false; subscription.unsubscribe(); session?.dispose(); database.close()
      window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check)
    }
  }, [id, attempt, navigate])
  return state
}
