import type { ValidatedInvoice } from '../../domain/invoice/model'
import { calculateLineMinor, calculateTotalMinor } from '../../domain/invoice/money'
import { designSnapshotSchema } from '../../domain/invoice/design'
import { documentInputSchema, type DocumentInput } from '../../document/input'
import { resolveDocument } from '../../document/layout'
import type { TextMeasurer } from '../../document/text'
import { designSnapshotV2Schema } from '../../domain/template/model'
import type {RasterResource} from '../../domain/template/resources'
import { financialResultSchema } from '../../domain/invoice/financials'

export function invoiceRenderInput(invoice: ValidatedInvoice, design?: unknown,resources?:RasterResource[]): DocumentInput {
  if (invoice.schemaVersion === 1) designSnapshotSchema.parse(invoice.design)
  else designSnapshotV2Schema.parse(invoice.design)
  if (![1, 2].includes(invoice.schemaVersion) || invoice.status !== 'draft') throw new Error('Unsupported invoice revision.')
  if (invoice.financial) {
    const result = financialResultSchema.parse(invoice.financial)
    if (result.currency !== invoice.currency || result.totalMinor !== invoice.totalMinor ||
      result.lines.length !== invoice.items.length || result.lines.some((line, index) => {
        const item = invoice.items[index]!
        return line.quantity !== item.quantity || line.rateMinor !== item.rateMinor || line.lineMinor !== item.lineMinor
      })) throw new Error('Financial breakdown differs from the invoice revision.')
  } else if (invoice.currency !== 'USD' || invoice.calculationVersion !== 'usd-line-half-up-v1' ||
      invoice.totalMinor !== calculateTotalMinor(invoice.items) ||
      invoice.items.some(item => item.lineMinor !== calculateLineMinor(item.quantity, item.rateMinor))) {
    throw new Error('Validated invoice amounts do not match its immutable revision.')
  }
  return documentInputSchema.parse({
    schemaVersion: 1, id: invoice.id, label: invoice.invoiceNumber, invoiceNumber: invoice.invoiceNumber,
    ...(resources?.length?{resources}:{}),
    client: invoice.client.name,
    items: invoice.items.map(item => ({ id: item.id, description: item.description, quantity: item.quantity, rateMinor: item.rateMinor })),
    notes: invoice.notes, sectionOrder: invoice.schemaVersion === 1 ? [...invoice.design.sectionOrder] : ['client', 'items', 'notes', 'payment'], assets: [],
    ...(design === undefined && invoice.schemaVersion === 1 ? {} : { design: designSnapshotV2Schema.parse(design ?? invoice.design) }),
    // Fixed, declarative version-1 design accents, identical to the starter
    // fixture preset. These are style data, never a second layout algorithm.
    decorations: [
      { id: 'page-accent', label: 'Page accent', x: 18, y: 12, width: 35, height: 2, layer: 'background', anchor: { kind: 'page', scope: 'all', referenceBox: 'page' } },
      { id: 'section-accent', label: 'Notes accent', x: -5, y: 0, width: 2, height: 16, layer: 'foreground', anchor: { kind: 'section', sectionId: 'notes', fragment: 'first' } },
    ],
    invoice: { schemaVersion: 1, revision: invoice.revision, seller: invoice.seller, client: invoice.client,
      issueDate: invoice.issueDate, dueDate: invoice.dueDate, paymentInstructions: invoice.paymentInstructions, totalMinor: invoice.totalMinor,
      ...(invoice.financial ? { financial: invoice.financial } : {}) },
  })
}

export function resolveInvoice(invoice: ValidatedInvoice, measurer: TextMeasurer, design?: unknown,resources?:RasterResource[]) {
  return resolveDocument(invoiceRenderInput(invoice, design,resources), measurer)
}
