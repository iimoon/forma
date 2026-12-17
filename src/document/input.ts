import Decimal from 'decimal.js'
import { z } from 'zod'
import { fixtureSchema, type Fixture } from '../domain/model'
import { partySchema } from '../domain/invoice/model'
import { isCalendarDate } from '../domain/invoice/validation'
import { designSnapshotV2Schema } from '../domain/template/model'
import {rasterSchema} from '../domain/template/resources'
import { financialResultSchema } from '../domain/invoice/financials'

const date = z.string().refine(isCalendarDate, 'Use a valid calendar date.')
const invoiceContentSchema = z.object({
  schemaVersion: z.literal(1), revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  seller: partySchema, client: partySchema, issueDate: date, dueDate: date,
  paymentInstructions: z.string().max(20000), totalMinor: z.string().regex(/^\d{1,19}$/),
  financial: financialResultSchema.optional(),
}).strict().superRefine((invoice, context) => {
  if (!invoice.seller.name.trim() || !invoice.client.name.trim()) context.addIssue({ code: 'custom', message: 'Seller and client names are required.' })
  if (invoice.dueDate < invoice.issueDate) context.addIssue({ code: 'custom', message: 'Due date precedes issue date.' })
})

// Intersection retains legacy fixture validation/default behavior while adding
// optional real content. No changes to the spike schema or arithmetic helpers.
const financialFixtureSchema = fixtureSchema.safeExtend({ items: z.array(fixtureSchema.shape.items.element.extend({ rateMinor: z.string().regex(/^\d{1,13}$/) })).min(1).max(200) })
export const documentInputSchema = z.intersection(z.union([fixtureSchema, financialFixtureSchema]), z.object({ invoice: invoiceContentSchema.optional(), design: designSnapshotV2Schema.optional(),resources:z.array(rasterSchema).max(30).optional() }))
  .superRefine((input, context) => {
    if (input.design && !input.invoice) context.addIssue({ code: 'custom', path: ['design'], message: 'Custom designs require validated real invoice content.' })
    if (!input.invoice?.financial && input.items.some(item => item.rateMinor.length > 12)) context.addIssue({ code: 'custom', path: ['items'], message: 'Legacy rates retain the 12-digit bound.' })
  })
export type DocumentInput = z.infer<typeof documentInputSchema>

export function financialCompatibilityErrors(items: Fixture['items']): string[] {
  const errors: string[] = []
  if (Decimal.precision < 20) errors.push('Financial export requires Decimal precision of at least 20.')
  for (const item of items) {
    // fixtureSchema has already checked unsigned syntax and decimal precision.
    const [whole, fraction = ''] = item.quantity.split('.')
    const scaledQuantity = BigInt(`${whole}${fraction.padEnd(4, '0')}`)
    const scaledProduct = scaledQuantity * BigInt(item.rateMinor)
    if (scaledQuantity === 0n) errors.push(`${item.id}: quantity must be positive.`)
    // Product < 10^16 cents, with at most four fractional digits, is exactly
    // representable at legacy precision 20. Rounded lines <= 10^16 cents and
    // 200-line totals <= 2*10^18 cents also remain exact. Never clamp inputs.
    if (scaledProduct >= 10n ** 20n) errors.push(`${item.id}: exact line product must be below 10000000000000000 cents for compatible export. Reduce the amount explicitly; the draft has not been changed.`)
  }
  return errors
}
