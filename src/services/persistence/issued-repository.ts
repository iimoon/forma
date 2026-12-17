import { z } from 'zod'
import { invoiceDraftSchema, timestampSchema, type InvoiceDraft } from '../../domain/invoice/model'
import { validateInvoice } from '../../domain/invoice/validation'
import { normalizeInvoiceNumber } from '../../domain/invoice/numbering'
import { FormaDatabase } from './database'
import { readStoredInvoice } from './stored-invoice'
import { LocalInvoiceRepository } from './invoice-repository'

export const issuedSchema = z.strictObject({
  schemaVersion: z.literal(1), invoiceId: z.string().uuid(), sourceRevision: z.number().int().positive(),
  snapshot: invoiceDraftSchema, issuedAt: timestampSchema, calculationVersion: z.string().max(80),
  pdf: z.union([z.instanceof(Uint8Array), z.instanceof(Blob)]), pdfBytes: z.number().int().positive().max(32 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), documentKey: z.string().min(1),
}).superRefine((record, context) => {
  const length = record.pdf instanceof Blob ? record.pdf.size : record.pdf.byteLength
  if (record.invoiceId !== record.snapshot.id || record.sourceRevision !== record.snapshot.revision || length !== record.pdfBytes) context.addIssue({ code: 'custom', message: 'Issued revision integrity mismatch.' })
  const validated = validateInvoice(record.snapshot, { conflictingInvoiceNumbers: [] })
  if (!validated.ok || validated.invoice.calculationVersion !== record.calculationVersion) context.addIssue({ code: 'custom', message: 'Issued financial semantics are invalid.' })
})
export const voidSchema = z.strictObject({ key: z.string(), invoiceId: z.string().uuid(), voidedAt: timestampSchema, reason: z.string().trim().min(1).max(500) })
export const replacementSchema = z.strictObject({ sourceId: z.string().uuid(), targetId: z.string().uuid(), createdAt: timestampSchema })
export async function pdfHash(pdf: Blob) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await pdf.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join('')
}

export class IssuedRepository {
  constructor(readonly database: FormaDatabase) {}

  async get(id: string) {
    await this.database.ready()
    await this.database.verifyActiveWorkspace()
    const raw = await this.database.issued.get(id)
    if (raw === undefined) return null
    const record = issuedSchema.parse(raw)
    const pdf = record.pdf instanceof Blob ? record.pdf : new Blob([new Uint8Array(record.pdf)], { type: 'application/pdf' })
    if (record.invoiceId !== id || await pdfHash(pdf) !== record.sha256) throw new Error('The archived PDF failed its integrity check. Preserve local storage and restore a verified backup.')
    return { ...record, pdf }
  }

  async issue(snapshot: InvoiceDraft, pdf: Blob, documentKey: string) {
    const input = invoiceDraftSchema.parse(snapshot)
    if (pdf.size === 0 || pdf.size > 32 * 1024 * 1024 || await pdf.slice(0, 5).text() !== '%PDF-') throw new Error('The reviewed PDF is missing or exceeds the 32 MiB archive limit.')
    const validated = validateInvoice(input, { conflictingInvoiceNumbers: [] })
    if (!validated.ok) throw new Error('Complete the invoice before issuing.')
    const record = issuedSchema.parse({ schemaVersion: 1, invoiceId: input.id, sourceRevision: input.revision,
      snapshot: input, issuedAt: new Date().toISOString(), calculationVersion: validated.invoice.calculationVersion,
      pdf: new Uint8Array(await pdf.arrayBuffer()), pdfBytes: pdf.size, sha256: await pdfHash(pdf), documentKey })
    await this.database.ready()
    await this.database.write([this.database.invoices, this.database.issued, this.database.metadata], async () => {
      const current = readStoredInvoice(await this.database.invoices.get(input.id))
      if (JSON.stringify(current) !== JSON.stringify(input)) throw new Error('The invoice changed. Prepare issuance again.')
      if (await this.database.issued.get(input.id)) throw new Error('This invoice has already been issued.')
      const key = normalizeInvoiceNumber(input.invoiceNumber)
      const total = await this.database.invoices.count(), indexed = await this.database.invoices.orderBy('invoiceNumberKey').count()
      if (total !== indexed) throw new Error('Invoice-number lookup is incomplete. Preserve the existing records.')
      const matches = await this.database.invoices.where('invoiceNumberKey').equals(key).limit(2).toArray()
      if (matches.length !== 1 || readStoredInvoice(matches[0]).id !== input.id) throw new Error('Invoice number is already used.')
      await this.database.metadata.put({ key: `used-number:${key}`, kind: 'number' })
      await this.database.issued.add(record)
    })
    return record
  }

  async void(id: string, reason: string) {
    const entry = voidSchema.parse({ key: `void:${id}`, invoiceId: id, reason, voidedAt: new Date().toISOString() })
    await this.database.ready()
    await this.database.write([this.database.issued, this.database.metadata], async () => {
      if (!await this.database.issued.get(id)) throw new Error('Only issued invoices can be voided.')
      if (await this.database.metadata.get(entry.key)) throw new Error('This invoice is already void.')
      await this.database.metadata.add(entry)
    })
  }

  async replacement(id: string) {
    await this.database.ready()
    return this.database.write([this.database.invoices, this.database.issued, this.database.metadata, this.database.recovery, this.database.replacements], async () => {
      const source = issuedSchema.parse(await this.database.issued.get(id))
      const current = readStoredInvoice(await this.database.invoices.get(id))
      if (JSON.stringify(current) !== JSON.stringify(source.snapshot)) throw new Error('The issued source failed its snapshot integrity check.')
      if (!await this.database.metadata.get(`void:${id}`)) throw new Error('Void the original before creating its replacement.')
      const existing = await this.database.replacements.get(id)
      if (existing !== undefined) return replacementSchema.parse(existing).targetId
      const targetId = crypto.randomUUID(), now = new Date()
      const result = await new LocalInvoiceRepository(this.database).duplicate({ sourceId: id, expectedRevision: source.sourceRevision,
        id: targetId, itemIds: source.snapshot.items.map(() => crypto.randomUUID()), timestamp: now.toISOString(), numberingYear: now.getFullYear() })
      if (result.status !== 'committed') throw new Error('Replacement could not be created. Retry after resolving storage or revision conflicts.')
      await this.database.replacements.add({ sourceId: id, targetId, createdAt: now.toISOString() })
      return targetId
    })
  }
}
