'use client'

import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { supabase } from '@/src/lib/supabase/client'
import type { Invoice } from '@/src/lib/invoice-list'
import { INVOICE_BATCH_LIMIT, invoiceBatchRangeError, invoiceSequence, loadInvoiceBatch, matchInvoiceBatch, type InvoiceBatchRange } from '@/src/lib/invoice-batch'
import { formatDate, formatMoney, toDateInputValue } from '@/src/lib/format'
import { fieldClassSm, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { FormField } from '@/src/components/ui/form-field'
import { FinanceNumericCodeInput } from '@/src/components/ui/FinanceNumberInput'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { financeActionClass } from './FinanceWorkspace'
import { PdfDownloadButton } from '@/src/components/pdf/PdfDownloadButton'
import { InvoiceBatchPdf } from '@/src/components/pdf/invoice-batch-pdf'

const pad = (value: number) => String(value).padStart(8, '0')
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function monthRange(offset: number) {
  const today = new Date()
  const start = new Date(today.getFullYear(), today.getMonth() + offset, 1)
  const end = offset === 0 ? today : new Date(today.getFullYear(), today.getMonth() + offset + 1, 0)
  return { from: toDateInputValue(start), to: toDateInputValue(end) }
}

/** Issued correlativo range per fiscal series, from the list already loaded on the page. */
function issuedSeriesRanges(invoices: Invoice[]) {
  const ranges = new Map<string, { first: number; last: number }>()
  for (const row of invoices) {
    if (row.invoice_type !== 'Factura' || row.status === 'Borrador') continue
    const parsed = invoiceSequence(row.invoice_number)
    if (!parsed) continue
    const current = ranges.get(parsed.series)
    ranges.set(parsed.series, current ? { first: Math.min(current.first, parsed.sequence), last: Math.max(current.last, parsed.sequence) } : { first: parsed.sequence, last: parsed.sequence })
  }
  return ranges
}

export function InvoiceBatchExport({ invoices, tenantId }: { invoices: Invoice[]; tenantId: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className={financeActionClass} onClick={() => setOpen(true)}><Download className="h-4 w-4" />Exportar lote PDF</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-3xl sm:max-w-3xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Exportar lote de facturas</DialogTitle>
          <DialogDescription>Descarga varias facturas en un solo PDF; cada una inicia en página nueva. Máximo {INVOICE_BATCH_LIMIT} por archivo. Los borradores no se incluyen.</DialogDescription>
        </DialogHeader>
        {open && <BatchForm invoices={invoices} tenantId={tenantId} />}
      </DialogContent>
    </Dialog>
  </>
}

function BatchForm({ invoices, tenantId }: { invoices: Invoice[]; tenantId: string }) {
  const seriesRanges = issuedSeriesRanges(invoices)
  const series = [...seriesRanges.keys()].sort()
  const clients = [...new Map(invoices.filter(row => row.invoice_type === 'Factura' && row.cliente_id).map(row => [row.cliente_id!, row.cliente_nombre || 'Sin nombre'])).entries()].sort((a, b) => a[1].localeCompare(b[1]))

  const [range, setRange] = useState<InvoiceBatchRange>(() => ({ mode: 'date', ...monthRange(0), series: series[0] || '', clientId: '', includeVoided: false }))
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const change = (patch: Partial<InvoiceBatchRange>) => setRange(previous => ({ ...previous, ...patch }))
  const fullSeries = (value: string) => {
    const issued = seriesRanges.get(value)
    return { series: value, from: issued ? pad(issued.first) : '', to: issued ? pad(issued.last) : '' }
  }
  const setMode = (mode: InvoiceBatchRange['mode']) => {
    if (mode === range.mode) return
    change(mode === 'date' ? { mode, ...monthRange(0) } : { mode, ...fullSeries(range.series || series[0] || '') })
  }

  // Live preview from the loaded list; the download re-reads and re-validates everything.
  const rangeError = invoiceBatchRangeError(range)
  const preview = rangeError ? null : matchInvoiceBatch(invoices, range)
  const count = preview?.selected.length ?? 0
  const overLimit = count > INVOICE_BATCH_LIMIT
  const byCurrency = new Map<string, number>()
  for (const row of preview?.selected || []) if (row.status !== 'Anulada') byCurrency.set(row.currency, (byCurrency.get(row.currency) || 0) + Number(row.total || 0))
  const totals = [...byCurrency.entries()]
  const issued = range.mode === 'number' ? seriesRanges.get(range.series) : undefined
  const fileName = range.mode === 'number'
    ? `Facturas-${range.series}-${pad(Number(range.from))}-a-${pad(Number(range.to))}.pdf`
    : `Facturas-${range.from}-a-${range.to}.pdf`

  const buildDocument = async () => {
    const { data } = await loadInvoiceBatch(supabase, tenantId, range, () => mounted.current)
    return <InvoiceBatchPdf invoices={data} />
  }

  return <div className="min-w-0 space-y-5">
    <div className="space-y-4">
      <FormField as="div" label="Exportar por">
        <div role="radiogroup" aria-label="Exportar por" className="inline-flex w-fit rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60">
          {([['date', 'Fecha de emisión'], ['number', 'Correlativo']] as const).map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={range.mode === value} onClick={() => setMode(value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 ${range.mode === value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'}`}>
              {label}
            </button>
          ))}
        </div>
      </FormField>

      {range.mode === 'date' ? <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-4">
          <FormField label="Desde" required><input className={`${fieldClassSm} sm:w-44`} type="date" value={range.from} max={range.to || undefined} onChange={event => change({ from: event.target.value })} /></FormField>
          <FormField label="Hasta" required><input className={`${fieldClassSm} sm:w-44`} type="date" value={range.to} min={range.from || undefined} onChange={event => change({ to: event.target.value })} /></FormField>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {([['Este mes', 0], ['Mes anterior', -1]] as const).map(([label, offset]) => (
            <button key={label} type="button" onClick={() => change(monthRange(offset))} className="rounded-full border border-slate-200 px-3 py-1 font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">{label}</button>
          ))}
        </div>
      </div> : <div className="flex flex-wrap items-start gap-4">
        <FormField label="Serie fiscal" hint={issued ? `Emitidas: ${pad(issued.first)} – ${pad(issued.last)}` : 'Establecimiento · punto · tipo'}>
          <select className={`${fieldClassSm} sm:w-44`} value={range.series} onChange={event => change(fullSeries(event.target.value))}>
            {!series.length && <option value="">Sin series emitidas</option>}
            {series.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </FormField>
        <FormField label="Desde el correlativo" required><div className="finance-field-row"><FinanceNumericCodeInput maxLength={8} placeholder="00000001" value={range.from} onChange={event => change({ from: event.target.value })} /></div></FormField>
        <FormField label="Hasta el correlativo" required><div className="finance-field-row"><FinanceNumericCodeInput maxLength={8} placeholder="00000100" value={range.to} onChange={event => change({ to: event.target.value })} /></div></FormField>
      </div>}

      <div className="flex flex-wrap items-end gap-4">
        <FormField label="Cliente" className="w-full sm:w-72"><select className={fieldClassSm} value={range.clientId} onChange={event => change({ clientId: event.target.value })}>
          <option value="">Todos los clientes</option>{clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></FormField>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 accent-[#B3282D]" checked={range.includeVoided} onChange={event => change({ includeVoided: event.target.checked })} />
          Incluir facturas anuladas
        </label>
      </div>
    </div>

    <section aria-live="polite" className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
      {rangeError ? <p className="text-sm text-slate-500 dark:text-slate-400">{rangeError}</p>
        : !count ? <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No hay facturas emitidas para este rango y filtros.</p>
        : <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{plural(count, 'factura', 'facturas')} en el rango</p>
            {totals.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">Total sin anuladas: <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{totals.map(([currency, total]) => formatMoney(total, currency)).join(' · ')}</span></p>}
          </div>
          {overLimit && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">Supera el máximo de {INVOICE_BATCH_LIMIT} facturas por archivo. Reduce el rango o filtra por cliente.</p>}
          {!overLimit && preview && preview.missing > 0 && <p className="text-xs text-amber-800 dark:text-amber-300">{plural(preview.missing, 'correlativo', 'correlativos')} del rango no {preview.missing === 1 ? 'se incluye' : 'se incluyen'}: no emitidos, borradores, anulados excluidos o de otro cliente.</p>}
          <div className="max-h-64 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <tr><th className="px-3 py-2">Factura</th><th className="px-3 py-2">Cliente</th><th className="px-3 py-2">Emisión</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{preview!.selected.slice(0, INVOICE_BATCH_LIMIT).map(row => {
                const voided = row.status === 'Anulada'
                return <tr key={row.id} className={voided ? 'text-slate-400 dark:text-slate-500' : ''}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{row.invoice_number}</td>
                  <td className="max-w-[14rem] truncate px-3 py-2" title={row.cliente_nombre || undefined}>{row.cliente_nombre || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">{formatDate(row.issue_date)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 ${voided ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}>{row.status}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${voided ? 'line-through' : ''}`}>{formatMoney(row.total, row.currency)}</td>
                </tr>
              })}</tbody>
            </table>
          </div>
        </>}
    </section>

    <DialogFooter>
      <DialogClose asChild><button type="button" className={secondaryButtonClass}>Cancelar</button></DialogClose>
      <PdfDownloadButton document={buildDocument} fileName={fileName} disabled={!count || overLimit} className={`${primaryButtonClass} inline-flex items-center justify-center gap-2`}>
        {({ loading }) => loading ? 'Generando PDF…' : <><Download className="h-4 w-4" />{count && !overLimit ? `Descargar PDF (${plural(count, 'factura', 'facturas')})` : 'Descargar PDF'}</>}
      </PdfDownloadButton>
    </DialogFooter>
  </div>
}
