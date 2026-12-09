import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import * as renderer from '@react-pdf/renderer'
import loadTs from './load-ts.mjs'

const { selectInvoiceBatch, matchInvoiceBatch, invoiceBatchRangeError, loadInvoiceBatch } = loadTs('src/lib/invoice-batch.ts')
const { buildInvoicePdfData } = loadTs('src/lib/invoice-pdf-data.ts')
const { InvoiceBatchPdf } = loadTs('src/components/pdf/invoice-batch-pdf.tsx')
const row = (sequence, patch = {}) => ({ id: String(sequence), invoice_number: `002-001-01-${String(sequence).padStart(8, '0')}`, invoice_type: 'Factura', status: 'Enviada', issue_date: '2026-12-09', cliente_id: 'client', cliente_nombre: 'Cliente ficticio', currency: 'HNL', total: 115, ...patch })
const range = { mode: 'number', series: '002-001-01', from: '1', to: '5', clientId: '', includeVoided: false }

test('batch includes endpoints, sorts, isolates series, excludes drafts, notes and voids, and counts gaps', () => {
  const rows = [row(5), row(1), row(2, { status: 'Anulada' }), row(3, { status: 'Borrador' }), row(4, { invoice_type: 'Proforma' }), row(2, { invoice_number: '003-001-01-00000002' })]
  const result = selectInvoiceBatch(rows, range)
  assert.deepEqual(result.selected.map(r => r.id), ['1', '5'])
  assert.equal(result.missing, 3)
  assert.equal(selectInvoiceBatch(rows, { ...range, includeVoided: true }).selected.length, 3)
  assert.equal(selectInvoiceBatch(rows, { ...range, clientId: 'other' }).selected.length, 0)
})

test('date ranges include both endpoints across series and reject reversed, invalid and oversized ranges', () => {
  const dates = { ...range, mode: 'date', from: '2026-12-01', to: '2026-12-09' }
  assert.equal(selectInvoiceBatch([row(1, { issue_date: '2026-12-01' }), row(2), row(3, { issue_date: '2026-12-10' })], dates).selected.length, 2)
  for (const patch of [{ from: '6' }, { from: '-1' }, { series: '' }, { mode: 'date', from: '2026-02-30', to: '2026-12-09' }]) assert.throws(() => selectInvoiceBatch([], { ...range, ...patch }))
  assert.throws(() => selectInvoiceBatch(Array.from({ length: 101 }, (_, i) => row(i + 1)), { ...range, to: '101' }), /100/)
  // The live preview reports the real count above the limit instead of throwing.
  assert.equal(matchInvoiceBatch(Array.from({ length: 101 }, (_, i) => row(i + 1)), { ...range, to: '101' }).selected.length, 101)
  assert.equal(invoiceBatchRangeError(range), null)
  assert.match(invoiceBatchRangeError({ ...range, from: '9' }), /menor a mayor/)
})

const invoice = { ...row(1), subtotal: 100, tax_amount: 15, isv_18_amount: 0, importe_exento: 0, importe_exonerado: 0, exchange_rate: 1, cai: 'CAI-FICTICIO', rango_desde: '002-001-01-00000001', rango_hasta: '002-001-01-00000100', issuer_snapshot: { legal_name: 'Emisor histórico ficticio', rtn: '00000000000000', address: 'Dirección histórica' } }
const item = { id: 'line', invoice_id: '1', description: 'Servicio ficticio', quantity: 1, unit_price: 100, amount: 100, isv_rate: 15 }

function mockClient({ missingLines = false, changed = false, failItems = false } = {}) {
  const calls = []
  const client = {
    from(table) {
      const state = { table, detail: false, start: 0 }
      calls.push(state)
      const query = {
        select(value) { state.detail = value === '*'; return query },
        eq(key, value) { if (key === 'tenant_id') state.tenant = value; return query },
        is() { return query }, in() { return query }, order() { return query },
        range(from) {
          if (table === 'invoice_items' && failItems) return Promise.resolve({ error: { message: 'failure' } })
          const data = from ? [] : table === 'invoice_items' ? (missingLines ? [] : [item]) : state.detail ? [{ ...invoice, ...(changed ? { status: 'Anulada' } : {}) }] : [row(1)]
          return Promise.resolve({ data, error: null })
        },
      }
      return query
    },
    rpc() { return { maybeSingle: async () => ({ data: { legal_name: 'Emisor actual ficticio' }, error: null }) } },
  }
  return { client, calls }
}

test('batch loader preserves fiscal snapshot and fails closed on missing lines, changed status, request errors and stale context', async () => {
  const { client, calls } = mockClient()
  const result = await loadInvoiceBatch(client, 'tenant-fixture', range, () => true)
  assert.equal(result.data[0].company_legal_name, 'Emisor histórico ficticio')
  assert.equal(result.data[0].cai, 'CAI-FICTICIO')
  assert.ok(calls.filter(call => call.table === 'invoices').every(call => call.tenant === 'tenant-fixture'))
  for (const options of [{ missingLines: true }, { changed: true }, { failItems: true }]) {
    await assert.rejects(loadInvoiceBatch(mockClient(options).client, 'tenant-fixture', range, () => true))
  }
  await assert.rejects(loadInvoiceBatch(client, 'tenant-fixture', range, () => false), /reemplazada/)
})

test('real batch PDF keeps multipage invoice together and starts the next invoice on a new page', async () => {
  const longItems = Array.from({ length: 45 }, (_, i) => ({ ...item, description: `DETALLE-${i} ` + 'Servicio ficticio extenso '.repeat(6) }))
  const data = [buildInvoicePdfData(invoice, longItems, null), buildInvoicePdfData({ ...invoice, invoice_number: '002-001-01-00000002', status: 'Anulada', cancellation_reason: 'ANULACIÓN FICTICIA' }, [item], null)]
  let layout
  const blob = await renderer.pdf(React.cloneElement(InvoiceBatchPdf({ invoices: data }), { onRender: result => { layout = result._INTERNAL__LAYOUT__DATA_ } })).toBlob()
  assert.ok(blob.size > 1000)
  const collect = node => [...(node.type === 'TEXT' ? (node.lines || []).map(line => line.string) : []), ...(node.children || []).flatMap(collect)]
  const pages = layout.children.map(page => collect(page).join(' '))
  assert.ok(pages.length > 2)
  assert.ok(pages.at(-1).includes('ANULACIÓN FICTICIA'))
  assert.ok(pages.at(-1).includes('002-001-01-00000002'))
  assert.ok(pages.slice(0, -1).every(page => !page.includes('002-001-01-00000002')))
  for (let i = 0; i < 45; i++) assert.ok(pages.slice(0, -1).join(' ').includes(`DETALLE-${i} `))
  assert.ok(pages.every(page => page.includes('Emisor histórico ficticio')))
  // Page numbers restart per invoice: the voided one-page invoice is 'Página 1 de 1', not 'N de N' of the file.
  assert.ok(pages[0].includes(`Página 1 de ${pages.length - 1}`))
  assert.ok(pages.at(-1).includes('Página 1 de 1'))
})
