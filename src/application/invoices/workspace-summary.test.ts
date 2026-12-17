import { expect, it } from 'vitest'
import { realDraft } from '../../../tests/fixtures/real-invoices'
import { workspaceSummary } from './workspace-summary'

it('summarizes persisted draft values without requiring export-ready content', () => {
  const draft = realDraft(), before = JSON.stringify(draft)
  expect(workspaceSummary(draft)).toEqual({ number: 'REAL-2026-001', client: 'Willow Publishing', totalMinor: '10624' })
  expect(JSON.stringify(draft)).toBe(before)
  draft.seller.name = ''; draft.dueDate = ''; draft.items[0]!.description = ''
  expect(workspaceSummary(draft).totalMinor).toBe('10624')
  expect(JSON.stringify(realDraft())).toBe(before)
})
it('never treats incomplete/invalid/empty financial input as zero or a partial total', () => {
  const draft = realDraft()
  for (const quantity of ['', '1.', '-1', '0', '1e2']) {
    draft.items[0]!.quantityInput = quantity
    expect(workspaceSummary(draft).totalMinor).toBeNull()
  }
  draft.items.push({ ...draft.items[0]!, id: crypto.randomUUID(), quantityInput: '1', unitPriceInput: '100' })
  expect(workspaceSummary(draft).totalMinor).toBeNull()
  draft.items = []
  expect(workspaceSummary(draft).totalMinor).toBeNull()
  draft.invoiceNumber = ' '; draft.client.name = ''
  expect(workspaceSummary(draft)).toMatchObject({ number: 'Untitled invoice', client: 'Client not added' })
})
it('preserves exact zero prices and large domain totals without binary floating point', () => {
  const draft = realDraft()
  draft.items[0]!.unitPriceInput = '0'
  expect(workspaceSummary(draft).totalMinor).toBe('0')
  draft.items[0]!.quantityInput = '999999.1234'; draft.items[0]!.unitPriceInput = '9999999901.58'
  expect(workspaceSummary(draft).totalMinor).toBe('999999113558008627')
})
