import { z } from 'zod'
import { partySchema, timestampSchema, type InvoiceDraft } from './model'
import { currencySchema } from './financials'

export const savedPartySchema = z.strictObject({
  schemaVersion: z.literal(1), id: z.string().uuid(), revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  kind: z.enum(['business', 'client']), details: partySchema,
  paymentInstructions: z.string().max(20000), currency: currencySchema,
  archived: z.boolean(), createdAt: timestampSchema, updatedAt: timestampSchema,
}).superRefine((record, context) => {
  if (!record.details.name.trim()) context.addIssue({ code: 'custom', path: ['details', 'name'], message: 'Enter a name.' })
  if (record.details.email && !z.email().safeParse(record.details.email).success) context.addIssue({ code: 'custom', path: ['details', 'email'], message: 'Enter a valid email address.' })
  if (record.updatedAt < record.createdAt) context.addIssue({ code: 'custom', path: ['updatedAt'], message: 'Update precedes creation.' })
})
export type SavedParty = z.infer<typeof savedPartySchema>

export function applySavedParty(draft: InvoiceDraft, input: SavedParty): InvoiceDraft {
  const party = savedPartySchema.parse(input)
  if (party.archived) throw new RangeError('Choose an active saved record.')
  const key = party.kind === 'business' ? 'seller' : 'client'
  // Currency is applied only by the explicit monetary-input confirmation flow.
  return { ...draft, [key]: { ...party.details }, ...(party.kind === 'business' ? { paymentInstructions: party.paymentInstructions } : {}) }
}
