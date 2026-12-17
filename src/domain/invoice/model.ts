import { z } from 'zod'
import { designSnapshotSchema, type DesignSnapshot } from './design'
import { designSnapshotV2Schema, type DesignSnapshotV2 } from '../template/model'
import { currencySchema, financialSettingsSchema, type Currency, type calculateFinancials } from './financials'

const input = (max: number) => z.string().max(max)
export const revisionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
export const timestampSchema = z.string().datetime()
export const partySchema = z.object({ name: input(200), address: input(2000), email: input(254) }).strict()
export type InvoiceParty = z.infer<typeof partySchema>

const draftFields = {
  id: z.string().uuid(), revision: revisionSchema,
  status: z.literal('draft'), createdAt: timestampSchema, updatedAt: timestampSchema,
  invoiceNumber: input(100), seller: partySchema, client: partySchema,
  issueDate: input(10), dueDate: input(10), currency: currencySchema,
  financial: financialSettingsSchema.optional(),
  items: z.array(z.object({
    id: z.string().uuid(), description: input(20000), quantityInput: input(32), unitPriceInput: input(32),
  }).strict()).max(200),
  notes: input(20000), paymentInstructions: input(20000),
}
const draftVersions = z.discriminatedUnion('schemaVersion', [
  z.object({ ...draftFields, schemaVersion: z.literal(1), design: designSnapshotSchema }).strict(),
  z.object({ ...draftFields, schemaVersion: z.literal(2), design: designSnapshotV2Schema }).strict(),
])
export const invoiceDraftSchema = draftVersions.superRefine((draft, context) => {
  if (draft.currency !== 'USD' && !draft.financial) context.addIssue({ code: 'custom', path: ['currency'], message: 'This currency requires versioned financial settings.' })
  if (new Set(draft.items.map(item => item.id)).size !== draft.items.length) {
    context.addIssue({ code: 'custom', path: ['items'], message: 'Item IDs must be unique.' })
  }
  if (Date.parse(draft.updatedAt) < Date.parse(draft.createdAt)) {
    context.addIssue({ code: 'custom', path: ['updatedAt'], message: 'Update time cannot precede creation time.' })
  }
})

// Drafts deliberately retain incomplete or invalid field input. Revision zero
// denotes an uncommitted draft; repositories must return revision >= 1 on commit.
export type InvoiceDraft = z.infer<typeof invoiceDraftSchema>
export type ValidatedInvoiceItem = Readonly<{
  id: string; description: string; quantity: string; rateMinor: string; lineMinor: string
}>
export type ValidatedInvoice = Readonly<{
  id: string; revision: number; status: 'draft';
  createdAt: string; updatedAt: string; invoiceNumber: string;
  seller: Readonly<InvoiceParty>; client: Readonly<InvoiceParty>;
  issueDate: string; dueDate: string; currency: Currency;
  financial?: ReturnType<typeof calculateFinancials>;
  items: readonly ValidatedInvoiceItem[]; totalMinor: string;
  notes: string; paymentInstructions: string;
  calculationVersion: 'usd-line-half-up-v1' | 'currency-discount-tax-half-up-v1'
} & ({ schemaVersion: 1; design: DesignSnapshot } | { schemaVersion: 2; design: DesignSnapshotV2 })>
