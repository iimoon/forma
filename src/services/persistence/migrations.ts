import type Dexie from 'dexie'
import { normalizeInvoiceNumber } from '../../domain/invoice/numbering'
import { readStoredInvoice } from './stored-invoice'
import { workspaceMarker } from './workspace-native'

export const DATABASE_VERSION = 4
const LEGACY_DATABASE_STORES = Object.freeze({
  invoices: 'id, updatedAt, invoiceNumber',
  recovery: 'invoiceId',
  metadata: 'key',
})
export const DATABASE_STORES = Object.freeze({ ...LEGACY_DATABASE_STORES, invoices: 'id, updatedAt, invoiceNumber, invoiceNumberKey' })

// Keep version 1 for existing databases; version 2 adds only a derived lookup.
// Upgrade transactionally; never clear/delete the database to repair an upgrade.
export function configureSchema(database: Dexie, generatedWorkspace = false): void {
  database.version(1).stores(LEGACY_DATABASE_STORES)
  database.version(2).stores(DATABASE_STORES).upgrade(async transaction => {
    await transaction.table<unknown, string>('invoices').toCollection().modify(raw => {
      try {
        const draft = readStoredInvoice(raw)
        if (typeof raw === 'object' && raw !== null) Object.assign(raw, { invoiceNumberKey: normalizeInvoiceNumber(draft.invoiceNumber) })
      } catch {
        // Preserve malformed/unknown records exactly. Missing index coverage
        // explicitly blocks export context; the workspace reports corruption.
        return false
      }
    })
  })
  // Add stores only. Legacy invoice/checkpoint bytes and number indexes stay intact.
  database.version(3).stores({ ...DATABASE_STORES, templates: 'id, updatedAt', templateRecovery: 'templateId' })
  database.version(4).stores({ ...DATABASE_STORES, templates: 'id, updatedAt', templateRecovery: 'templateId',
    parties: 'id, kind, updatedAt', issued: 'invoiceId', replacements: 'sourceId',
    ...(generatedWorkspace ? { [workspaceMarker]: '' } : {}) })
}
