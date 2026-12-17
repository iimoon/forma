import { expect, it } from 'vitest'
import { DesignHistory, executeDesignCommand } from './design-history'
import { starterDesign } from '../domain/template/snapshots'
import { withInvoiceDesign } from '../domain/invoice/design-editing'
import { realDraft } from '../../tests/fixtures/real-invoices'
import { duplicateInvoiceDraft } from '../domain/invoice/draft'
import { validateInvoice } from '../domain/invoice/validation'

it('coalesces a property editing group, preserves detached snapshots and restores through undo/redo', () => {
  const history = new DesignHistory(), initial = starterDesign('forma-classic', 'source')
  const one = history.apply(initial, { kind: 'set-page', page: { ...initial.page, background: '#eeeeee' } }, 'Paper', 'paper')
  const two = history.apply(one, { kind: 'set-page', page: { ...one.page, background: '#dddddd' } }, 'Paper', 'paper')
  expect(history.undo()).toEqual(initial)
  expect(history.canUndo).toBe(false)
  expect(history.redo()).toEqual(two)
  two.page.background = '#ffffff'
  expect(history.undo()).toEqual(initial)
  expect(initial.page.background).toBe('#ffffff')
})
it('bounds history, clears redo on a new command and rejects invalid ordering', () => {
  const history = new DesignHistory(); let design = starterDesign('forma-classic', 'source')
  for (let index = 0; index < 40; index++) design = history.apply(design, { kind: 'set-page', page: { ...design.page, margins: { ...design.page.margins, left: index } } }, 'Margin')
  let count = 0; while (history.undo()) count++
  expect(count).toBe(30)
  history.apply(design, { kind: 'set-page', page: { ...design.page, background: '#eeeeee' } }, 'Paper')
  expect(history.canRedo).toBe(false)
  expect(() => executeDesignCommand(design, { kind: 'reorder-sections', ids: [] })).toThrow()
  expect(() => executeDesignCommand(design, { kind: 'reorder-sections', ids: design.sections.map(section => section.id).reverse() })).toThrow()
  history.clear(); expect(history.canUndo).toBe(false)
})
it('removes attached objects in the same reversible section command', () => {
  const original = starterDesign('forma-classic', 'source'), history = new DesignHistory()
  const next = history.apply(original, { kind: 'remove-section', id: 'notes' }, 'Remove notes')
  expect(next.decorations.some(decoration => decoration.id === 'section-accent')).toBe(false)
  expect(history.undo()).toEqual(original)
})
it('upgrades only on explicit design editing and duplicates independent v2 snapshots', () => {
  const legacy = realDraft(), upgraded = withInvoiceDesign(legacy, starterDesign('editorial', 'chosen'))
  expect(legacy.schemaVersion).toBe(1)
  expect(upgraded.schemaVersion).toBe(2)
  expect(upgraded.items).toEqual(legacy.items)
  const copy = duplicateInvoiceDraft(upgraded, { id: '00000000-0000-4000-8000-000000000099', invoiceNumber: 'COPY-001', timestamp: legacy.updatedAt }, ['00000000-0000-4000-8000-000000000098'])
  expect(copy.schemaVersion).toBe(2)
  expect(copy.design.id).not.toBe(upgraded.design.id)
  if (copy.design.schemaVersion !== 2 || upgraded.design.schemaVersion !== 2) throw new Error('Expected v2.')
  copy.design.page.background = '#eeeeee'
  expect(upgraded.design.page.background).toBe('#ffffff')
  const validated = validateInvoice(upgraded, { conflictingInvoiceNumbers: [] })
  expect(validated.ok).toBe(true)
  if (!validated.ok || validated.invoice.schemaVersion !== 2) throw new Error('Expected v2 invoice.')
  expect(Object.isFrozen(validated.invoice.design.sections[0]!.typography)).toBe(true)
})
