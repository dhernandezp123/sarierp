'use client'

import { loadInvoiceList, type Invoice, type InvoiceType, type ReceivableSummary } from '@/src/lib/invoice-list'

import { formatDate, formatMoney, toDateInputValue } from '@/src/lib/format'
import { escapeHtml } from '@/src/lib/escape-html'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Search, FileText, CheckCircle2, Clock, XCircle, AlertCircle, DollarSign, BarChart2, BookOpen, Mail, ArrowRight, ClipboardList, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { PdfDownloadButton } from '@/src/components/pdf/PdfDownloadButton'
import { supabase } from '../../../lib/supabase/client'
import { useUser } from '../../../hooks/useUser'
import { PageSkeleton } from '@/src/components/ui/page-skeleton'
import { primaryButtonClass, cardClass, fieldClassSm } from '@/src/lib/ui-classes'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { FinancePageHeader, financeActionClass, financeLinkClass } from '@/src/components/invoicing/FinanceWorkspace'
import { Pagination } from '@/src/components/ui/Pagination'
import { MultiSelect } from '@/src/components/ui/MultiSelect'
import { FormField } from '@/src/components/ui/form-field'
import { filterInvoiceList } from '@/src/lib/invoice-list-filters'
import { EstadoCuentaPdf, type EstadoCuentaData, type EstadoCuentaItem } from '@/src/components/pdf/estado-cuenta-pdf'
import {
  PLATFORM_ATTRIBUTION,
  PLATFORM_NAME,
} from '@/src/lib/platform-branding'
import {
  billingQueueHandoff,
  billingQueueHref,
  type BillingQueueRow,
  type BillingReadinessCode,
} from '@/src/lib/billing-readiness'
import { loadCurrentCompanySettings } from '@/src/lib/company-settings'
import { useTenant } from '@/src/components/tenant/TenantProvider'
import { CreateContextTaskDialog } from '@/src/components/tasks/CreateContextTaskDialog'
import { InvoiceBatchExport } from '@/src/components/invoicing/InvoiceBatchExport'

type EcCompanySettings = {
  legal_name: string | null
  trade_name: string | null
  rtn: string | null
  address: string | null
  phone: string | null
}

