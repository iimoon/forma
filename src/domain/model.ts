import { z } from 'zod'
import Decimal from 'decimal.js'

const coordinate = z.number().finite().min(-1000).max(1000)
const itemSchema = z.object({
  id: z.string().min(1), description: z.string().min(1).max(20000),
  quantity: z.string().regex(/^\d{1,6}(\.\d{1,4})?$/),
  rateMinor: z.string().regex(/^\d{1,12}$/),
})
export const fixtureSchema = z.object({
  schemaVersion: z.literal(1), id: z.string().min(1), label: z.string(),
  invoiceNumber: z.string().min(1).max(100), client: z.string().min(1).max(2000),
  items: z.array(itemSchema).min(1).max(200), notes: z.string().max(20000),
  sectionOrder: z.array(z.enum(['client', 'items', 'notes', 'payment'])).length(4),
  decorations: z.array(z.object({
    id: z.string().min(1), label: z.string(), x: coordinate, y: coordinate,
    width: z.number().positive().max(300), height: z.number().positive().max(300),
    layer: z.enum(['background', 'foreground']),
    anchor: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('page'), scope: z.enum(['first', 'all']), referenceBox: z.enum(['page', 'printable']) }),
      z.object({ kind: z.literal('section'), sectionId: z.string().min(1), fragment: z.literal('first') }),
    ]),
  })).max(20),
  assets: z.array(z.object({ id: z.string(), mime: z.string(), size: z.number(), source: z.string() })),
}).superRefine((value, ctx) => {
  if (new Set(value.sectionOrder).size !== 4) ctx.addIssue({ code: 'custom', message: 'Section order must contain each section exactly once' })
  if (value.sectionOrder.indexOf('payment') < value.sectionOrder.indexOf('items')) ctx.addIssue({ code: 'custom', message: 'Payment must follow items and totals' })
  for (const list of [value.items, value.decorations, value.assets]) {
    if (new Set(list.map(x => x.id)).size !== list.length) ctx.addIssue({ code: 'custom', message: 'Duplicate source IDs' })
  }
})
export type Fixture = z.infer<typeof fixtureSchema>
export type Decoration = Fixture['decorations'][number]
export type SectionId = Fixture['sectionOrder'][number]

// Spike currency: USD, two decimal places. Round each quantity × minor-unit rate
// HALF_UP to a whole cent, then sum the rounded lines. No tax/discount in M0.
export function lineMinor(item: Fixture['items'][number]): Decimal {
  return new Decimal(item.quantity).mul(item.rateMinor).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
}
export function totalMinor(items: Fixture['items']): Decimal {
  return items.reduce((sum, item) => sum.plus(lineMinor(item)), new Decimal(0))
}
export function money(minor: Decimal): string { return `$${minor.div(100).toFixed(2)}` }

export function assetError(asset: Fixture['assets'][number]): string | undefined {
  // Images are not implemented in M0; report even otherwise valid images.
  if (!['image/png', 'image/jpeg'].includes(asset.mime) || asset.size <= 0 || asset.size > 2_000_000 || !asset.source.startsWith('local:')) return 'Invalid asset: expected local PNG/JPEG of 1–2,000,000 bytes'
  return 'Image assets are not supported by this spike; remove the asset before export'
}
