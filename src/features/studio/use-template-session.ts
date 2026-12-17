import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { TemplateSession } from '../../application/templates/template-session'
import { FormaDatabase } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'
import type { PersistenceFailure } from '../../domain/invoice/repository'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'failed'; failure: PersistenceFailure }
  | { status: 'ready'; session: TemplateSession; repository: LocalTemplateRepository }
export function useTemplateSession(id: string, attempt: number) {
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let active = true, session: TemplateSession | undefined
    const database = new FormaDatabase(), repository = new LocalTemplateRepository(database)
    void repository.get(id).then(result => {
      if (!active) return
      if (result.status === 'found') { session = new TemplateSession(repository, result.template); setState({ status: 'ready', session, repository }); void session.checkRemote() }
      else setState(result)
    })
    const subscription = liveQuery(() => repository.get(id)).subscribe({ next: () => { if (session) void session.checkRemote() }, error: () => { if (session) void session.checkRemote() } })
    const check = () => { if (document.visibilityState === 'visible') void session?.checkRemote() }
    window.addEventListener('focus', check); document.addEventListener('visibilitychange', check)
    return () => { active = false; subscription.unsubscribe(); session?.dispose(); database.close(); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check) }
  }, [id, attempt])
  return state
}
