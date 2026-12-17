import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { realDraft } from '../../../tests/fixtures/real-invoices'
import type { InvoiceRepository } from '../../domain/invoice/repository'
import { createTextMeasurer } from '../../document/text'
import { prepareInvoiceExport } from './prepare-export'

const measurer = createTextMeasurer(new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')))
function repository() {
  const draft = realDraft(), failure = { status: 'failed' as const, failure: { code: 'storage' as const, message: 'Unavailable' } }
  const repo: InvoiceRepository = {
    getExportContext: vi.fn<InvoiceRepository['getExportContext']>(async (_id, expectedRevision) => expectedRevision === draft.revision ? { status: 'ready', draft, conflictingInvoiceNumbers: [] } : { status: 'conflict', expectedRevision, actualRevision: draft.revision }),
    get: vi.fn<InvoiceRepository['get']>(async () => ({ status: 'found', draft })),
    listRecent: vi.fn<InvoiceRepository['listRecent']>(async () => ({ status: 'loaded', drafts: [draft] })),
    save: async () => failure, create: async () => failure, duplicate: async () => failure, delete: async () => failure, getRecovery: async () => ({ status: 'missing' }),
  }
  return { repo, draft }
}
describe('committed revision export preparation', () => {
  it('reads and validates a detached immutable revision and uses the shared renderer', async () => {
    const { repo, draft } = repository(), prepared = await prepareInvoiceExport(repo, draft.id, 7, measurer)
    draft.notes = 'Changed after preparation'
    expect(prepared.invoice.notes).not.toBe(draft.notes)
    expect(Object.isFrozen(prepared.invoice)).toBe(true)
    expect(prepared.document.invoice?.revision).toBe(7)
    expect(prepared.document.pages.length).toBeGreaterThan(0)
  })
  it('blocks stale or deleted revisions and storage failures', async () => {
    const { repo, draft } = repository()
    await expect(prepareInvoiceExport(repo, draft.id, 6, measurer)).rejects.toThrow('changed')
    repo.getExportContext = async (_id, expectedRevision) => ({ status: 'conflict', expectedRevision, actualRevision: null })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('deleted')
    repo.getExportContext = async () => ({ status: 'failed', failure: { code: 'unavailable', message: 'Unavailable' } })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('Unavailable')
  })
  it('blocks duplicate numbers with fresh other-invoice context and failed scans', async () => {
    const { repo, draft } = repository()
    repo.getExportContext = async () => ({ status: 'ready', draft, conflictingInvoiceNumbers: [draft.invoiceNumber] })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('used by another')
    repo.getExportContext = async () => ({ status: 'failed', failure: { code: 'invalid-record', message: 'Malformed record retained' } })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('Malformed')
  })
  it('does not load or impose a cap on the recent-invoice list for export', async () => {
    const { repo, draft } = repository()
    repo.listRecent = vi.fn(async () => { throw new Error('Export must not scan the workspace') })
    expect((await prepareInvoiceExport(repo, draft.id, 7, measurer)).invoice.id).toBe(draft.id)
    expect(repo.listRecent).not.toHaveBeenCalled()
  })
  it('rejects a repository context that does not match the requested identity or revision', async () => {
    const { repo, draft } = repository()
    repo.getExportContext = async () => ({ status: 'ready', draft: { ...draft, revision: 8 }, conflictingInvoiceNumbers: [] })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('changed')
    repo.getExportContext = async () => ({ status: 'ready', draft: { ...draft, id: crypto.randomUUID() }, conflictingInvoiceNumbers: [] })
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('changed')
  })
  it('preserves domain and rendering compatibility gates', async () => {
    const { repo, draft } = repository()
    draft.items[0]!.quantityInput = '1.'
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('quantity')
    draft.items[0]!.quantityInput = '1'; draft.notes = '漢字'
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('missing-glyph')
    draft.notes = ''; draft.items[0]!.quantityInput = '999999.1234'; draft.items[0]!.unitPriceInput = '9999999901.58'
    await expect(prepareInvoiceExport(repo, draft.id, 7, measurer)).rejects.toThrow('exact line product')
  })
})
