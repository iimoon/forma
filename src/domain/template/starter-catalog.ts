// The visible catalog is curated independently of historical starter resolution.
export const STARTER_TEMPLATES = [
  { id: 'folio', name: 'Folio', description: 'Warm paper, navy ink and an oversized serif title.', category: 'Editorial stationery', mode: 'freeform' },
  { id: 'obsidian', name: 'Obsidian', description: 'A dark masthead with a separate business-details rail.', category: 'Corporate stationery', mode: 'freeform' },
  { id: 'cobalt', name: 'Cobalt', description: 'Vivid blue typography and an asymmetric editorial layout.', category: 'Creative projects', mode: 'freeform' },
  { id: 'maison', name: 'Maison', description: 'Burgundy letterhead and refined serif typography.', category: 'Boutique stationery', mode: 'freeform' },
  { id: 'signal', name: 'Signal', description: 'Bold typography and a continuous orange spine.', category: 'Studio billing', mode: 'freeform' },
  { id: 'moss', name: 'Moss', description: 'A sage masthead and an open, balanced composition.', category: 'Creative projects', mode: 'freeform' },
  { id: 'grid', name: 'Grid', description: 'A precise architectural grid with a prominent total.', category: 'Itemized billing', mode: 'freeform' },
  { id: 'mono', name: 'Mono', description: 'Compact monochrome billing with fine rules and minimal ink.', category: 'Everyday billing', mode: 'freeform' },
] as const

// Keep old IDs and constructors for bookmarks and independent saved designs.
export const LEGACY_STARTER_TEMPLATES = [
  { id: 'forma-classic', name: 'Forma Classic', description: 'A familiar invoice for everyday billing, with a quiet sage rule and a clear financial table.', category: 'General billing', mode: 'flow' },
  { id: 'editorial', name: 'Editorial', description: 'An open layout with right-aligned client details and rules that follow the content.', category: 'Publishing', mode: 'flow' },
  { id: 'ledger', name: 'Ledger', description: 'A compact table and closely spaced details for invoices with many line items.', category: 'Itemized billing', mode: 'flow' },
  { id: 'field-service', name: 'Field Service', description: 'A narrow masthead and clearly spaced billing details for work on site.', category: 'Service work', mode: 'flow' },
  { id: 'atelier', name: 'Atelier', description: 'Split billing details and an inset table for independent creative studios.', category: 'Creative projects', mode: 'freeform' },
  { id: 'retainer', name: 'Retainer', description: 'A centered serif heading and generous spacing for recurring professional services.', category: 'Recurring work', mode: 'flow' },
  { id: 'statement', name: 'Statement', description: 'A large right-aligned heading and prominent total for short, high-value engagements.', category: 'Consulting', mode: 'flow' },
] as const


export type ApprovedStarterId = typeof STARTER_TEMPLATES[number]['id']
export type LegacyStarterId = typeof LEGACY_STARTER_TEMPLATES[number]['id']
export type CatalogStarterId = ApprovedStarterId | LegacyStarterId

export function starterId(value: string | null): CatalogStarterId | 'blank' {
  if (value === 'blank') return value
  return STARTER_TEMPLATES.find(starter => starter.id === value)?.id
    ?? LEGACY_STARTER_TEMPLATES.find(starter => starter.id === value)?.id
    ?? 'forma-classic'
}
