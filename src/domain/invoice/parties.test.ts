import { expect, it } from 'vitest'
import { applySavedParty, savedPartySchema } from './parties'
import { realDraft } from '../../../tests/fixtures/real-invoices'

it('copies parties and payment details without changing existing currency or prior snapshots', () => {
  const source = realDraft()
  const party = savedPartySchema.parse({ schemaVersion: 1, id: crypto.randomUUID(), revision: 1,
    kind: 'business', details: { name: 'New business', address: 'Address', email: '' }, paymentInstructions: 'Wire transfer',
    currency: 'JPY', archived: false, createdAt: source.createdAt, updatedAt: source.updatedAt })
  const applied = applySavedParty(source, party)
  party.details.name = 'Later edit'
  expect(applied.seller.name).toBe('New business')
  expect(source.seller.name).toBe('Harbor Design Studio')
  expect(applied.currency).toBe('USD')
  expect(applied.paymentInstructions).toBe('Wire transfer')
  expect(() => applySavedParty(source, { ...party, archived: true })).toThrow('active')
})
