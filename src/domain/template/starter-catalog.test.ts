import { expect, it } from 'vitest'
import { STARTER_TEMPLATES, LEGACY_STARTER_TEMPLATES, starterId } from './starter-catalog'
import { starterDesign } from './snapshots'

it('shows the approved starters while preserving historical links and Blank', () => {
  expect(STARTER_TEMPLATES.map(item => item.id)).toEqual(['folio', 'obsidian', 'cobalt', 'maison', 'signal', 'moss', 'grid', 'mono'])
  for (const item of [...STARTER_TEMPLATES, ...LEGACY_STARTER_TEMPLATES]) {
    expect(starterId(item.id)).toBe(item.id)
    expect(starterDesign(item.id, 'retained-link').id).toBe('retained-link')
  }
  expect(starterId('blank')).toBe('blank')
  expect(starterDesign('blank', 'blank').sections).toEqual([])
  expect(starterId(null)).toBe('forma-classic')
  expect(starterId('unknown')).toBe('forma-classic')
})

it.each(STARTER_TEMPLATES)('$name creates independent editable snapshots', ({ id }) => {
  const existing = starterDesign(id, 'existing'), original = structuredClone(existing)
  const next = starterDesign(id, 'new')
  next.page.background = '#abcdef'
  next.sections[0]!.typography.fontSizePt = 8
  if (next.decorations[0]) next.decorations[0].name = 'Independent edit'
  expect(existing).toEqual(original)
  expect(starterDesign(id, 'existing')).toEqual(original)
  expect(existing.decorations.every(element => !element.locked)).toBe(true)
  expect(existing.resources ?? []).toEqual([])
})
