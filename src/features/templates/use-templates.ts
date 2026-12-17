import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { FormaDatabase, persistenceFailure } from '../../services/persistence/database'
import { LocalTemplateRepository } from '../../services/persistence/template-repository'

type Listing = Awaited<ReturnType<LocalTemplateRepository['listRecent'] | LocalTemplateRepository['listSummaries']>>
const recent = (repository: LocalTemplateRepository) => repository.listRecent(100)
const summaries = (repository: LocalTemplateRepository) => repository.listSummaries()

function useTemplateListing<T extends Listing>(read: (repository: LocalTemplateRepository) => Promise<T>, attempt: number) {
  type State = T | Extract<Listing, { status: 'failed' }> | { status: 'loading' }
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let active = true, generation = 0
    const database = new FormaDatabase(), repository = new LocalTemplateRepository(database)
    let subscription: { unsubscribe(): void } | undefined
    const publish = (result: State) => { if (active) setState(result) }
    // Opening outside liveQuery also surfaces storage failures before Dexie
    // establishes an observable table dependency (the workspace uses this gate).
    void database.ready().then(() => {
      if (!active) return
      subscription = liveQuery(() => read(repository)).subscribe({
        next: result => { generation++; publish(result) },
        error: error => { generation++; publish({ status: 'failed', failure: persistenceFailure(error) }) },
      })
    }).catch(error => publish({ status: 'failed', failure: persistenceFailure(error) }))
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      const request = ++generation, result = await read(repository)
      if (request === generation) publish(result)
    }
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh)
    return () => { active = false; subscription?.unsubscribe(); database.close(); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [attempt, read])
  return state
}

export function useTemplates(attempt = 0) { return useTemplateListing(recent, attempt) }
export function useTemplateLibrary(attempt = 0) { return useTemplateListing(summaries, attempt) }
