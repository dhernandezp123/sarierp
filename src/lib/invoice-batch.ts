import type { SupabaseClient } from '@supabase/supabase-js'
import type { Invoice } from './invoice-list'
import { readAllReportRows, readReportRowsByIds } from './report-query'
import { buildInvoicePdfData, type InvoiceCompanySettings, type InvoiceDocument, type InvoiceDocumentItem } from './invoice-pdf-data'
import { loadCurrentCompanySettings } from './company-settings'

export const INVOICE_BATCH_LIMIT = 100
export type InvoiceBatchRange = {
  mode: 'number' | 'date'; from: string; to: string; series: string; clientId: string; includeVoided: boolean
}
type BatchInvoiceRow = Pick<Invoice, 'id' | 'invoice_number' | 'invoice_type' | 'status' | 'issue_date' | 'cliente_id' | 'cliente_nombre' | 'total' | 'currency'>
export function invoiceSequence(number: string | null) {
  const match = /^(\d{3}-\d{3}-\d{2})-(\d{8})$/.exec(number || '')
  return match ? { series: match[1], sequence: Number(match[2]) } : null
}

/** Returns a user-facing message when the range cannot be queried, or null when it is valid. */
export function invoiceBatchRangeError(range: InvoiceBatchRange): string | null {
  const from = range.from.trim(), to = range.to.trim()
  if (range.mode === 'number') {
    if (!/^\d{3}-\d{3}-\d{2}$/.test(range.series) || !/^\d{1,8}$/.test(from) || !/^\d{1,8}$/.test(to) || Number(from) < 1 || Number(from) > Number(to)) {
      return 'Selecciona una serie y un rango de correlativos válido, de menor a mayor.'
    }
  } else {
    const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
    if (!validDate(from) || !validDate(to) || from > to) return 'Selecciona un rango de fechas válido, de menor a mayor.'
  }
  return null
}

/** Rows of a valid range, without the per-file limit, so the UI can show the real count. */
export function matchInvoiceBatch<T extends BatchInvoiceRow>(rows: T[], range: InvoiceBatchRange) {
  const from = range.from.trim(), to = range.to.trim()
  const selected = rows.filter(row => {
    if (row.invoice_type !== 'Factura' || row.status === 'Borrador' || !row.invoice_number || (!range.includeVoided && row.status === 'Anulada') || (range.clientId && row.cliente_id !== range.clientId)) return false
    const parsed = invoiceSequence(row.invoice_number)
    return range.mode === 'number'
      ? parsed?.series === range.series && parsed.sequence >= Number(from) && parsed.sequence <= Number(to)
      : Boolean(row.issue_date && row.issue_date >= from && row.issue_date <= to)
  }).sort((a, b) => (a.invoice_number || '').localeCompare(b.invoice_number || '', 'en', { numeric: true }) || a.id.localeCompare(b.id))
  const missing = range.mode === 'number' ? Number(to) - Number(from) + 1 - new Set(selected.map(row => row.invoice_number)).size : 0
  return { selected, missing }
}

export function selectInvoiceBatch<T extends BatchInvoiceRow>(rows: T[], range: InvoiceBatchRange) {
  const error = invoiceBatchRangeError(range)
  if (error) throw new Error(error)
  const result = matchInvoiceBatch(rows, range)
  if (result.selected.length > INVOICE_BATCH_LIMIT) throw new Error(`El lote supera ${INVOICE_BATCH_LIMIT} facturas. Reduce el rango.`)
  return result
}

export async function loadInvoiceBatch(client: SupabaseClient, tenantId: string, range: InvoiceBatchRange, isCurrent: () => boolean) {
  // Validate before making requests, then select from a fresh, fully paginated list.
  selectInvoiceBatch([], range)
  const rows = await readAllReportRows<BatchInvoiceRow>((from, to) => client.from('invoices')
    .select('id,invoice_number,invoice_type,status,issue_date,cliente_id,cliente_nombre,total,currency')
    .eq('tenant_id', tenantId).is('deleted_at', null).eq('invoice_type', 'Factura').order('id').range(from, to), { label: 'facturas del lote', isCurrent })
  const { selected, missing } = selectInvoiceBatch(rows, range)
  if (!selected.length) throw new Error('No hay facturas emitidas para este rango y filtros.')
  const ids = selected.map(row => row.id)
  const [documents, items, settings] = await Promise.all([
    readReportRowsByIds<InvoiceDocument>(ids, (batch, from, to) => client.from('invoices').select('*').eq('tenant_id', tenantId).is('deleted_at', null).in('id', batch).order('id').range(from, to), { label: 'documentos del lote', isCurrent }),
    readReportRowsByIds<InvoiceDocumentItem & { invoice_id: string }>(ids, (batch, from, to) => client.from('invoice_items').select('*').in('invoice_id', batch).order('sort_order').order('id').range(from, to), { label: 'líneas del lote', isCurrent }),
    loadCurrentCompanySettings<InvoiceCompanySettings>(client),
  ])
  if (!isCurrent()) throw new Error('Carga reemplazada')
  if (settings.error) throw new Error('No se pudo cargar la configuración de la empresa.')
  const byId = new Map(documents.map(row => [row.id, row]))
  const data = selected.map(row => {
    const document = byId.get(row.id)
    const lines = items.filter(item => item.invoice_id === row.id)
    if (!document || !lines.length || document.invoice_type !== 'Factura' || document.status !== row.status || document.invoice_number !== row.invoice_number || document.issue_date !== row.issue_date || document.cliente_id !== row.cliente_id || Number(document.total) !== Number(row.total)) {
      throw new Error('Una factura cambió o no se pudo cargar completa. Vuelve a preparar el lote.')
    }
    return buildInvoicePdfData(document, lines, settings.data)
  })
  return { data, missing }
}
