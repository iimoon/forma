import { invoiceDraftSchema, type InvoiceDraft } from './model'
import { readDesignSnapshot } from '../template/compatibility'
import { designSnapshotV2Schema, type DesignSnapshotV2 } from '../template/model'

export function invoiceDesign(draft: InvoiceDraft): DesignSnapshotV2 {
  return { ...readDesignSnapshot(draft.design), id: `invoice-${draft.id}` }
}
export function withInvoiceDesign(draft: InvoiceDraft, design: DesignSnapshotV2): InvoiceDraft {
  return invoiceDraftSchema.parse({ ...draft, schemaVersion: 2, design: designSnapshotV2Schema.parse({ ...design, id: `invoice-${draft.id}` }) })
}
