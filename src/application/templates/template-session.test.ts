import { afterEach, expect, it, vi } from 'vitest'
import { TemplateSession } from './template-session'
import type { TemplateRepository, TemplateWriteResult } from '../../domain/template/repository'
import type { TemplateRecord } from '../../domain/template/model'
import { starterDesign } from '../../domain/template/snapshots'

const record = (): TemplateRecord => ({ schemaVersion: 1, id: '00000000-0000-4000-8000-000000000001', name: 'Saved', revision: 1, createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z', design: starterDesign('forma-classic', 'design') })
function repository(save: TemplateRepository['save'], get: TemplateRepository['get'] = async () => ({ status: 'found', template: record() })): TemplateRepository {
  return { save, get, create: async () => { throw new Error('Unused') }, listRecent: async () => ({ status: 'loaded', templates: [] }), delete: async () => ({ status: 'deleted' }), getRecovery: async () => ({ status: 'missing' }) }
}
afterEach(() => vi.useRealTimers())
it('never reports saved before commit and preserves edits made during a transaction', async () => {
  vi.useFakeTimers()
  let release!: (value: TemplateWriteResult) => void, calls = 0
  const repo = repository(async template => {
    if (++calls === 1) return new Promise<TemplateWriteResult>(resolve => { release = resolve })
    return { status: 'committed', template: { ...template, revision: template.revision + 1 } }
  })
  const session = new TemplateSession(repo, record(), 20)
  session.edit(value => ({ ...value, name: 'First edit' }))
  await vi.advanceTimersByTimeAsync(25)
  expect(session.getSnapshot().save.status).toBe('saving')
  session.edit(value => ({ ...value, name: 'Newer edit' }))
  release({ status: 'committed', template: { ...record(), name: 'First edit', revision: 2 } })
  await session.flush()
  expect(session.getSnapshot()).toMatchObject({ dirty: false, template: { name: 'Newer edit', revision: 3 }, save: { status: 'saved' } })
  session.dispose()
})
it('keeps failed edits, retries explicitly and pauses on remote conflict', async () => {
  let failed = true
  const repo = repository(async template => failed ? { status: 'failed', failure: { code: 'quota', message: 'Full' } } : { status: 'committed', template: { ...template, revision: 2 } }, async () => ({ status: 'found', template: { ...record(), revision: 3 } }))
  const session = new TemplateSession(repo, record(), 10000)
  session.edit(value => ({ ...value, name: 'Retain this' }))
  expect(await session.flush()).toBe(false)
  expect(session.getSnapshot()).toMatchObject({ dirty: true, template: { name: 'Retain this' }, save: { status: 'failed' } })
  failed = false; expect(await session.retry()).toBe(true)
  await session.checkRemote()
  expect(session.getSnapshot().save.status).toBe('conflict')
  expect(await session.retry()).toBe(false)
  session.dispose()
})
it('does not discard a new edit made after reload consent while the read is pending', async () => {
  let release!: (value: Awaited<ReturnType<TemplateRepository['get']>>) => void
  const session = new TemplateSession(repository(async template => ({ status: 'committed', template }), () => new Promise(resolve => { release = resolve })), record(), 10000)
  const reload = session.reload()
  session.edit(value => ({ ...value, name: 'Typed during reload' }))
  release({ status: 'found', template: { ...record(), name: 'Remote' } })
  expect(await reload).toBe(false)
  expect(session.getSnapshot().template.name).toBe('Typed during reload')
  session.dispose()
})
