import { expect, it } from 'vitest'
import { realDraft } from '../../../tests/fixtures/real-invoices'
import { readStoredInvoice, storedInvoice } from './stored-invoice'

it('indexes normalized numbers without changing raw draft input or exposing storage fields', () => {
  const draft = { ...realDraft(), invoiceNumber: '  Straße-été  ' }, before = JSON.stringify(draft)
  const stored = storedInvoice(draft)
  expect(stored.invoiceNumberKey).toBe('STRASSE-ÉTÉ')
  expect(stored.invoiceNumber).toBe('  Straße-été  ')
  expect(readStoredInvoice(stored)).toEqual(draft)
  expect(JSON.stringify(draft)).toBe(before)
  expect(readStoredInvoice(draft)).toEqual(draft)
})
it('rejects corrupt keys, unsupported fields/versions and uncommitted stored records', () => {
  const draft = realDraft()
  expect(() => readStoredInvoice({ ...storedInvoice(draft), invoiceNumberKey: 'WRONG' })).toThrow()
  expect(() => readStoredInvoice({ ...storedInvoice(draft), extra: 'Unknown data' })).toThrow()
  expect(() => readStoredInvoice({ ...storedInvoice(draft), schemaVersion: 99 })).toThrow()
  expect(() => readStoredInvoice({ ...draft, revision: 0 })).toThrow()
})
