import type { InvoiceRepository } from '../../domain/invoice/repository'
import { validateInvoice } from '../../domain/invoice/validation'
import { resolveInvoice } from './render-input'
import type { TextMeasurer } from '../../document/text'
import {hydrateAssets} from '../../services/persistence/assets'
import {loadDesignFontSet} from '../../document/font-resources'

// Export never uses form state as if it were committed. Read storage again and
// validate a detached frozen revision with fresh number-conflict context.
export async function readExportRevision(repository: InvoiceRepository, id: string, expectedRevision: number) {
  const result = await repository.getExportContext(id, expectedRevision)
  if (result.status === 'failed') throw new Error(result.failure.message)
  if (result.status === 'conflict' || result.draft.id !== id || result.draft.revision !== expectedRevision) throw new Error('This draft changed in another tab or was deleted. Resolve the conflict before exporting.')
  const validated = validateInvoice(result.draft, { conflictingInvoiceNumbers: result.conflictingInvoiceNumbers })
  if (!validated.ok) throw new Error(validated.issues.map(issue => issue.message).join(' '))
  return validated.invoice
}

export async function prepareInvoiceExport(repository: InvoiceRepository, id: string, expectedRevision: number, measurer: TextMeasurer) {
  const invoice = await readExportRevision(repository, id, expectedRevision)
  const resources=await hydrateAssets(invoice.design.schemaVersion===2?invoice.design.resources:[],true)
  const selected=await loadDesignFontSet(invoice.design.schemaVersion===2?invoice.design:undefined,measurer)
  const document = resolveInvoice(invoice, selected.measurer,undefined,resources)
  const errors = document.diagnostics.filter(diagnostic => diagnostic.severity === 'error')
  if (errors.length) throw new Error(errors.map(error => error.message).join(' '))
  return { invoice, document }
}
