import type { Fixture } from './model'

const base: Fixture = {
  schemaVersion: 1, id: 'single', label: 'Single page', invoiceNumber: 'FM-2026-0042',
  client: 'Bill to\nStudio North\n48 Garden Street, Portland',
  items: Array.from({ length: 5 }, (_, i) => ({ id: `item-${i + 1}`, description: ['Brand discovery', 'Art direction', 'Design system', 'Editorial layout', 'Production handoff'][i] ?? 'Design', quantity: '1', rateMinor: '12500' })),
  notes: 'Thank you for the opportunity to create something considered.\nPlease include the invoice number with your payment.',
  sectionOrder: ['client', 'items', 'notes', 'payment'],
  decorations: [
    { id: 'page-accent', label: 'Page accent', x: 18, y: 12, width: 35, height: 2, layer: 'background', anchor: { kind: 'page', scope: 'all', referenceBox: 'page' } },
    { id: 'section-accent', label: 'Notes accent', x: -5, y: 0, width: 2, height: 16, layer: 'foreground', anchor: { kind: 'section', sectionId: 'notes', fragment: 'first' } },
  ], assets: [],
}
const many = Array.from({ length: 50 }, (_, i) => ({ id: `item-${i + 1}`, description: `Design service ${String(i + 1).padStart(2, '0')} — production and review`, quantity: i % 3 === 0 ? '1.5' : '1', rateMinor: '8500' }))
export const fixtures: Fixture[] = [
  base,
  { ...base, id: 'fifty', label: '50 line items', items: many },
  { ...base, id: 'multiline', label: 'Multiline descriptions', items: many.slice(0, 18).map(item => ({ ...item, description: `${item.description}\nDetailed creative exploration, accessibility review, implementation guidance and revisions for a carefully considered final deliverable.` })) },
  { ...base, id: 'boundary', label: 'Page boundary', items: many.slice(0, 24) },
  { ...base, id: 'critical', label: 'Critical overlap', decorations: [...base.decorations, { id: 'amount-cover', label: 'Amount cover', x: 133, y: 10, width: 40, height: 13, layer: 'foreground', anchor: { kind: 'section', sectionId: 'totals', fragment: 'first' } }] },
  { ...base, id: 'failure', label: 'Failures & diagnostics', client: `${base.client}\nUnsupported: 漢字 🧾`, items: [{ ...many[0]!, description: 'Oversized row\n'.repeat(100) }], assets: [{ id: 'unsafe', mime: 'image/svg+xml', size: 400, source: 'https://example.invalid/unsafe.svg' }], decorations: [...base.decorations, { ...base.decorations[1]!, id: 'orphan', label: 'Missing anchor', anchor: { kind: 'section', sectionId: 'deleted', fragment: 'first' } }, { ...base.decorations[0]!, id: 'outside', label: 'Margin intrusion', x: 205 }] },
]
export function getFixture(id: string): Fixture { return structuredClone(fixtures.find(f => f.id === id) ?? base) }