type CierreSummary = {
  currency: string
  emitido: number
  cobrado: number
  porCobrar: number
  vencido: number
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  Borrador: { label: 'Borrador', color: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', icon: <FileText className="h-3 w-3" /> },
  Enviada: { label: 'Enviada', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300', icon: <Clock className="h-3 w-3" /> },
  Aprobada: { label: 'Aprobada', color: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300', icon: <CheckCircle2 className="h-3 w-3" /> },
  'Parcialmente Pagada': { label: 'Parcialmente pagada', color: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300', icon: <DollarSign className="h-3 w-3" /> },
  Pagada: { label: 'Pagada', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300', icon: <CheckCircle2 className="h-3 w-3" /> },
  Saldada: { label: 'Saldada', color: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300', icon: <CheckCircle2 className="h-3 w-3" /> },
  Vencida: { label: 'Vencida', color: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300', icon: <AlertCircle className="h-3 w-3" /> },
  Anulada: { label: 'Anulada', color: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-500 line-through', icon: <XCircle className="h-3 w-3" /> },
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export default function InvoicingPage() {
  const tenant = useTenant()
  const tenantName = tenant?.tradeName || 'Forwarders ERP'
  const router = useRouter()
  const { profile, user } = useUser()
  const context = (profile?.tenant_id || '') + ':' + (user?.id || '')
  const loadVersion = useRef(0)
  const [loadedContext, setLoadedContext] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [receivables, setReceivables] = useState<ReceivableSummary[]>([])
  const [workQueue, setWorkQueue] = useState<BillingQueueRow[]>([])
  const [workQueueError, setWorkQueueError] = useState('')
  const [view, setView] = useState<'work' | 'documents'>('work')
  const [search, setSearch] = useState('')
  const [filterTypes,setFilterTypes]=useState<InvoiceType[]>([])
  const [filterStatuses,setFilterStatuses]=useState<string[]>([]),[filterOffices,setFilterOffices]=useState<string[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [showCierre, setShowCierre] = useState(false)
  const today = new Date()
  const [cierreMes, setCierreMes] = useState(today.getMonth() + 1)
  const [cierreAnio, setCierreAnio] = useState(today.getFullYear())

  // Estado de cuenta
  const [showEC, setShowEC] = useState(false)
  const [ecClienteId, setEcClienteId] = useState('')
  const [ecCompany, setEcCompany] = useState<EcCompanySettings | null>(null)
  const [ecLoadingCompany, setEcLoadingCompany] = useState(false)
  const [ecPdfData, setEcPdfData] = useState<EstadoCuentaData | null>(null)

  const fetchInvoices = useCallback(async () => {
    const version = ++loadVersion.current
    const isCurrent = () => version === loadVersion.current
    setLoading(true)
    setLoadError('')
    setWorkQueueError('')
    try {
      const result = await loadInvoiceList(supabase, isCurrent)
      if (!isCurrent()) return
      setInvoices(result.invoices)
      setReceivables(result.receivables)
      setWorkQueue(result.workQueue)
      setWorkQueueError(result.workQueueError)
      setLoadedContext(context)
    } catch (error) {
      if (isCurrent()) setLoadError(error instanceof Error ? error.message : 'No se pudieron cargar las facturas y saldos.')
    } finally { if (isCurrent()) setLoading(false) }
  }, [context])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const requestedView = new URLSearchParams(window.location.search).get('view')
      if (requestedView === 'documents') setView('documents')
      void fetchInvoices()
    }, 0)
    return () => { window.clearTimeout(timer); loadVersion.current += 1 }
  }, [fetchInvoices])

  const changeView = (nextView: 'work' | 'documents') => {
    setView(nextView)
    window.history.replaceState(null, '', billingQueueHref(nextView))
  }

  const queueCounts = workQueue.reduce<Record<BillingReadinessCode, number>>(
    (counts, row) => {
      counts[row.readiness_code] += 1
      return counts
    },
    {
      READY_TO_INVOICE: 0,
      COSTS_PENDING: 0,
      OPERATIONS_PENDING: 0,
      CLIENT_DATA_MISSING: 0,
      PRICING_INVALID: 0,
    }
  )

  const filtered=filterInvoiceList(invoices,{types:filterTypes,statuses:filterStatuses,offices:filterOffices,search})
  const filteredIds=new Set(filtered.map(row=>row.id))

  const paginatedInvoices = filtered.slice((page - 1) * pageSize, page * pageSize)

  const totalsByCurrency = Array.from(receivables
    .filter((row) => !['Borrador', 'Anulada'].includes(row.stored_status)&&(view!=='documents'||filteredIds.has(row.invoice_id)))
    .reduce((totals, row) => {
      const currency = row.currency || 'USD'
      const current = totals.get(currency) || { pendiente: 0, pagado: 0, vencido: 0 }
      current.pendiente += Number(row.balance || 0)
      current.pagado += Number(row.paid_total || 0)
      if (row.days_overdue > 0) current.vencido += Number(row.balance || 0)
      totals.set(currency, current)
      return totals
    }, new Map<string, { pendiente: number; pagado: number; vencido: number }>()).entries())

  const formatReceivableTotal = (key: 'pendiente' | 'pagado' | 'vencido') =>
    totalsByCurrency.length > 0
      ? totalsByCurrency.map(([currency, totals]) => formatMoney(totals[key], currency)).join(' · ')
      : formatMoney(0)

  const computeCierre = () => {
    const inPeriod = (dateValue: string | null) => {
      if (!dateValue) return false
      const [year, month] = dateValue.split('T')[0].split('-').map(Number)
      return year === cierreAnio && month === cierreMes
    }
    const amountByCurrency = new Map<string, Omit<CierreSummary, 'currency'>>()
    const ensureCurrency = (currency: string) => {
      if (!amountByCurrency.has(currency)) {
        amountByCurrency.set(currency, { emitido: 0, cobrado: 0, porCobrar: 0, vencido: 0 })
      }
      return amountByCurrency.get(currency)!
    }
    const activeInvoices = invoices.filter((invoice) => !['Borrador', 'Anulada'].includes(invoice.status))
    const periodDocuments = activeInvoices.filter((invoice) => inPeriod(invoice.issue_date))

    periodDocuments.forEach((invoice) => {
      if (invoice.invoice_type === 'Proforma') return
      const summary = ensureCurrency(invoice.currency || 'USD')
      const sign = invoice.invoice_type === 'Nota de Crédito' ? -1 : 1
      summary.emitido += sign * Number(invoice.total || 0)
    })

    activeInvoices.forEach((invoice) => {
      for (const payment of invoice.invoice_payments || []) {
        if (payment.status !== 'Aplicado') continue
        if (!inPeriod(payment.payment_date)) continue
        ensureCurrency(payment.currency || invoice.currency || 'USD').cobrado += Number(payment.amount || 0)
      }
    })

    const receivableByInvoice = new Map(receivables.map((row) => [row.invoice_id, row]))
    periodDocuments
      .filter((invoice) => invoice.invoice_type === 'Factura')
      .forEach((invoice) => {
        const receivable = receivableByInvoice.get(invoice.id)
        const balance = Number(receivable?.balance || 0)
        const summary = ensureCurrency(invoice.currency || 'USD')
        summary.porCobrar += balance
        if (Number(receivable?.days_overdue || 0) > 0) summary.vencido += balance
      })

    return {
      total: periodDocuments.length,
      summaries: Array.from(amountByCurrency.entries()).map(([currency, values]) => ({ currency, ...values })),
    }
  }

  const imprimirCierre = () => {
    const mes = MESES[cierreMes - 1]
    const s = computeCierre()
    const summaryCards = s.summaries.map((summary) => `
<h2>${escapeHtml(summary.currency)}</h2>
<div class="grid">
<div class="card"><div class="label">Total facturado</div><div class="value">${escapeHtml(formatMoney(summary.emitido, summary.currency))}</div></div>
<div class="card"><div class="label">Cobrado</div><div class="value green">${escapeHtml(formatMoney(summary.cobrado, summary.currency))}</div></div>
<div class="card"><div class="label">Por cobrar</div><div class="value amber">${escapeHtml(formatMoney(summary.porCobrar, summary.currency))}</div></div>
<div class="card"><div class="label">Vencido</div><div class="value red">${escapeHtml(formatMoney(summary.vencido, summary.currency))}</div></div>
</div>`).join('')
    const html = `<!DOCTYPE html><html><head><title>Cierre ${mes} ${cierreAnio}</title>
<style>body{font-family:Arial,sans-serif;padding:40px;color:#1e293b;max-width:700px;margin:0 auto}
.title{font-size:22px;font-weight:bold;margin-bottom:4px}.sub{color:#64748b;font-size:13px;margin-bottom:28px}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;margin-bottom:28px}
.card{border:1px solid #e2e8f0;border-radius:8px;padding:16px}
.label{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.value{font-size:22px;font-weight:bold}
.green{color:#16a34a}.amber{color:#b45309}.red{color:#dc2626}
.footer{font-size:11px;color:#94a3b8;margin-top:8px}
@media print{button{display:none}}</style></head><body>
<div class="title">Cierre del período</div>
<div class="sub">${mes} ${escapeHtml(cierreAnio)} &mdash; ${escapeHtml(tenantName)} &mdash; ${s.total} documentos</div>
${summaryCards || '<p>Sin movimientos para este período.</p>'}
<div class="footer">${PLATFORM_NAME}<br>${PLATFORM_ATTRIBUTION} &middot; ${formatDate(new Date())}</div>
<script>window.onload=()=>window.print()</script></body></html>`
    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close() }
  }

  // Años con documentos, más el actual: el selector no caduca con el calendario.
  const cierreYears = Array.from(new Set([
    today.getFullYear(),
    cierreAnio,
    ...invoices.map((invoice) => Number(invoice.issue_date?.slice(0, 4))).filter((year) => year > 2000),
  ])).sort((a, b) => b - a)

  const closeEC = () => { setShowEC(false); setEcPdfData(null); setEcClienteId('') }

  // Clientes únicos para el selector del estado de cuenta
  const ecClientes = Array.from(
    invoices
      .filter((i) => i.cliente_id && i.cliente_nombre)
      .reduce((map, i) => {
        if (!map.has(i.cliente_id!)) map.set(i.cliente_id!, { id: i.cliente_id!, nombre: i.cliente_nombre!, rtn: i.cliente_rtn, email: i.cliente_email })
        return map
      }, new Map<string, { id: string; nombre: string; rtn: string | null; email: string | null }>())
      .values()
  ).sort((a, b) => a.nombre.localeCompare(b.nombre))

  const openEC = async () => {
    setEcClienteId('')
    setEcPdfData(null)
    setShowEC(true)
    if (!ecCompany) {
      setEcLoadingCompany(true)
      const { data, error } = await loadCurrentCompanySettings<EcCompanySettings>(supabase)
      if (error) {
        toast.error('No se pudo cargar la configuración de la empresa')
        setEcLoadingCompany(false)
        return
      }
      if (data) setEcCompany(data as EcCompanySettings)
      setEcLoadingCompany(false)
    }
  }

  const buildEcPdf = (clienteId: string) => {
    const cliente = ecClientes.find((c) => c.id === clienteId)
    if (!cliente) return
    const issuedStatuses = new Set(['Enviada', 'Aprobada', 'Parcialmente Pagada', 'Pagada', 'Vencida'])
    const receivableByInvoice = new Map(receivables.map((row) => [row.invoice_id, row]))
    const items: EstadoCuentaItem[] = invoices
      .filter((invoice) => invoice.cliente_id === clienteId && invoice.status !== 'Anulada')
      .filter((invoice) => invoice.invoice_type === 'Factura' && issuedStatuses.has(invoice.status))
      .map((invoice) => {
        const receivable = receivableByInvoice.get(invoice.id)
        const saldo = Number(receivable?.balance || 0)

        return {
          invoice_number: invoice.invoice_number,
          invoice_type: invoice.invoice_type,
          status: Number(receivable?.days_overdue || 0) > 0 ? 'Vencida' : 'Por vencer',
          issue_date: invoice.issue_date,
          due_date: invoice.due_date,
          payment_condition: invoice.payment_condition,
          credit_days: invoice.credit_days,
          total_original: Number(receivable?.original_total || invoice.total || 0),
          notas_credito: Number(receivable?.credit_notes || 0),
          notas_debito: Number(receivable?.debit_notes || 0),
          total_ajustado: Number(receivable?.adjusted_total || invoice.total || 0),
          currency: invoice.currency,
          pagado: Number(receivable?.paid_total || 0),
          saldo,
        }
      })
      .filter((item) => item.saldo > 0.005)
    setEcPdfData({
      empresa: ecCompany?.legal_name || ecCompany?.trade_name || tenantName,
      empresa_rtn: ecCompany?.rtn ?? null,
      empresa_dir: ecCompany?.address ?? null,
      empresa_tel: ecCompany?.phone ?? null,
      cliente_nombre: cliente.nombre,
      cliente_rtn: cliente.rtn ?? null,
      cliente_email: cliente.email ?? null,
      fecha_generacion: toDateInputValue(),
      items,
    })
  }

  const ecBalances = ecPdfData
    ? Array.from(
        ecPdfData.items.reduce((map, item) => {
          map.set(item.currency, (map.get(item.currency) || 0) + item.saldo)
          return map
        }, new Map<string, number>())
      ).map(([currency, balance]) => ({ currency, balance }))
    : []
  const ecEmailSubject = ecPdfData
    ? `Estado de cuenta al ${ecPdfData.fecha_generacion.split('-').reverse().join('/')} - ${tenantName}`
    : ''
  const ecEmailBody = ecPdfData
    ? [
        `Estimado/a ${ecPdfData.cliente_nombre},`,
        '',
        'Adjuntamos su estado de cuenta actualizado.',
        ...ecBalances.map(({ currency, balance }) =>
          `Saldo pendiente: ${formatMoney(balance, currency)}`
        ),
        '',
        'Por favor adjunte el PDF descargado antes de enviar este correo.',
        '',
        'Saludos cordiales,',
        tenantName,
      ].join('\n')
    : ''
  const ecMailto = ecPdfData?.cliente_email
    ? `mailto:${ecPdfData.cliente_email}?subject=${encodeURIComponent(ecEmailSubject)}&body=${encodeURIComponent(ecEmailBody)}`
    : ''

  if (loadError) return <div className={cardClass}><p role="alert">{loadError}</p><button type="button" onClick={() => void fetchInvoices()} className={primaryButtonClass}>Reintentar</button></div>
  if (loading || loadedContext !== context) return <PageSkeleton cards={3} rows={6} />

  return (
    <div className="space-y-6">
      <FinancePageHeader
        eyebrow="Finanzas · Facturación"
        title="Facturación"
        description="Facturas, proformas, notas de crédito y débito."
        icon={Receipt}
        actions={<>
          <Link href="/invoicing/voids" className={financeActionClass}>Anulaciones</Link>
          <Link href="/invoicing/drafts" className={financeActionClass}>Borradores y correcciones</Link>
          <Link href="/invoicing/courtesies" className={financeActionClass}>Cortesías</Link>
          <Link href="/invoicing/new?doc_type=proforma" className={financeActionClass}>Nueva proforma</Link>
          {['Admin', 'Finanzas', 'Contabilidad'].includes(profile?.rol || '') && (
            <button type="button" onClick={openEC} className={financeActionClass}>
              <BookOpen className="h-4 w-4" />
              Estado de cuenta
            </button>
          )}
          {profile?.tenant_id && ['Admin', 'Finanzas', 'Contabilidad'].includes(profile.rol || '') && <InvoiceBatchExport key={context} tenantId={profile.tenant_id} invoices={invoices} />}
          {['Admin', 'Finanzas'].includes(profile?.rol || '') && (
            <button type="button" onClick={() => setShowCierre(true)} className={financeActionClass}>
              <BarChart2 className="h-4 w-4" />
              Cierre del mes
            </button>
          )}
          <Link href="/invoicing/new" className={`${primaryButtonClass} inline-flex items-center gap-2`}>
            <Plus className="h-4 w-4" />
            Nueva factura
          </Link>
        </>}
      />

      <Dialog open={showCierre} onOpenChange={setShowCierre}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cierre del período</DialogTitle>
            <DialogDescription>Resumen por moneda de lo facturado, cobrado y pendiente en el mes seleccionado.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cierre-mes" className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
              <select
                id="cierre-mes"
                value={cierreMes}
                onChange={(e) => setCierreMes(Number(e.target.value))}
                className={fieldClassSm}
              >
                {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cierre-anio" className="mb-1 block text-xs font-medium text-slate-500">Año</label>
              <select
                id="cierre-anio"
                value={cierreAnio}
                onChange={(e) => setCierreAnio(Number(e.target.value))}
                className={fieldClassSm}
              >
                {cierreYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>
          {(() => {
            const s = computeCierre()
            return (
              <div className="max-h-[55vh] space-y-3 overflow-y-auto">
                {s.summaries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">
                    Sin movimientos para este período.
                  </p>
                ) : s.summaries.map((summary) => (
                  <div key={summary.currency}>
                    <p className="mb-1 text-xs font-bold text-slate-500">{summary.currency}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Facturado</p>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{formatMoney(summary.emitido, summary.currency)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800/50 dark:bg-emerald-950/30">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Cobrado</p>
                        <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-300">{formatMoney(summary.cobrado, summary.currency)}</p>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/50 dark:bg-amber-950/30">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Por cobrar</p>
                        <p className="mt-1 text-sm font-bold text-amber-700 dark:text-amber-300">{formatMoney(summary.porCobrar, summary.currency)}</p>
                      </div>
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-800/50 dark:bg-rose-950/30">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400">Vencido</p>
                        <p className="mt-1 text-sm font-bold text-rose-700 dark:text-rose-300">{formatMoney(summary.vencido, summary.currency)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          })()}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCierre(false)} className={financeActionClass}>
              Cerrar
            </button>
            <button type="button" onClick={imprimirCierre} className={`${primaryButtonClass} inline-flex items-center gap-2`}>
              <BarChart2 className="h-4 w-4" />
              Imprimir
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showEC} onOpenChange={(open) => { if (!open) closeEC() }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Estado de cuenta</DialogTitle>
            <DialogDescription>
              Genera el resumen actual de facturas pendientes. Para fechas de corte, antigüedad, notas y Excel, utiliza el reporte completo.
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor="ec-cliente" className="mb-1 block text-xs font-medium text-slate-500">Cliente</label>
            {ecLoadingCompany ? (
              <p className="text-sm text-slate-400">Cargando...</p>
            ) : (
              <select
                id="ec-cliente"
                value={ecClienteId}
                onChange={(e) => {
                  setEcClienteId(e.target.value)
                  setEcPdfData(null)
                  if (e.target.value) buildEcPdf(e.target.value)
                }}
                className={fieldClassSm}
              >
                <option value="">— Seleccionar cliente —</option>
                {ecClientes.map((c) => (
                  <option key={c.id} value={c.id}>{c.nombre}</option>
                ))}
              </select>
            )}
          </div>

          {ecPdfData && ecClienteId && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
              {ecPdfData.items.length === 0 ? (
                <p className="text-xs text-slate-500">Este cliente no tiene facturas pendientes.</p>
              ) : (
                <div className="space-y-1 text-xs text-slate-500">
                  <p>{ecPdfData.items.length} factura{ecPdfData.items.length !== 1 ? 's' : ''} pendiente{ecPdfData.items.length !== 1 ? 's' : ''}</p>
                  {ecBalances.map(({ currency, balance }) => (
                    <p key={currency} className="font-semibold text-slate-700 dark:text-slate-200">
                      {formatMoney(balance, currency)}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            {ecPdfData && ecPdfData.items.length > 0 ? (
              <PdfDownloadButton
                document={<EstadoCuentaPdf data={ecPdfData} />}
                fileName={`estado-cuenta-${ecPdfData.cliente_nombre.replace(/\s+/g, '-').toLowerCase()}-${ecPdfData.fecha_generacion}.pdf`}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900"
              >
                {({ loading: pdfLoading }) => (
                  <>
                    <BookOpen className="h-4 w-4" />
                    {pdfLoading ? 'Generando...' : 'Descargar PDF'}
                  </>
                )}
              </PdfDownloadButton>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white opacity-40 dark:bg-white dark:text-slate-900"
              >
                <BookOpen className="h-4 w-4" />
                Descargar PDF
              </button>
            )}
            {ecPdfData && ecPdfData.items.length > 0 && ecMailto && (
              <a
                href={ecMailto}
                className={financeActionClass}
              >
                <Mail className="h-4 w-4" />
                Preparar correo
              </a>
            )}
            <button type="button" onClick={closeEC} className={financeActionClass}>
              Cerrar
            </button>
          </div>
          {ecPdfData && ecPdfData.items.length > 0 && (
            <p className="text-xs text-slate-400">
              Descargue el PDF y adjúntelo manualmente al correo antes de enviarlo.
            </p>
          )}
        </DialogContent>
      </Dialog>

      {/* Vista de trabajo a la izquierda; el reporte completo, separado a la derecha. */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-700 dark:bg-[#0b1220]">
          <button
            type="button"
            aria-pressed={view === 'work'}
            onClick={() => changeView('work')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${view === 'work' ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-950' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            Por facturar
          </button>
          <button
            type="button"
            aria-pressed={view === 'documents'}
            onClick={() => changeView('documents')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${view === 'documents' ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-950' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            Documentos emitidos
          </button>
        </div>
        <Link href="/accounting/receivables" className={`${financeLinkClass} text-sm underline`}>Estado de cuenta completo · filtros, antigüedad, PDF / Excel / CSV</Link>
      </div>

      {view === 'work' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm dark:border-emerald-800/50 dark:bg-emerald-950/30">
              <p className="text-xs text-emerald-700 dark:text-emerald-300">Listas para facturar</p>
              <p className="mt-1 text-2xl font-bold text-emerald-800 dark:text-emerald-200">{queueCounts.READY_TO_INVOICE}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm dark:border-amber-800/50 dark:bg-amber-950/30">
              <p className="text-xs text-amber-700 dark:text-amber-300">Pendientes de costos</p>
              <p className="mt-1 text-2xl font-bold text-amber-800 dark:text-amber-200">{queueCounts.COSTS_PENDING}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#0b1220]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pendientes de operación</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{queueCounts.OPERATIONS_PENDING}</p>
            </div>
          </div>

          {workQueueError ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
              <p className="font-semibold">No se pudo cargar la cola Por facturar</p>
              <p className="mt-1 text-sm">{workQueueError}</p>
              <button type="button" onClick={() => void fetchInvoices()} className="mt-3 rounded-xl border border-rose-300 px-3 py-2 text-sm font-semibold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-950">
                Reintentar
              </button>
            </div>
          ) : workQueue.length === 0 ? (
            <div className={`${cardClass} py-16 text-center`}>
              <ClipboardList className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-medium text-slate-500 dark:text-slate-400">
                No hay cotizaciones ganadas pendientes de factura.
              </p>
            </div>
          ) : (
            <div className={cardClass}>
              <div className="mb-4">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Cola de salida a facturación</h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Se deriva del cierre canónico de todas las operaciones, la conciliación financiera y los datos fiscales; no requiere marcar tareas manualmente.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500 dark:text-slate-400">
                    <tr className="border-b border-slate-200 dark:border-slate-700">
                      <th className="pb-3 pr-4">Cotización</th>
                      <th className="pb-3 pr-4">Cliente</th>
                      <th className="pb-3 pr-4">Operaciones</th>
                      <th className="pb-3 pr-4">Cierre</th>
                      <th className="pb-3 pr-4">Importe estimado</th>
                      <th className="pb-3 pr-4">Estado / bloqueo</th>
                      <th className="pb-3 text-right">Siguiente paso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workQueue.map((row) => {
                      const handoff = billingQueueHandoff(row, profile?.rol, billingQueueHref('work'))
                      const actionHref = handoff.href
                      const ready = row.readiness_code === 'READY_TO_INVOICE'
                      return (
                        <tr key={row.quotation_id} className="border-b border-slate-100 align-top dark:border-slate-800">
                          <td className="py-4 pr-4 font-semibold text-slate-900 dark:text-white">{row.quotation_number || row.quotation_id}</td>
                          <td className="py-4 pr-4 text-slate-700 dark:text-slate-300">{row.client_name}</td>
                          <td className="py-4 pr-4 text-slate-600 dark:text-slate-400">
                            <p>{row.shipment_count} operación{row.shipment_count === 1 ? '' : 'es'}</p>
                            <p className="mt-1 text-xs">{row.shipment_numbers || 'Sin shipment activo'}</p>
                          </td>
                          <td className="py-4 pr-4 text-slate-600 dark:text-slate-400">{formatDate(row.latest_closed_at, '—')}</td>
                          <td className="py-4 pr-4 font-semibold text-slate-900 dark:text-white">
                            {row.currency ? formatMoney(Number(row.estimated_total || 0), row.currency) : '—'}
                          </td>
                          <td className="py-4 pr-4">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${ready ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>
                              {ready ? 'Lista para facturar' : row.next_action}
                            </span>
                            {row.blocker && <p className="mt-2 max-w-xs text-xs text-slate-500 dark:text-slate-400">{row.blocker}</p>}
                            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Resuelve: {handoff.owner}</p>
                          </td>
                          <td className="py-4 text-right">
                            {actionHref ? (
                              <button
                                type="button"
                                onClick={() => router.push(actionHref)}
                                className={ready ? primaryButtonClass : 'inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800'}
                              >
                                {row.next_action}
                                <ArrowRight className="h-4 w-4" />
                              </button>
                            ) : (
                              <CreateContextTaskDialog label="Programar seguimiento"
                                suggestedTitle={`${row.quotation_number || row.quotation_id}: ${row.next_action} · ${handoff.owner}`}
                                context={{ entityType: 'quotation', entityId: row.quotation_id,
                                  entityLabel: row.quotation_number || row.quotation_id,
                                  sourceModule: 'invoicing', sourcePath: billingQueueHref('work') }} />
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
      {/* KPI mini cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/60 dark:bg-[#0b1220]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Por cobrar</p>
          <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{formatReceivableTotal('pendiente')}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm dark:border-emerald-800/50 dark:bg-emerald-950/30">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cobrado</p>
          <p className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{formatReceivableTotal('pagado')}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm dark:border-rose-800/50 dark:bg-rose-950/30">
          <p className="text-xs text-slate-500 dark:text-slate-400">Vencido</p>
          <p className="mt-1 text-lg font-bold text-rose-700 dark:text-rose-300">{formatReceivableTotal('vencido')}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm md:grid-cols-2 xl:grid-cols-4 dark:border-slate-700/60 dark:bg-[#0b1220]">
        <FormField label="Buscar documentos"><span className="relative block">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Número, cliente o RTN…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            className="min-h-12 w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </span></FormField>
        <FormField as="div" label="Tipos de documento"><MultiSelect aria-label="Tipos de documento" value={filterTypes} onValueChange={values=>{setFilterTypes(values as InvoiceType[]);setPage(1)}} options={['Proforma','Factura','Nota de Crédito','Nota de Débito'].map(value=>({value,label:value}))} placeholder="Todos los tipos"/></FormField>
        <FormField as="div" label="Estados"><MultiSelect aria-label="Estados de documento" value={filterStatuses} onValueChange={values=>{setFilterStatuses(values);setPage(1)}} options={Object.keys(STATUS_CONFIG).map(value=>({value,label:value}))} placeholder="Todos los estados"/></FormField><FormField as="div" label="Oficinas"><MultiSelect aria-label="Oficinas" value={filterOffices} onValueChange={values=>{setFilterOffices(values);setPage(1)}} options={[...new Set(invoices.map(i=>i.point_of_sale).filter((value):value is string=>Boolean(value)))].sort().map(value=>({value,label:value}))} placeholder="Todas las oficinas"/></FormField>
        <span className="text-xs text-slate-400 md:col-span-2 xl:col-span-4">{filtered.length} resultado{filtered.length !== 1 ? 's' : ''}</span>

      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className={`${cardClass} py-16 text-center`}>
          <DollarSign className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-medium text-slate-500 dark:text-slate-400">
            {invoices.length === 0 ? 'No hay facturas aún.' : 'Sin resultados para los filtros aplicados.'}
          </p>
          {invoices.length === 0 && (
            <button
              type="button"
              onClick={() => router.push('/invoicing/new')}
              className={`mt-4 ${primaryButtonClass}`}
            >
              <Plus className="h-4 w-4" />
              Crear primera factura
            </button>
          )}
        </div>
      ) : (
        <div className={cardClass}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500 dark:text-slate-400">
                <tr className="border-b border-slate-200 dark:border-slate-700">
                  <th className="pb-3 pr-4">Número</th>
                  <th className="pb-3 pr-4">Tipo</th>
                  <th className="pb-3 pr-4">Cliente</th>
                  <th className="pb-3 pr-4">Condición</th>
                  <th className="pb-3 pr-4">Emisión</th>
                  <th className="pb-3 pr-4">Vencimiento</th>
                  <th className="pb-3 pr-4">Estado</th>
                  <th className="pb-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {paginatedInvoices.map((inv) => {
                  const sc = STATUS_CONFIG[inv.status] || STATUS_CONFIG['Borrador']
                  const isOverdue = inv.status === 'Vencida'
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => router.push(`/invoicing/${inv.id}`)}
                      className="cursor-pointer border-b border-slate-100 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-3 pr-4">
                        <Link href={`/invoicing/${inv.id}`} onClick={(event) => event.stopPropagation()} className={financeLinkClass}>
                          {inv.invoice_number || <span className="font-normal italic text-slate-400">Sin número</span>}
                        </Link>
                        {inv.point_of_sale && <span className="mt-1 block text-xs font-normal text-slate-500">{inv.point_of_sale}</span>}
                      </td>
                      <td className="pr-4">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                          inv.invoice_type === 'Proforma' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                          : inv.invoice_type === 'Factura' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                          : inv.invoice_type === 'Nota de Crédito' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                          : 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
                        }`}>
                          {inv.invoice_type === 'Nota de Crédito' ? 'NC' : inv.invoice_type === 'Nota de Débito' ? 'ND' : inv.invoice_type}
                        </span>
                      </td>
                      <td className="pr-4 text-slate-700 dark:text-slate-300">
                        {inv.cliente_nombre || '—'}
                      </td>
                      <td className="pr-4 text-slate-600 dark:text-slate-400">
                        {inv.payment_condition === 'Credito'
                          ? `Crédito · ${inv.credit_days || 0} días`
                          : inv.payment_condition || '—'}
                      </td>
                      <td className="pr-4 text-slate-600 dark:text-slate-400">
                        {formatDate(inv.issue_date, '—')}
                      </td>
                      <td className={`pr-4 ${isOverdue ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400'}`}>
                        {formatDate(inv.due_date, '—')}
                        {isOverdue && <span className="ml-1 text-xs">⚠</span>}
                      </td>
                      <td className="pr-4">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${sc.color}`}>
                          {sc.icon}
                          {sc.label}
                        </span>
                      </td>
                      <td className="text-right font-semibold text-slate-900 dark:text-white">
                        {formatMoney(inv.total, inv.currency)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <Pagination
              page={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        </div>
      )}
        </>
      )}
    </div>
  )
}
