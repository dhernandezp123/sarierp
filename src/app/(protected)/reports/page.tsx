'use client'

import { loadSupplierPayables, supplierAmount, supplierPayableReportRow, type SupplierPayable } from '@/src/lib/supplier-payables'
import { FinanceReportWorkspace } from '@/src/components/accounting/FinanceReportWorkspace'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { pdf } from '@react-pdf/renderer'
import {
  BarChart3,
  FileSpreadsheet,
  FileDown,
  Filter,
  Printer,
  RefreshCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import { formatDate, formatDateTime, toDateInputValue } from '@/src/lib/format'
import { canAccessPath, canViewClientOperationsReport } from '@/src/lib/permissions'
import { Pagination } from '@/src/components/ui/Pagination'
import { readAllReportRows } from '@/src/lib/report-query'
import { SALES_VISIT_SELECT, VISIT_REPORT_COLUMNS, visitReportRows, type SalesVisit } from '@/src/lib/sales-visits'
import { defaultReportView, readReportView, reportCsvCell, reportDateBasis, reportDateMatches, reportDateRange, reportRangeLabel, reportSortValue, reportViewQuery, type ReportView, type ReportId, type DatePreset } from '@/src/lib/report-view'
import { supabase } from '@/src/lib/supabase/client'
import { useUser } from '@/src/hooks/useUser'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { PageSkeleton } from '@/src/components/ui/page-skeleton'
import { EmptyState } from '@/src/components/ui/EmptyState'
import { ReportPdf, type ReportPdfColumn, type ReportPdfData, type ReportPdfRow } from '@/src/components/pdf/report-pdf'
import {
  type CompanyBranding,
  normalizeCompanyBranding,
} from '@/src/lib/company-branding'
import { loadCurrentCompanySettings } from '@/src/lib/company-settings'
import { aggregateBookingStatus } from '@/src/lib/booking-status'
import {
  resolveBookingDocumentSummary,
  type StructuredBillOfLading,
} from '@/src/lib/booking-document-summary'


type Join<T> = T | T[] | null

type ClientJoin = { id: string | null; nombre: string | null }
type ProfileJoin = { id: string | null; nombre: string | null; apellido: string | null; email: string | null }

type QuotationRow = {
  id: string
  quotation_number: string | null
  created_at: string | null
  status: string | null
  quote_type: string | null
  tipo_transporte: string | null
  total_cost: number | string | null
  total_sale: number | string | null
  profit_amount: number | string | null
  gp_percentage: number | string | null
  loss_reason?: string | null
  loss_reason_detail?: string | null
  clientes: Join<ClientJoin>
  created_by_profile: Join<ProfileJoin>
}

type PricingHistoryRow = {
  id: string
  quotation_id: string
  old_status: string | null
  new_status: string
  created_at: string
  changed_by_profile: Join<ProfileJoin>
  quotation: Join<QuotationRow>
}

type ShipmentRow = {
  id: string
  shipment_number: string
  operational_status: string | null
  created_at: string | null
  shipping_instruction: Join<{ id: string }>
  bookings: Array<{
    id: string
    shipment_status: string | null
    booking_lifecycle_status: 'ACTIVE' | 'CANCELLED' | 'REPLACED'
    etd: string | null
    eta: string | null
    actual_etd: string | null
    actual_eta: string | null
    booking_containers: Array<{
      quantity: number | null
    }> | null
  }> | null
  quotation: Join<{
    quotation_number: string | null
    quote_type: string | null
    tipo_transporte: string | null
    clientes: Join<ClientJoin>
    created_by_profile: Join<ProfileJoin>
  }>
}

type BookingRow = {
  id: string
  shipping_instruction_id: string | null
  shipment_id: string | null
  booking_number: string | null
  carrier_booking: string | null
  master_bl: string | null
  house_bl: string | null
  carrier: string | null
  vessel_name: string | null
  voyage: string | null
  etd: string | null
  eta: string | null
  original_etd: string | null
  actual_etd: string | null
  actual_eta: string | null
  shipment_status: string | null
  booking_lifecycle_status: 'ACTIVE' | 'CANCELLED' | 'REPLACED'
  booking_schedule_revisions: Array<{
    revision_number: number
    revision_type: string
  }> | null
  created_at: string | null
  shipment: Join<{
    id: string
    shipment_number: string
    quotation: Join<{
      quote_type: string | null
      tipo_transporte: string | null
      clientes: Join<ClientJoin>
      created_by_profile: Join<ProfileJoin>
    }>
  }>
  booking_containers: Array<{
    quantity: number | null
  }> | null
  bills_of_lading: StructuredBillOfLading[] | null
}

type BookingReadinessReportRow = {
  shipment_id: string
  booking_id: string
  booking_number: string | null
  mode: string
  readiness_status: string
  blocking_count: number
  next_cutoff: string | null
  hours_remaining: number | null
  vgm_complete: boolean
  missing_vgm_containers: number
  overdue_cutoffs: number
  active_exception: boolean
  ready_to_ship: boolean
}

type InvoiceRow = {
  id: string
  invoice_number: string | null
  point_of_sale: string | null
  lugar_emision: string | null
  invoice_type: string
  status: string
  cliente_id: string | null
  cliente_nombre: string | null
  issue_date: string | null
  due_date: string | null
  payment_condition: string | null
  credit_days: number | null
  total: number | string | null
  currency: string
  clientes: Join<{
    ciudad: string | null
    tipo_cliente: string | null
    vendedor_profile: Join<{ nombre: string | null; apellido: string | null }>
  }>
}

type CustomerPaymentRow = {
  id: string
  invoice_id: string
  amount: number | string
  currency: string
  payment_date: string
  payment_method: string | null
  reference: string | null
  status: string
  invoice_fiscal_type: string | null
  point_of_sale: string | null
  invoice_payment_splits: Array<{
    payment_method: string
    amount: number | string
    reference: string | null
  }> | null
  invoice: Join<{
    invoice_number: string | null
    invoice_type: string
    cliente_nombre: string | null
    payment_condition: string | null
    credit_days: number | null
  }>
}

type ReceivableRow = {
  invoice_id: string
  invoice_number: string | null
  cliente_id: string | null
  cliente_nombre: string | null
  issue_date: string | null
  due_date: string | null
  currency: string
  original_total: number | string
  credit_notes: number | string
  debit_notes: number | string
  adjusted_total: number | string
  paid_total: number | string
  balance: number | string
  stored_status: string
  receivable_status: string
  days_overdue: number
}

type ProveedorPaymentRow = {
  id: string
  cuenta_pagar_id: string | null
  monto: number | string
  moneda: string
  fecha_pago: string | null
  metodo_pago: string | null
  cuentas_pagar: Join<{
    descripcion: string
    proveedores: Join<{ nombre: string; tipo: string }>
  }>
}

type PayableRow = SupplierPayable

type ReportRow = ReportPdfRow & {
  __href?: string
  __date?: string
  __client?: string
  __seller?: string
  __service?: string
  __status?: string
  __currency?: string
  __paymentMethod?: string
  __fiscalType?: string
  __pointOfSale?: string
  __amount?: number
  __cost?: number
  __gp?: number
  __enteredInPeriod?: number
  __approvedInPeriod?: number
  __lostInPeriod?: number
  __pendingAtClose?: number
  __overpayment?: number
  __reconciliation?: number
  __responseHours?: number
}

const REPORTS: { id: ReportId; label: string; scope: string; roles: string[] }[] = [
  { id: 'visits', label: 'Visitas', scope: 'Visitas a clientes y prospectos por fecha programada y estado actual. Las visitas históricas sin estado aparecen como Sin clasificar.', roles: ['Admin', 'Ventas'] },
  { id: 'commercial', label: 'Comercial', scope: 'Cotizaciones por estado actual, venta cotizada y utilidad; no equivale a facturación', roles: ['Admin', 'Ventas', 'Pricing', 'Contabilidad'] },
  { id: 'pricing', label: 'Pricing', scope: 'Entradas, aprobaciones, pendientes al cierre y tiempos de respuesta', roles: ['Admin', 'Pricing'] },
  { id: 'operations', label: 'Operaciones', scope: 'Shipping instructions, bookings, carrier y ETA', roles: ['Admin', 'Operaciones'] },
  { id: 'billing', label: 'Facturación', scope: 'Documentos, condiciones de pago, ajustes, cobros y saldos', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
  { id: 'customer_payments', label: 'Pagos de clientes', scope: 'Cobros por forma de pago, referencia, tipo fiscal y punto de venta', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
  { id: 'receivable', label: 'Cuentas por cobrar', scope: 'Facturas enviadas/aprobadas/vencidas pendientes', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
  { id: 'payable', label: 'Cuentas por pagar', scope: 'Obligaciones principales con NC/ND y pagos aplicados. Por pagar excluye anuladas, importes inconsistentes y obligaciones negativas; sobrepagos separados.', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
  { id: 'overdue', label: 'Vencidas', scope: 'Facturas y cuentas por pagar vencidas con días', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
  { id: 'supplier_payments', label: 'Pagos a Proveedores', scope: 'Pagos por proveedor/tipo: mensual, trimestral, anual', roles: ['Admin', 'Finanzas', 'Contabilidad'] },
]

const ALL = 'Todos'
const actionIconButtonClass = 'inline-flex min-h-10 items-center justify-center gap-2 px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0b1220] dark:text-slate-200 dark:hover:bg-slate-800'

function resolveJoin<T>(value: Join<T> | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] ?? null : value
}

function fmtMoney(value: number, currency = 'USD') {
  return `${currency} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const fmtDate = formatDate

function paymentConditionLabel(condition?: string | null, creditDays?: number | null) {
  if (!condition) return '-'
  return condition === 'Credito' ? `Crédito · ${creditDays || 0} días` : condition
}

function paymentMethodLabel(method?: string | null) {
  const labels: Record<string, string> = {
    Deposito: 'Depósito',
    'Tarjeta debito': 'Tarjeta débito',
    'Tarjeta credito': 'Tarjeta crédito',
  }
  return method ? labels[method] || method : '-'
}

function guatemalaDateKey(value: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value))
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function clientName(value: Join<ClientJoin> | undefined) {
  return resolveJoin(value)?.nombre || 'Sin cliente'
}

function sellerName(value: Join<ProfileJoin> | undefined) {
  const seller = resolveJoin(value)
  const fullName = `${seller?.nombre || ''} ${seller?.apellido || ''}`.trim()
  return fullName || seller?.email || 'Sin vendedor'
}

function quoteNumber(q: Pick<QuotationRow, 'quotation_number'>) {
  return q.quotation_number || '-'
}

function serviceLabel(quoteType?: string | null, transport?: string | null) {
  if (quoteType === 'Aduanas') return 'Servicio de Aduanas'
  return [quoteType, transport].filter(Boolean).join(' / ') || 'Sin servicio'
}

function formatResponseTime(hours?: number) {
  if (hours === undefined || !Number.isFinite(hours)) return '-'
  if (hours < 24) return `${hours.toFixed(1)} h`
  return `${(hours / 24).toFixed(1)} días`
}

function exportCSV(rows: ReportRow[], columns: ReportPdfColumn[], filename: string) {
  if (rows.length === 0) {
    toast.info('No hay filas para exportar')
    return
  }

  const csv = [
    columns.map((c) => reportCsvCell(c.label)).join(','),
    ...rows.map((row) =>
      columns.map((column) => reportCsvCell(row[column.key])).join(','),
    ),
  ].join('\n')

  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const presetRange = reportDateRange

function resolveDatePreset(dateFrom: string, dateTo: string, report: ReportId): DatePreset {
  const presets: Exclude<DatePreset, 'custom'>[] = report === 'visits'
    ? ['day', 'week', 'visit-month', 'all']
    : ['month', 'quarter', 'year', 'all']
  const match = presets.find((preset) => {
    const range = presetRange(preset)
    return range.from === dateFrom && range.to === dateTo
  })

  return match || 'custom'
}

export default function ReportsPage() {
  const { user, profile } = useUser()
  return <ReportsContent key={`${user?.id}:${profile?.tenant_id}:${profile?.rol}`} />
}

function FinancialReportPanel({ side, active }: { side: 'receivable' | 'payable'; active: boolean }) {
  const [opened, setOpened] = useState(active)
  if (active && !opened) setOpened(true)
  if (!opened) return null
  return <section hidden={!active} aria-label={side === 'receivable' ? 'Reporte de cuentas por cobrar' : 'Reporte de cuentas por pagar'}>
    <FinanceReportWorkspace side={side} title={side === 'receivable' ? 'Cuentas por cobrar' : 'Cuentas por pagar'} embedded active={active} />
  </section>
}

function ReportsContent() {
  const { profile, loading: userLoading } = useUser()
  const role = profile?.rol || ''
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const availableReports = useMemo(() => {
    const allowed = REPORTS.filter((report) => report.roles.includes(role))
    const preferred = role === 'Pricing' ? 'pricing' : role === 'Operaciones' ? 'operations' : role === 'Finanzas' || role === 'Contabilidad' ? 'billing' : 'commercial'
    return [...allowed.filter((report) => report.id === preferred), ...allowed.filter((report) => report.id !== preferred)]
  }, [role])
  const view = readReportView(searchParams, availableReports.map((report) => report.id))
  const { report: activeReport, level: operationsGranularity, from: dateFrom, to: dateTo,
    client: clientFilter, seller: sellerFilter, service: serviceFilter, status: statusFilter,
    currency: currencyFilter, method: paymentMethodFilter, fiscal: fiscalTypeFilter, pos: pointOfSaleFilter } = view
  const financialReport = activeReport === 'receivable' || activeReport === 'payable'
  const savedViews = useRef(new Map<ReportId, ReportView>())
  const updateView = (patch: Partial<ReportView>) => {
    // Pagination may change page size and page in the same event.
    const current = readReportView(new URLSearchParams(window.location.search), availableReports.map((report) => report.id))
    const next = { ...current, ...patch, page: patch.page ?? 1 }
    window.history.replaceState(null, '', pathname + '?' + reportViewQuery(next))
  }
  const selectReport = (report: ReportId) => {
    savedViews.current.set(activeReport, view)
    updateView(savedViews.current.get(report) || defaultReportView(report))
  }
  const [loading, setLoading] = useState(true)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState('')
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const loadVersion = useRef(0)
  const contextKey = activeReport + ':' + operationsGranularity
  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo)

  const [quotations, setQuotations] = useState<QuotationRow[]>([])
  const [visits, setVisits] = useState<SalesVisit[]>([])
  const [pricingHistory, setPricingHistory] = useState<PricingHistoryRow[]>([])
  const [shipments, setShipments] = useState<ShipmentRow[]>([])
  const [bookings, setBookings] = useState<BookingRow[]>([])
  const [bookingReadiness, setBookingReadiness] =
    useState<BookingReadinessReportRow[]>([])
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [customerPayments, setCustomerPayments] = useState<CustomerPaymentRow[]>([])
  const [receivables, setReceivables] = useState<ReceivableRow[]>([])
  const [payables, setPayables] = useState<PayableRow[]>([])
  const [proveedorPayments, setProveedorPayments] = useState<ProveedorPaymentRow[]>([])
  const [companyBranding, setCompanyBranding] =
    useState<CompanyBranding>(normalizeCompanyBranding(null))

  const loadReports = useCallback(async () => {
    // The embedded financial panels use the canonical cutoff report queries.
    if (activeReport === 'receivable' || activeReport === 'payable') return
    if (!role || !REPORTS.some((report) => report.id === activeReport && report.roles.includes(role))) return
    const version = ++loadVersion.current
    const isCurrent = () => loadVersion.current === version
    setLoading(true)
    setLoadError(null)
    try {
      const tasks: PromiseLike<void>[] = []
      if (activeReport === 'visits') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('sales_activities')
          .select(SALES_VISIT_SELECT)
          .eq('tipo_actividad', 'Visita')
          .is('deleted_at', null)
          .order('fecha_actividad', { ascending: true }).order('id').range(from, to),
        { label: 'visitas comerciales', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setVisits(data as unknown as SalesVisit[]) })
      )
      tasks.push(loadCurrentCompanySettings(supabase).then(({ data, error }) => {
        if (error) throw new Error('No se pudo cargar la configuración del reporte. Reintenta la consulta.')
        if (isCurrent()) setCompanyBranding(normalizeCompanyBranding(data))
      }))
      if (activeReport === 'pricing') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('quotation_status_history')
          .select(`
            id,
            quotation_id,
            old_status,
            new_status,
            created_at,
            changed_by_profile:profiles!quotation_status_history_changed_by_fkey (
              id, nombre, apellido, email
            ),
            quotation:quotations (
              id,
              quotation_number,
              created_at,
              status,
              quote_type,
              tipo_transporte,
              total_cost,
              total_sale,
              profit_amount,
              gp_percentage,
              loss_reason,
              loss_reason_detail,
              clientes ( id, nombre ),
              created_by_profile:profiles!quotations_created_by_fkey ( id, nombre, apellido, email )
            )
          `)
          .in('new_status', ['Pendiente de Fijar Precios', 'Pricing Aprobado', 'Perdida'])
          .order('created_at', { ascending: true }).order('id').range(from, to), { label: 'historial de Pricing', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setPricingHistory(data as unknown as PricingHistoryRow[]) })
      )
      if (activeReport === 'commercial') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('quotations')
          .select(`
            id,
            quotation_number,
            created_at,
            status,
            quote_type,
            tipo_transporte,
            total_cost,
            total_sale,
            profit_amount,
            gp_percentage,
            clientes ( id, nombre ),
            created_by_profile:profiles!quotations_created_by_fkey ( id, nombre, apellido, email )
          `)
          .is('deleted_at', null)
          .order('created_at', { ascending: false }).order('id').range(from, to), { label: 'cotizaciones', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setQuotations(data as unknown as QuotationRow[]) })
      )
      if (activeReport === 'operations' && operationsGranularity === 'operations') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('shipments')
          .select(`
            id,
            shipment_number,
            operational_status,
            created_at,
            shipping_instruction:shipping_instructions!inner (
              id, deleted_at
            ),
            bookings (
              id,
              shipment_status,
              booking_lifecycle_status,
              etd,
              eta,
              actual_etd,
              actual_eta,
              booking_containers (
                quantity
              )
            ),
            quotation:quotations (
              quotation_number,
              quote_type,
              tipo_transporte,
              clientes ( id, nombre ),
              created_by_profile:profiles!quotations_created_by_fkey ( id, nombre, apellido, email )
            )
          `)
          .is('shipping_instruction.deleted_at', null)
          .order('created_at', { ascending: false }).order('id').range(from, to), { label: 'operaciones', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setShipments(data as unknown as ShipmentRow[]) })
      )
      if (activeReport === 'operations' && operationsGranularity !== 'operations') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('bookings')
          .select(`
            id,
            shipment_id,
            shipping_instruction_id,
            booking_number,
            carrier_booking,
            master_bl,
            house_bl,
            carrier,
            vessel_name,
            voyage,
            etd,
            eta,
            original_etd,
            actual_etd,
            actual_eta,
            shipment_status,
            booking_lifecycle_status,
            created_at,
            shipment:shipments!bookings_shipment_id_fkey (
              id,
              shipment_number,
              quotation:quotations (
                quote_type,
                tipo_transporte,
                clientes ( id, nombre ),
                created_by_profile:profiles!quotations_created_by_fkey ( id, nombre, apellido, email )
              )
            ),
            booking_containers (
              quantity
            ),
            booking_schedule_revisions (
              revision_number,
              revision_type
            ),
            bills_of_lading (
              id,
              bl_type,
              bl_number,
              status,
              release_type,
              created_at
            )
          `)
          .order('created_at', { ascending: false }).order('id').range(from, to), { label: 'bookings', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setBookings(data as unknown as BookingRow[]) })
      )
      if (activeReport === 'operations' && operationsGranularity === 'readiness') tasks.push(
        readAllReportRows((from, to) => supabase.rpc('get_booking_readiness_report_v1').order('booking_id').range(from, to), { label: 'preparación de embarques', key: 'booking_id', isCurrent })
          .then((data) => { if (isCurrent()) setBookingReadiness(data as unknown as BookingReadinessReportRow[]) })
      )
      if (['billing', 'receivable', 'overdue'].includes(activeReport)) tasks.push(
        readAllReportRows((from, to) => supabase
          .from('invoice_receivables')
          .select('*')
          .order('due_date', { ascending: true, nullsFirst: false }).order('invoice_id').range(from, to), { label: 'cuentas por cobrar', key: 'invoice_id', isCurrent })
          .then((data) => { if (isCurrent()) setReceivables(data as unknown as ReceivableRow[]) })
      )
      if (['billing', 'receivable'].includes(activeReport)) tasks.push(
        readAllReportRows((from, to) => supabase
          .from('invoices')
          .select(`
            id, invoice_number, point_of_sale, lugar_emision, invoice_type, status,
            cliente_id, cliente_nombre,
            issue_date, due_date, payment_condition, credit_days, total, currency,
            clientes!invoices_cliente_id_fkey(
              ciudad,
              tipo_cliente,
              vendedor_profile:profiles!clientes_vendedor_asignado_fkey(nombre, apellido)
            )
          `)
          .is('deleted_at', null)
          .order('issue_date', { ascending: false }).order('id').range(from, to), { label: 'facturas', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setInvoices(data as unknown as InvoiceRow[]) })
      )
      if (['billing', 'customer_payments'].includes(activeReport)) tasks.push(
        readAllReportRows((from, to) => supabase
          .from('invoice_payments')
          .select(`
            id, invoice_id, amount, currency, payment_date, payment_method,
            reference, status, invoice_fiscal_type, point_of_sale,
            invoice_payment_splits(payment_method, amount, reference),
            invoice:invoices!invoice_payments_invoice_id_fkey(
              invoice_number, invoice_type, cliente_nombre,
              payment_condition, credit_days
            )
          `)
          .order('payment_date', { ascending: false }).order('id').range(from, to), { label: 'pagos de clientes', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setCustomerPayments(data as unknown as CustomerPaymentRow[]) })
      )
      if (['payable', 'overdue'].includes(activeReport)) tasks.push(
        loadSupplierPayables(supabase, { isCurrent })
          .then(data => { if (isCurrent()) setPayables(data) })
      )
      if (activeReport === 'supplier_payments') tasks.push(
        readAllReportRows((from, to) => supabase
          .from('pagos_proveedor')
          .select(`
            id, cuenta_pagar_id, monto, moneda, fecha_pago, metodo_pago,
            cuentas_pagar(
              descripcion,
              proveedores(nombre, tipo)
            )
          `)
          .eq('status', 'Aplicado').order('fecha_pago', { ascending: false }).order('id').range(from, to), { label: 'pagos a proveedores', key: 'id', isCurrent })
          .then((data) => { if (isCurrent()) setProveedorPayments(data as unknown as ProveedorPaymentRow[]) })
      )
      await Promise.all(tasks)
      if (isCurrent()) { setLoadedFor(contextKey); setLoadedAt(new Date()); setLoading(false) }
    } catch (error) {
      if (isCurrent()) {
        loadVersion.current += 1
        setLoadError(error instanceof Error ? error.message : 'No se pudo completar la consulta. Reintenta el reporte.')
        setLoading(false)
      }
    }
  }, [role, activeReport, operationsGranularity, contextKey])

  useEffect(() => {
    if (userLoading) return
    const timeout = window.setTimeout(() => { void loadReports() }, 0)
    return () => { window.clearTimeout(timeout); loadVersion.current += 1 }
  }, [loadReports, userLoading])

  const reportConfig = REPORTS.find((report) => report.id === activeReport) || REPORTS[0]
  const reportScope = activeReport === 'operations'
    ? operationsGranularity === 'operations'
      ? 'Una fila por Shipping Instruction con estado y fechas agregadas desde todos sus bookings'
      : operationsGranularity === 'bookings'
        ? 'Una fila por booking con transporte, fechas, contenedores y BL canónicos'
        : 'Una fila por booking activo con bloqueos, cut-offs y VGM'
    : reportConfig.scope
  const reportTitle = activeReport === 'operations'
    ? `Cargas · ${
        operationsGranularity === 'operations'
          ? 'Operaciones'
          : operationsGranularity === 'bookings'
            ? 'Bookings'
            : 'Readiness'
      }`
    : reportConfig.label

  const baseRows = useMemo<ReportRow[]>(() => {
    if (activeReport === 'visits') return visitReportRows(visits)
    if (activeReport === 'pricing') {
      type PricingCycle = {
        entry: PricingHistoryRow
        exit?: PricingHistoryRow
      }

      const cycles: PricingCycle[] = []
      const openByQuotation = new Map<string, PricingCycle>()

      pricingHistory.forEach((event) => {
        if (event.new_status === 'Pendiente de Fijar Precios') {
          const previousOpen = openByQuotation.get(event.quotation_id)
          if (previousOpen) previousOpen.exit = event

          const cycle = { entry: event }
          cycles.push(cycle)
          openByQuotation.set(event.quotation_id, cycle)
          return
        }

        const openCycle = openByQuotation.get(event.quotation_id)
        if (openCycle) {
          openCycle.exit = event
          openByQuotation.delete(event.quotation_id)
        }
      })

      const rangeFrom = dateFrom || '0000-01-01'
      const rangeTo = dateTo || toDateInputValue(new Date())

      return cycles.flatMap((cycle, index) => {
        const quotation = resolveJoin(cycle.entry.quotation)
        if (!quotation) return []

        const entryDate = guatemalaDateKey(cycle.entry.created_at)
        const exitDate = cycle.exit
          ? guatemalaDateKey(cycle.exit.created_at)
          : ''
        const exitAtClose = Boolean(exitDate && exitDate <= rangeTo)
        const enteredInPeriod = entryDate >= rangeFrom && entryDate <= rangeTo
        const approvedInPeriod = Boolean(
          cycle.exit?.new_status === 'Pricing Aprobado' &&
          exitDate >= rangeFrom &&
          exitDate <= rangeTo
        )
        const lostInPeriod = Boolean(
          cycle.exit?.new_status === 'Perdida' &&
          exitDate >= rangeFrom &&
          exitDate <= rangeTo
        )
        const pendingAtClose = entryDate <= rangeTo && !exitAtClose

        if (!enteredInPeriod && !approvedInPeriod && !lostInPeriod && !pendingAtClose) {
          return []
        }

        const responseHours =
          cycle.exit?.new_status === 'Pricing Aprobado'
            ? Math.max(
                0,
                (new Date(cycle.exit.created_at).getTime() -
                  new Date(cycle.entry.created_at).getTime()) /
                  3600000
              )
            : undefined
        const outcome = exitAtClose
          ? cycle.exit?.new_status || 'Cerrado'
          : 'Pendiente al cierre'
        const responseAtClose =
          exitAtClose && cycle.exit?.new_status === 'Pricing Aprobado'
            ? responseHours
            : undefined
        const client = clientName(quotation.clientes)
        const responsibleName = cycle.exit
          ? sellerName(cycle.exit.changed_by_profile)
          : 'Sin responsable'
        const responsible = responsibleName === 'Sin vendedor'
          ? 'Sin responsable'
          : responsibleName
        const service = serviceLabel(
          quotation.quote_type,
          quotation.tipo_transporte
        )

        return [{
          __key: `${quotation.id}-${cycle.entry.id}-${index}`,
          __href: '/pricing-comparison?quotation=' + quotation.id,
          __date: '',
          __client: client,
          __seller: responsible,
          __service: service,
          __status: outcome,
          __currency: 'USD',
          __amount: Number(quotation.total_sale || 0),
          __cost: Number(quotation.total_cost || 0),
          __gp: Number(quotation.profit_amount || 0),
          __enteredInPeriod: enteredInPeriod ? 1 : 0,
          __approvedInPeriod: approvedInPeriod ? 1 : 0,
          __lostInPeriod: lostInPeriod ? 1 : 0,
          __pendingAtClose: pendingAtClose ? 1 : 0,
          __responseHours:
            approvedInPeriod && responseHours !== undefined ? responseHours : -1,
          numero: quoteNumber(quotation),
          cliente: client,
          servicio: service,
          entrada: fmtDate(entryDate),
          salida: exitAtClose ? fmtDate(exitDate) : '-',
          resultado: outcome,
          motivo: outcome === 'Perdida'
            ? [quotation.loss_reason, quotation.loss_reason_detail]
                .filter(Boolean)
                .join(': ') || '-'
            : '-',
          responsable: responsible,
          respuesta: formatResponseTime(responseAtClose),
          venta: fmtMoney(Number(quotation.total_sale || 0)),
          gp: fmtMoney(Number(quotation.profit_amount || 0)),
        }]
      })
    }

    if (activeReport === 'commercial') {
      return quotations.map((q) => {
        const client = clientName(q.clientes)
        const seller = sellerName(q.created_by_profile)
        const service = serviceLabel(q.quote_type, q.tipo_transporte)
        const cost = Number(q.total_cost || 0)
        const sale = Number(q.total_sale || 0)
        const profit = Number(q.profit_amount || 0)
        const gp = sale > 0 ? (profit / sale) * 100 : Number(q.gp_percentage || 0)
        return {
          __key: q.id,
          __href: role === 'Pricing' ? '/pricing-comparison?quotation=' + q.id : '/quotations/' + q.id,
          __date: q.created_at ? guatemalaDateKey(q.created_at) : '',
          __client: client,
          __seller: seller,
          __service: service,
          __status: q.status || '',
          __currency: 'USD',
          __amount: sale,
          __cost: cost,
          __gp: profit,
          numero: quoteNumber(q),
          fecha: fmtDate(q.created_at ? guatemalaDateKey(q.created_at) : null),
          cliente: client,
          vendedor: seller,
          servicio: service,
          estado: q.status || '-',
          costo: fmtMoney(cost),
          venta: fmtMoney(sale),
          gp: fmtMoney(profit),
          margen: `${gp.toFixed(1)}%`,
        }
      })
    }

    if (activeReport === 'operations') {
      if (operationsGranularity === 'operations') {
        return shipments.map((shipment) => {
          const q = resolveJoin(shipment.quotation)
          const client = clientName(q?.clientes)
          const seller = sellerName(q?.created_by_profile)
          const service = serviceLabel(q?.quote_type, q?.tipo_transporte)
          const operationBookings = (shipment.bookings || []).filter(
            (booking) => booking.booking_lifecycle_status === 'ACTIVE'
          )
          const status =
            shipment.operational_status ||
            aggregateBookingStatus(operationBookings, 'Sin bookings')
          const etdValues = operationBookings
            .map((booking) => booking.actual_etd || booking.etd)
            .filter((value): value is string => Boolean(value))
            .sort()
          const etaValues = operationBookings
            .map((booking) => booking.actual_eta || booking.eta)
            .filter((value): value is string => Boolean(value))
            .sort()
          const containerTotal = operationBookings.reduce(
            (total, booking) =>
              total +
              (booking.booking_containers || []).reduce(
                (sum, container) => sum + Number(container.quantity || 0),
                0
              ),
            0
          )

          return {
            __key: shipment.id,
            __href: resolveJoin(shipment.shipping_instruction)?.id ? '/operations/shipping-instructions/' + resolveJoin(shipment.shipping_instruction)!.id : '',
            __date: shipment.created_at ? guatemalaDateKey(shipment.created_at) : '',
            __client: client,
            __seller: seller,
            __service: service,
            __status: status,
            routing: shipment.shipment_number || '-',
            fecha: fmtDate(shipment.created_at ? guatemalaDateKey(shipment.created_at) : null),
            cliente: client,
            servicio: service,
            bookings: String(operationBookings.length),
            estado: status,
            etd: fmtDate(etdValues[0]),
            eta: fmtDate(etaValues.at(-1)),
            contenedores: String(containerTotal),
            multiple: operationBookings.length > 1 ? 'Sí' : 'No',
          }
        })
      }

      if (operationsGranularity === 'readiness') {
        return bookingReadiness.map((readiness) => {
          const booking = bookings.find(
            (candidate) => candidate.id === readiness.booking_id
          )
          const shipment = resolveJoin(booking?.shipment)
          const quotation = resolveJoin(shipment?.quotation)
          const client = clientName(quotation?.clientes)
          const seller = sellerName(quotation?.created_by_profile)
          const service = serviceLabel(
            quotation?.quote_type,
            quotation?.tipo_transporte
          )

          return {
            __key: readiness.booking_id,
            __href: booking?.shipping_instruction_id ? '/operations/shipping-instructions/' + booking.shipping_instruction_id + '/bookings/' + booking.id : '',
            __date: readiness.next_cutoff ? guatemalaDateKey(readiness.next_cutoff) : '',
            __client: client,
            __seller: seller,
            __service: service,
            __status: readiness.readiness_status,
            routing: shipment?.shipment_number || '-',
            booking:
              readiness.booking_number ||
              booking?.booking_number ||
              booking?.carrier_booking ||
              readiness.booking_id.slice(0, 8),
            cliente: client,
            modalidad: readiness.mode,
            readiness: readiness.ready_to_ship ? 'Listo' : 'Bloqueado',
            bloqueos: String(readiness.blocking_count),
            proximo_cutoff: readiness.next_cutoff
              ? fmtDate(readiness.next_cutoff)
              : '-',
            horas:
              readiness.hours_remaining === null
                ? '-'
                : Number(readiness.hours_remaining).toFixed(1),
            vgm: readiness.vgm_complete ? 'Sí' : 'No',
            vgm_pendientes: String(readiness.missing_vgm_containers),
            vencidos: String(readiness.overdue_cutoffs),
            excepcion: readiness.active_exception ? 'Sí' : 'No',
          }
        })
      }

      return bookings.map((booking) => {
        const shipment = resolveJoin(booking.shipment)
        const q = resolveJoin(shipment?.quotation)
        const client = clientName(q?.clientes)
        const seller = sellerName(q?.created_by_profile)
        const service = serviceLabel(q?.quote_type, q?.tipo_transporte)
        const containerTotal = (booking.booking_containers || []).reduce(
          (sum, container) => sum + Number(container.quantity || 0),
          0
        )
        const documents = resolveBookingDocumentSummary(
          { master_bl: booking.master_bl, house_bl: booking.house_bl },
          booking.bills_of_lading
        )
        const revisions = booking.booking_schedule_revisions || []
        const originalEtd = booking.original_etd
        const currentEtd = booking.etd
        const shiftedDays =
          originalEtd && currentEtd
            ? Math.round(
                (new Date(`${currentEtd}T00:00:00`).getTime() -
                  new Date(`${originalEtd}T00:00:00`).getTime()) /
                  86_400_000
              )
            : null

        return {
          __key: booking.id,
          __href: booking.shipping_instruction_id ? '/operations/shipping-instructions/' + booking.shipping_instruction_id + '/bookings/' + booking.id : '',
          __date: booking.created_at ? guatemalaDateKey(booking.created_at) : '',
          __client: client,
          __seller: seller,
          __service: service,
          __status: booking.shipment_status || '',
          routing: shipment?.shipment_number || '-',
          booking: booking.booking_number || booking.carrier_booking || 'Pendiente',
          cliente: client,
          carrier: booking.carrier || '-',
          nave_viaje: [booking.vessel_name, booking.voyage].filter(Boolean).join(' / ') || '-',
          etd: fmtDate(booking.actual_etd || booking.etd),
          eta: fmtDate(booking.actual_eta || booking.eta),
          estado: booking.shipment_status || '-',
          ciclo:
            booking.booking_lifecycle_status === 'ACTIVE'
              ? 'Activo'
              : booking.booking_lifecycle_status === 'REPLACED'
                ? 'Reemplazado'
                : 'Cancelado',
          revisiones: String(revisions.length),
          etd_original: fmtDate(originalEtd),
          etd_vigente: fmtDate(currentEtd),
          dias_movidos: shiftedDays === null ? '-' : String(shiftedDays),
          rollover: revisions.some(
            (revision) => revision.revision_type === 'ROLLOVER_SAME_BOOKING'
          )
            ? 'Sí'
            : 'No',
          reemplazado:
            booking.booking_lifecycle_status === 'REPLACED' ? 'Sí' : 'No',
          contenedores: String(containerTotal),
          mbl: documents.master?.number || '-',
          hbl: documents.houses.map((house) => house.number).join(', ') || '-',
        }
      })
    }

    if (activeReport === 'billing') {
      const receivableByInvoice = new Map(receivables.map((row) => [row.invoice_id, row]))
      const appliedPaymentsByInvoice = customerPayments.reduce((paymentsByInvoice, payment) => {
        if (payment.status !== 'Aplicado') return paymentsByInvoice
        const current = paymentsByInvoice.get(payment.invoice_id) || []
        current.push(payment)
        paymentsByInvoice.set(payment.invoice_id, current)
        return paymentsByInvoice
      }, new Map<string, CustomerPaymentRow[]>())

      return invoices.map((invoice) => {
        const cl = resolveJoin(invoice.clientes)
        const vp = resolveJoin(cl?.vendedor_profile)
        const vendedor = vp ? `${vp.nombre || ''} ${vp.apellido || ''}`.trim() : '-'
        const receivable = receivableByInvoice.get(invoice.id)
        const appliedPayments = appliedPaymentsByInvoice.get(invoice.id) || []
        const paymentMethods = Array.from(new Set(appliedPayments.map((payment) => paymentMethodLabel(payment.payment_method))))
        const fiscalTypes = Array.from(new Set(appliedPayments.map((payment) => payment.invoice_fiscal_type).filter(Boolean)))
        const displayStatus = receivable?.receivable_status || invoice.status
        const isIssued = !['Borrador', 'Anulada'].includes(displayStatus) && invoice.invoice_type !== 'Proforma'
        const sign = invoice.invoice_type === 'Nota de Crédito' ? -1 : 1
        const netAmount = isIssued ? sign * Number(invoice.total || 0) : 0
        return {
          __key: invoice.id,
          __pointOfSale: invoice.point_of_sale || invoice.lugar_emision || '-',
          punto_venta: invoice.point_of_sale || invoice.lugar_emision || '-',
          __href: '/invoicing/' + invoice.id,
          __date: invoice.issue_date || '',
          __client: invoice.cliente_nombre || 'Sin cliente',
          __seller: vendedor,
          __status: displayStatus,
          __currency: invoice.currency,
          __amount: netAmount,
          numero: invoice.invoice_number || '-',
          tipo: invoice.invoice_type,
          cliente: invoice.cliente_nombre || 'Sin cliente',
          segmento: cl?.tipo_cliente || '-',
          ciudad: cl?.ciudad || '-',
          vendedor,
          emision: fmtDate(invoice.issue_date),
          vencimiento: fmtDate(invoice.due_date),
          condicion: paymentConditionLabel(invoice.payment_condition, invoice.credit_days),
          metodo: paymentMethods.join(', ') || '-',
          fiscal: fiscalTypes.join(', ') || '-',
          estado: displayStatus,
          total: fmtMoney(Number(invoice.total || 0), invoice.currency),
          ajustado: receivable
            ? fmtMoney(Number(receivable.adjusted_total), invoice.currency)
            : '-',
          pagado: receivable
            ? fmtMoney(Number(receivable.paid_total), invoice.currency)
            : '-',
          saldo: receivable
            ? fmtMoney(Number(receivable.balance), invoice.currency)
            : '-',
          neto: fmtMoney(netAmount, invoice.currency),
        }
      })
    }

    if (activeReport === 'customer_payments') {
      return customerPayments.map((payment) => {
        const invoice = resolveJoin(payment.invoice)
        const splits = payment.invoice_payment_splits || []
        const detail = splits.length > 0
          ? splits.map((split) => {
              const reference = split.reference ? ` - Ref. ${split.reference}` : ''
              return `${paymentMethodLabel(split.payment_method)}: ${fmtMoney(Number(split.amount), payment.currency)}${reference}`
            }).join(' | ')
          : payment.reference || '-'
        const amount = Number(payment.amount || 0)

        return {
          __key: payment.id,
          __href: '/invoicing/' + payment.invoice_id,
          __date: payment.payment_date,
          __client: invoice?.cliente_nombre || 'Sin cliente',
          __status: payment.status,
          __currency: payment.currency,
          __paymentMethod: Array.from(new Set([
            paymentMethodLabel(payment.payment_method),
            ...splits.map((split) => paymentMethodLabel(split.payment_method)),
          ])).join('|'),
          __fiscalType: payment.invoice_fiscal_type || '-',
          __pointOfSale: payment.point_of_sale || '-',
          __amount: payment.status === 'Aplicado' ? amount : 0,
          fecha: fmtDate(payment.payment_date),
          documento: invoice?.invoice_number || '-',
          cliente: invoice?.cliente_nombre || 'Sin cliente',
          condicion: paymentConditionLabel(invoice?.payment_condition, invoice?.credit_days),
          fiscal: payment.invoice_fiscal_type || '-',
          punto_venta: payment.point_of_sale || '-',
          metodo: paymentMethodLabel(payment.payment_method),
          detalle: detail,
          estado: payment.status,
          monto: fmtMoney(amount, payment.currency),
        }
      })
    }

    if (activeReport === 'receivable') {
      const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]))
      return receivables
        .filter((receivable) =>
          Number(receivable.balance) > 0 &&
          !['Borrador', 'Anulada'].includes(receivable.stored_status)
        )
        .map((receivable) => {
          const invoice = invoiceById.get(receivable.invoice_id)
          return {
          __key: receivable.invoice_id,
          __href: '/invoicing/' + receivable.invoice_id,
          __date: receivable.due_date || receivable.issue_date || '',
          __client: receivable.cliente_nombre || 'Sin cliente',
          __status: receivable.receivable_status,
          __currency: receivable.currency,
          __amount: Number(receivable.balance),
          numero: receivable.invoice_number || '-',
          cliente: receivable.cliente_nombre || 'Sin cliente',
          emision: fmtDate(receivable.issue_date),
          vencimiento: fmtDate(receivable.due_date),
          condicion: paymentConditionLabel(invoice?.payment_condition, invoice?.credit_days),
          dias: receivable.days_overdue > 0 ? `${receivable.days_overdue} días` : '-',
          estado: receivable.receivable_status,
          factura: fmtMoney(Number(receivable.original_total), receivable.currency),
          notas: fmtMoney(Number(receivable.debit_notes) - Number(receivable.credit_notes), receivable.currency),
          pagado: fmtMoney(Number(receivable.paid_total), receivable.currency),
          saldo: fmtMoney(Number(receivable.balance), receivable.currency),
          }
        })
    }

    if (activeReport === 'payable') return payables.map(supplierPayableReportRow)

    if (activeReport === 'overdue') {
      return [
      ...receivables
        .filter((receivable) =>
          Number(receivable.balance) > 0 &&
          receivable.days_overdue > 0 &&
          !['Borrador', 'Anulada'].includes(receivable.stored_status)
        )
        .map((receivable) => ({
          __key: `ar-${receivable.invoice_id}`,
          __href: '/invoicing/' + receivable.invoice_id,
          __date: receivable.due_date || '',
          __client: receivable.cliente_nombre || 'Sin cliente',
          __status: receivable.receivable_status,
          __currency: receivable.currency,
          __amount: Number(receivable.balance),
          tipo: 'Por cobrar',
          tercero: receivable.cliente_nombre || 'Sin cliente',
          documento: receivable.invoice_number || '-',
          vencimiento: fmtDate(receivable.due_date),
          dias: `${receivable.days_overdue} días`,
          estado: receivable.receivable_status,
          monto: fmtMoney(Number(receivable.balance), receivable.currency),
        })),
      ...payables
        .filter(payable => payable.days_overdue > 0)
        .map((payable) => {
          const supplier = resolveJoin(payable.proveedores)
          const balance = supplierAmount(payable.pending_balance) ?? 0
          return {
            __key: `ap-${payable.id}`,
            __href: '/accounts-payable/' + payable.id,
            __date: payable.fecha_vencimiento || '',
            __client: supplier?.nombre || 'Sin proveedor',
            __status: payable.status,
            __currency: payable.moneda,
            __amount: balance,
            tipo: 'Por pagar',
            tercero: supplier?.nombre || 'Sin proveedor',
            documento: payable.numero_factura_proveedor || payable.descripcion,
            vencimiento: fmtDate(payable.fecha_vencimiento),
            dias: `${payable.days_overdue} días`,
            estado: payable.status,
            monto: fmtMoney(balance, payable.moneda),
          }
        }),
      ]
    }

    if (activeReport === 'supplier_payments') {
      return proveedorPayments.map((pago) => {
        const cp = resolveJoin(pago.cuentas_pagar)
        const proveedor = resolveJoin(cp?.proveedores)
        const periodo = pago.fecha_pago ? pago.fecha_pago.slice(0, 7) : '-'
        const [yr, mo] = periodo !== '-' ? periodo.split('-') : ['', '']
        const periodoLabel = yr && mo ? `${mo}/${yr}` : '-'
        const monto = Number(pago.monto || 0)
        return {
          __key: pago.id,
          __href: pago.cuenta_pagar_id ? '/accounts-payable/' + pago.cuenta_pagar_id : '',
          __paymentMethod: paymentMethodLabel(pago.metodo_pago),
          __date: pago.fecha_pago || '',
          __client: proveedor?.nombre || 'Sin proveedor',
          __currency: pago.moneda,
          __amount: monto,
          tipo: proveedor?.tipo || '-',
          proveedor: proveedor?.nombre || 'Sin proveedor',
          descripcion: cp?.descripcion || '-',
          periodo: periodoLabel,
          fecha: fmtDate(pago.fecha_pago),
          metodo: pago.metodo_pago || '-',
          monto: fmtMoney(monto, pago.moneda),
        }
      })
    }

    return []
  }, [role, activeReport, bookingReadiness, bookings, customerPayments, dateFrom, dateTo, shipments, invoices, operationsGranularity, payables, pricingHistory, proveedorPayments, quotations, receivables, visits])

  const rows = useMemo(() => {
    return baseRows.filter((row) => {
      const rowDate = row.__date || ''
      if (activeReport !== 'pricing' && !reportDateMatches(rowDate, dateFrom, dateTo)) return false
      if (view.search.trim() && !Object.entries(row).some(([key, value]) => !key.startsWith('__') && String(value).toLocaleLowerCase().includes(view.search.trim().toLocaleLowerCase()))) return false
      if (clientFilter !== ALL && row.__client !== clientFilter) return false
      if (sellerFilter !== ALL && row.__seller !== sellerFilter) return false
      if (serviceFilter !== ALL && row.__service !== serviceFilter) return false
      if (statusFilter !== ALL && row.__status !== statusFilter) return false
      if (currencyFilter !== ALL && row.__currency !== currencyFilter) return false
      if (paymentMethodFilter !== ALL && !row.__paymentMethod?.split('|').includes(paymentMethodFilter)) return false
      if (fiscalTypeFilter !== ALL && row.__fiscalType !== fiscalTypeFilter) return false
      if (pointOfSaleFilter !== ALL && row.__pointOfSale !== pointOfSaleFilter) return false
      return true
    }).sort((a, b) => {
      if (!view.sort) return 0
      const left = reportSortValue(a[view.sort]), right = reportSortValue(b[view.sort])
      const result = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'es', { numeric: true })
      return (view.direction === 'desc' ? -1 : 1) * result
    })
  }, [activeReport, view.search, view.sort, view.direction, baseRows, clientFilter, currencyFilter, dateFrom, dateTo, fiscalTypeFilter, paymentMethodFilter, pointOfSaleFilter, sellerFilter, serviceFilter, statusFilter])

  const columns = useMemo<ReportPdfColumn[]>(() => {
    if (activeReport === 'visits') return VISIT_REPORT_COLUMNS
    if (activeReport === 'pricing') {
      return [
        { key: 'numero', label: 'Cotización', width: '9%' },
        { key: 'cliente', label: 'Cliente', width: '12%' },
        { key: 'servicio', label: 'Servicio', width: '11%' },
        { key: 'entrada', label: 'Entrada', width: '8%' },
        { key: 'salida', label: 'Salida', width: '8%' },
        { key: 'resultado', label: 'Resultado', width: '10%' },
        { key: 'motivo', label: 'Motivo pérdida', width: '12%' },
        { key: 'responsable', label: 'Responsable', width: '10%' },
        { key: 'respuesta', label: 'Respuesta', width: '7%', align: 'right' },
        { key: 'venta', label: 'Venta cotizada', width: '7%', align: 'right' },
        { key: 'gp', label: 'Utilidad', width: '6%', align: 'right' },
      ]
    }

    if (activeReport === 'commercial') {
      return [
        { key: 'numero', label: 'Cotizacion', width: '11%' },
        { key: 'fecha', label: 'Fecha', width: '9%' },
        { key: 'cliente', label: 'Cliente', width: '17%' },
        { key: 'vendedor', label: 'Vendedor', width: '12%' },
        { key: 'servicio', label: 'Servicio', width: '12%' },
        { key: 'estado', label: 'Estado', width: '10%' },
        { key: 'costo', label: 'Costo', width: '10%', align: 'right' },
        { key: 'venta', label: 'Venta cotizada', width: '10%', align: 'right' },
        { key: 'gp', label: 'Utilidad', width: '8%', align: 'right' },
        { key: 'margen', label: 'Margen', width: '5%', align: 'right' },
      ]
    }
    if (activeReport === 'operations') {
      if (operationsGranularity === 'readiness') {
        return [
          { key: 'routing', label: 'Routing', width: '9%' },
          { key: 'booking', label: 'Booking', width: '9%' },
          { key: 'cliente', label: 'Cliente', width: '12%' },
          { key: 'modalidad', label: 'Modalidad', width: '8%' },
          { key: 'readiness', label: 'Readiness', width: '8%' },
          { key: 'bloqueos', label: 'Bloq.', width: '6%', align: 'right' },
          { key: 'proximo_cutoff', label: 'Próx. cut-off', width: '9%' },
          { key: 'horas', label: 'Horas', width: '6%', align: 'right' },
          { key: 'vgm', label: 'VGM', width: '5%' },
          {
            key: 'vgm_pendientes',
            label: 'VGM pend.',
            width: '7%',
            align: 'right',
          },
          { key: 'vencidos', label: 'Vencidos', width: '7%', align: 'right' },
          { key: 'excepcion', label: 'Excepción', width: '7%' },
        ]
      }
      return operationsGranularity === 'operations'
        ? [
            { key: 'routing', label: 'Routing', width: '12%' },
            { key: 'cliente', label: 'Cliente', width: '17%' },
            { key: 'servicio', label: 'Servicio', width: '12%' },
            { key: 'bookings', label: 'Bookings', width: '7%', align: 'right' },
            { key: 'estado', label: 'Estado agregado', width: '14%' },
            { key: 'etd', label: 'ETD mínima', width: '10%' },
            { key: 'eta', label: 'ETA máxima', width: '10%' },
            { key: 'contenedores', label: 'Cont.', width: '7%', align: 'right' },
            { key: 'multiple', label: 'Multi', width: '6%' },
          ]
        : [
            { key: 'routing', label: 'Routing', width: '9%' },
            { key: 'booking', label: 'Booking', width: '10%' },
            { key: 'cliente', label: 'Cliente', width: '12%' },
            { key: 'carrier', label: 'Carrier', width: '9%' },
            { key: 'nave_viaje', label: 'Nave / viaje', width: '11%' },
            { key: 'etd', label: 'ETD', width: '8%' },
            { key: 'eta', label: 'ETA', width: '8%' },
            { key: 'estado', label: 'Estado', width: '10%' },
            { key: 'ciclo', label: 'Ciclo', width: '7%' },
            { key: 'revisiones', label: 'Rev.', width: '5%', align: 'right' },
            { key: 'etd_original', label: 'ETD original', width: '8%' },
            { key: 'etd_vigente', label: 'ETD vigente', width: '8%' },
            { key: 'dias_movidos', label: 'Días mov.', width: '6%', align: 'right' },
            { key: 'rollover', label: 'Rollover', width: '6%' },
            { key: 'reemplazado', label: 'Reemplazado', width: '7%' },
            { key: 'contenedores', label: 'Cont.', width: '6%', align: 'right' },
            { key: 'mbl', label: 'MBL', width: '8%' },
            { key: 'hbl', label: 'HBL', width: '9%' },
          ]
    }
    if (activeReport === 'billing') {
      return [
        { key: 'numero', label: 'Documento', width: '8%' },
        { key: 'tipo', label: 'Tipo', width: '7%' },
        { key: 'cliente', label: 'Cliente', width: '11%' },
        { key: 'punto_venta', label: 'Punto venta', width: '8%' },
        { key: 'condicion', label: 'Condición', width: '7%' },
        { key: 'emision', label: 'Emisión', width: '7%' },
        { key: 'vencimiento', label: 'Vence', width: '7%' },
        { key: 'metodo', label: 'Forma(s)', width: '7%' },
        { key: 'fiscal', label: 'Fiscal', width: '5%' },
        { key: 'estado', label: 'Estado', width: '8%' },
        { key: 'neto', label: 'Impacto neto', width: '9%', align: 'right' },
        { key: 'pagado', label: 'Pagado', width: '8%', align: 'right' },
        { key: 'saldo', label: 'Saldo', width: '8%', align: 'right' },
      ]
    }
    if (activeReport === 'customer_payments') {
      return [
        { key: 'fecha', label: 'Fecha', width: '7%' },
        { key: 'documento', label: 'Documento', width: '8%' },
        { key: 'cliente', label: 'Cliente', width: '13%' },
        { key: 'condicion', label: 'Condición', width: '9%' },
        { key: 'fiscal', label: 'Fiscal', width: '7%' },
        { key: 'punto_venta', label: 'Punto venta', width: '10%' },
        { key: 'metodo', label: 'Forma', width: '9%' },
        { key: 'detalle', label: 'Referencia / desglose', width: '20%' },
        { key: 'estado', label: 'Estado', width: '7%' },
        { key: 'monto', label: 'Monto', width: '10%', align: 'right' },
      ]
    }
    if (activeReport === 'receivable') {
      return [
        { key: 'numero', label: 'Factura', width: '10%' },
        { key: 'cliente', label: 'Cliente', width: '16%' },
        { key: 'condicion', label: 'Condición', width: '10%' },
        { key: 'vencimiento', label: 'Vence', width: '8%' },
        { key: 'dias', label: 'Días', width: '6%', align: 'right' },
        { key: 'estado', label: 'Estado', width: '10%' },
        { key: 'factura', label: 'Factura', width: '10%', align: 'right' },
        { key: 'notas', label: 'NC/ND', width: '10%', align: 'right' },
        { key: 'pagado', label: 'Pagado', width: '10%', align: 'right' },
        { key: 'saldo', label: 'Saldo', width: '10%', align: 'right' },
      ]
    }
    if (activeReport === 'payable') {
      return [
        { key: 'proveedor', label: 'Proveedor', width: '10%' },
        { key: 'tipo', label: 'Tipo', width: '5%' },
        { key: 'factura', label: 'Factura', width: '7%' },
        { key: 'cotizacion', label: 'Cotizacion', width: '6%' },
        { key: 'descripcion', label: 'Descripcion', width: '9%' },
        { key: 'vencimiento', label: 'Vence', width: '7%' },
        { key: 'estado', label: 'Estado', width: '8%' },
        { key: 'base', label: 'Base', width: '8%', align: 'right' },
        { key: 'notas', label: 'NC / ND', width: '9%', align: 'right' },
        { key: 'ajustado', label: 'Ajustado', width: '8%', align: 'right' },
        { key: 'pagado', label: 'Pagado', width: '7%', align: 'right' },
        { key: 'saldo', label: 'Saldo', width: '8%', align: 'right' },
        { key: 'revision', label: 'Conciliacion', width: '8%' },
      ]
    }
    if (activeReport === 'overdue') {
      return [
        { key: 'tipo', label: 'Tipo', width: '13%' },
        { key: 'tercero', label: 'Cliente / Proveedor', width: '27%' },
        { key: 'documento', label: 'Documento', width: '20%' },
        { key: 'vencimiento', label: 'Vence', width: '11%' },
        { key: 'dias', label: 'Días', width: '8%', align: 'right' },
        { key: 'estado', label: 'Estado', width: '10%' },
        { key: 'monto', label: 'Monto', width: '11%', align: 'right' },
      ]
    }
    if (activeReport === 'supplier_payments') {
      return [
        { key: 'tipo', label: 'Tipo Proveedor', width: '12%' },
        { key: 'proveedor', label: 'Proveedor', width: '20%' },
        { key: 'descripcion', label: 'Descripción / Servicio', width: '24%' },
        { key: 'periodo', label: 'Período', width: '9%' },
        { key: 'fecha', label: 'Fecha', width: '9%' },
        { key: 'metodo', label: 'Método', width: '11%' },
        { key: 'monto', label: 'Monto', width: '15%', align: 'right' },
      ]
    }
    return []
  }, [activeReport, operationsGranularity])

  const options = useMemo(() => {
    const unique = (values: (string | undefined)[]) => [ALL, ...Array.from(new Set(values.filter(Boolean) as string[])).sort()]
    return {
      clients: unique(baseRows.map((row) => row.__client)),
      sellers: unique(baseRows.map((row) => row.__seller)),
      services: unique(baseRows.map((row) => row.__service)),
      statuses: activeReport === 'visits'
        ? [ALL, 'Pendiente', 'Realizada', 'Cancelada', 'Sin clasificar']
        : unique(baseRows.map((row) => row.__status)),
      currencies: unique(baseRows.map((row) => row.__currency)),
      paymentMethods: unique(baseRows.flatMap((row) => row.__paymentMethod?.split('|') || [])),
      fiscalTypes: unique(baseRows.map((row) => row.__fiscalType)),
      pointsOfSale: unique(baseRows.map((row) => row.__pointOfSale)),
    }
  }, [baseRows, activeReport])

  // REP-001: los totales se agrupan por moneda; nunca sumar USD y HNL juntos.
  const totalsByCurrency = useMemo(() => {
    const acc = new Map<string, { amount: number; cost: number; gp: number; overpayment: number }>()
    rows.forEach((row) => {
      const currency = row.__currency || 'USD'
      const entry = acc.get(currency) ?? { amount: 0, cost: 0, gp: 0, overpayment: 0 }
      entry.amount += Number(row.__amount || 0)
      entry.cost += Number(row.__cost || 0)
      entry.gp += Number(row.__gp || 0)
      entry.overpayment += Number(row.__overpayment || 0)
      acc.set(currency, entry)
    })
    return acc
  }, [rows])

  const fmtTotalsByCurrency = (key: 'amount' | 'cost' | 'gp' | 'overpayment') => {
    if (totalsByCurrency.size === 0) {
      return fmtMoney(0, currencyFilter === ALL ? 'USD' : currencyFilter)
    }
    return Array.from(totalsByCurrency.entries())
      .map(([currency, totals]) => fmtMoney(totals[key], currency))
      .join(' · ')
  }

  // El margen promedio solo es representativo cuando hay una sola moneda.
  const singleCurrencyTotals = totalsByCurrency.size === 1
    ? Array.from(totalsByCurrency.values())[0]
    : null
  const avgMargen = singleCurrencyTotals && singleCurrencyTotals.amount > 0
    ? (singleCurrencyTotals.gp / singleCurrencyTotals.amount) * 100
    : null
  const activeDatePreset = resolveDatePreset(dateFrom, dateTo, activeReport)
  const activeFilterCount = [
    clientFilter,
    sellerFilter,
    serviceFilter,
    statusFilter,
    currencyFilter,
    paymentMethodFilter,
    fiscalTypeFilter,
    pointOfSaleFilter,
  ].filter((value) => value !== ALL).length + (view.search ? 1 : 0) + (activeDatePreset === 'custom' ? 1 : 0)
  const presetButtonClass = (preset: Exclude<DatePreset, 'custom'>) =>
    `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
      activeDatePreset === preset
        ? 'border-blue-600 bg-blue-600 text-white shadow-sm dark:border-blue-400 dark:bg-blue-400 dark:text-slate-950'
        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
    }`

  // Which columns show totals per report
  const totalColumnsConfig: Record<ReportId, string[]> = {
    visits: [],
    commercial: ['costo', 'venta', 'gp', 'margen'],
    pricing: [],
    operations: [],
    billing: ['neto'],
    customer_payments: ['monto'],
    receivable: ['saldo'],
    payable: ['saldo'],
    overdue: ['monto'],
    supplier_payments: ['monto'],
  }
  const activeTotalColumns = totalColumnsConfig[activeReport]

  // Build totals row used by both table tfoot and PDF
  const pdfTotals: Record<string, string> = {}
  if (activeTotalColumns.length > 0) {
    columns.forEach((col, idx) => {
      if (col.key === 'costo') {
        pdfTotals[col.key] = fmtTotalsByCurrency('cost')
      } else if (col.key === 'gp') {
        pdfTotals[col.key] = fmtTotalsByCurrency('gp')
      } else if (col.key === 'margen') {
        pdfTotals[col.key] = rows.length > 0 && singleCurrencyTotals && avgMargen !== null ? `${avgMargen.toFixed(1)}% global` : '-'
      } else if (activeTotalColumns.includes(col.key)) {
        pdfTotals[col.key] = fmtTotalsByCurrency('amount')
      } else if (idx === 0) {
        pdfTotals[col.key] = activeReport === 'payable' ? `Por pagar (${rows.length} AP)` : `${rows.length} registros`
      } else {
        pdfTotals[col.key] = ''
      }
    })
  }

  const dateRangeLabel = reportRangeLabel(dateFrom, dateTo)
  const dateBasis = reportDateBasis(activeReport, operationsGranularity)

  const pricingMetrics = activeReport === 'pricing'
    ? {
        received: rows.reduce((sum, row) => sum + Number(row.__enteredInPeriod || 0), 0),
        approved: rows.reduce((sum, row) => sum + Number(row.__approvedInPeriod || 0), 0),
        lost: rows.reduce((sum, row) => sum + Number(row.__lostInPeriod || 0), 0),
        pending: rows.reduce((sum, row) => sum + Number(row.__pendingAtClose || 0), 0),
        responseHours: rows
          .map((row) => row.__responseHours)
          .filter((value): value is number => value !== undefined && value >= 0),
      }
    : null
  const averagePricingResponse = pricingMetrics?.responseHours.length
    ? pricingMetrics.responseHours.reduce((sum, value) => sum + value, 0) /
      pricingMetrics.responseHours.length
    : undefined

  const pdfData: ReportPdfData = {
    title: `Reporte ${reportTitle}`,
    subtitle: reportScope,
    dateRange: dateRangeLabel,
    generatedAt: formatDateTime(loadedAt),
    filters: [
      `Período: ${dateRangeLabel}`,
      dateBasis,
      view.search ? 'Búsqueda: ' + view.search : '',
      ['receivable', 'payable', 'overdue'].includes(activeReport) ? 'Saldos actuales a la fecha de consulta: ' + formatDateTime(loadedAt) : '',
      clientFilter !== ALL ? `Cliente/Proveedor: ${clientFilter}` : '',
      sellerFilter !== ALL
        ? `${activeReport === 'pricing' ? 'Responsable Pricing' : 'Vendedor'}: ${sellerFilter}`
        : '',
      serviceFilter !== ALL ? `Servicio: ${serviceFilter}` : '',
      statusFilter !== ALL ? `Estado: ${statusFilter}` : '',
      currencyFilter !== ALL ? `Moneda: ${currencyFilter}` : '',
      paymentMethodFilter !== ALL ? `Forma de pago: ${paymentMethodFilter}` : '',
      fiscalTypeFilter !== ALL ? `Tipo fiscal: ${fiscalTypeFilter}` : '',
      pointOfSaleFilter !== ALL ? `Punto de venta: ${pointOfSaleFilter}` : '',
    ].filter(Boolean),
    metrics: activeReport === 'visits'
      ? [
          { label: 'Visitas', value: String(rows.length) },
          { label: 'Por ejecutar', value: String(rows.filter((row) => row.__status === 'Pendiente').length) },
          { label: 'Pendientes vencidas', value: String(rows.filter((row) => row.vencida === 'Sí').length) },
          { label: 'Realizadas', value: String(rows.filter((row) => row.__status === 'Realizada').length) },
          { label: 'Canceladas', value: String(rows.filter((row) => row.__status === 'Cancelada').length) },
          { label: 'Sin clasificar', value: String(rows.filter((row) => row.__status === 'Sin clasificar').length) },
        ]
      : activeReport === 'payable'
      ? [
          { label: 'Obligaciones', value: String(rows.length) },
          { label: 'Por pagar sin compensar sobrepagos', value: fmtTotalsByCurrency('amount') },
          { label: 'Sobrepagos separados', value: fmtTotalsByCurrency('overpayment') },
          { label: 'Por conciliar', value: String(rows.reduce((sum, row) => sum + (row.__reconciliation || 0), 0)) },
        ]
      : activeReport === 'pricing' && pricingMetrics
      ? [
          { label: 'Cotizaciones recibidas', value: String(pricingMetrics.received) },
          { label: 'Aprobadas Pricing', value: String(pricingMetrics.approved) },
          { label: 'Pendientes en Pricing al cierre', value: String(pricingMetrics.pending) },
          { label: 'Perdidas en Pricing', value: String(pricingMetrics.lost) },
          { label: 'Respuesta promedio', value: formatResponseTime(averagePricingResponse) },
        ]
      : activeReport === 'operations'
      ? operationsGranularity === 'readiness'
        ? [
            { label: 'Bookings activos', value: String(rows.length) },
            { label: 'Listos para embarcar', value: String(rows.filter((row) => row.readiness === 'Listo').length) },
            { label: 'Con bloqueos', value: String(rows.filter((row) => row.readiness === 'Bloqueado').length) },
            { label: 'Cutoffs vencidos', value: String(rows.reduce((total, row) => total + Number(row.vencidos || 0), 0)) },
          ]
        : [
            { label: operationsGranularity === 'operations' ? 'Operaciones' : 'Bookings', value: String(rows.length) },
            { label: 'Contenedores', value: String(rows.reduce((total, row) => total + Number(row.contenedores || 0), 0)) },
            { label: operationsGranularity === 'operations' ? 'Sin bookings activos' : 'Sin ETA', value: String(rows.filter((row) => operationsGranularity === 'operations' ? Number(row.bookings) === 0 : row.eta === '-').length) },
          ]
      : activeReport === 'customer_payments'
      ? [
          { label: 'Pagos aplicados', value: String(rows.filter((row) => row.__status === 'Aplicado').length) },
          { label: 'Pagos reversados', value: String(rows.filter((row) => row.__status === 'Reversado').length) },
          { label: 'Monto aplicado', value: fmtTotalsByCurrency('amount') },
          { label: 'Período', value: dateRangeLabel },
        ]
      : activeReport === 'commercial'
      ? [
          { label: 'Cotizaciones', value: String(rows.length) },
          { label: 'Costo total', value: fmtTotalsByCurrency('cost') },
          { label: 'Venta cotizada', value: fmtTotalsByCurrency('amount') },
          { label: 'Utilidad cotizada', value: fmtTotalsByCurrency('gp') },
          { label: 'Margen global', value: rows.length > 0 && singleCurrencyTotals && avgMargen !== null ? `${avgMargen.toFixed(1)}%` : '-' },
        ]
      : [
          { label: 'Registros', value: String(rows.length) },
          { label: activeReport === 'billing' ? 'Facturación neta' : ['receivable', 'payable', 'overdue'].includes(activeReport) ? 'Saldo pendiente actual' : 'Monto pagado', value: fmtTotalsByCurrency('amount') },
          { label: 'Período', value: dateRangeLabel },
        ],
    columns,
    rows,
    totals: activeTotalColumns.length > 0 ? pdfTotals : undefined,
  }

  const [generatingPdf, setGeneratingPdf] = useState(false)

  const busy = loading || loadedFor !== contextKey
  const canExport = !busy && !loadError && !invalidRange && rows.length > 0
  const exportFilename = 'reporte-' + activeReport + '-' + (dateFrom || 'inicio') + '-' + (dateTo || 'todas')
  const handlePdf = async (open: boolean) => {
    if (!canExport || generatingPdf) return
    // Open synchronously to keep this user action compatible with popup blockers.
    const preview = open ? window.open('about:blank', '_blank') : null
    if (open && !preview) { toast.error('El navegador bloqueó la pestaña. Usa Descargar PDF.'); return }
    if (preview) preview.opener = null
    setGeneratingPdf(true)
    try {
      const blob = await pdf(<ReportPdf data={pdfData} company={companyBranding} />).toBlob()
      const url = URL.createObjectURL(blob)
      if (preview) preview.location.href = url
      else { const anchor = document.createElement('a'); anchor.href = url; anchor.download = exportFilename + '.pdf'; anchor.click() }
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch { preview?.close(); toast.error('No se pudo generar el PDF. Intenta nuevamente.') }
    finally { setGeneratingPdf(false) }
  }
  const page = Math.min(view.page, Math.max(1, Math.ceil(rows.length / view.pageSize)))
  const visibleRows = rows.slice((page - 1) * view.pageSize, page * view.pageSize)
  const showSeller = ['commercial', 'visits', 'pricing', 'operations', 'billing'].includes(activeReport)
  const showService = ['commercial', 'pricing', 'operations'].includes(activeReport)
  const showCurrency = !['operations', 'pricing', 'visits'].includes(activeReport)
  const showStatus = activeReport !== 'supplier_payments'
  const showPaymentMethod = ['customer_payments', 'supplier_payments'].includes(activeReport)

  if (userLoading) return <PageSkeleton cards={3} rows={7} />

  if (availableReports.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-6 w-6" />}
        title="Sin acceso a reportes"
        description="Tu rol no tiene reportes asignados."
      />
    )
  }

  return (
    <div className="report-print-root space-y-5">
      <style>{`
        @media print {
          aside, header, footer, .report-print-hidden {
            display: none !important;
          }
          main {
            padding: 0 !important;
            overflow: visible !important;
          }
          body {
            background: #ffffff !important;
          }
          .report-print-root {
            color: #0f172a !important;
          }
          .report-print-section {
            border: 1px solid #e2e8f0 !important;
            box-shadow: none !important;
            break-inside: avoid;
          }
          .report-print-table {
            overflow: visible !important;
          }
        }
      `}</style>

      <div className="report-print-hidden flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Reportes</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Consulta resultados y exporta el detalle con los filtros seleccionados.</p>
          {!financialReport && loadedAt && !busy && !loadError && <p className="mt-2 text-xs text-slate-500">Última consulta: {formatDateTime(loadedAt)}</p>}
        </div>
        {!financialReport && <div className="flex flex-wrap gap-2">
          {canViewClientOperationsReport(role) && <Link href="/reports/client-operations" className={actionIconButtonClass}><FileDown aria-hidden="true" className="h-4 w-4" />Operaciones por cliente</Link>}
          <button type="button" onClick={() => void loadReports()} disabled={loading} title="Actualizar" className={actionIconButtonClass}><RefreshCcw aria-hidden="true" className={loading ? 'h-4 w-4 animate-spin motion-reduce:animate-none' : 'h-4 w-4'} /><span className="sr-only">Actualizar</span></button>
          <button type="button" onClick={() => exportCSV(rows, columns, exportFilename + '.csv')} disabled={!canExport} title="Exportar CSV" className={actionIconButtonClass}><FileSpreadsheet aria-hidden="true" className="h-4 w-4" /><span className="sr-only">Exportar CSV</span></button>
          <button type="button" onClick={() => void handlePdf(false)} disabled={!canExport || generatingPdf} className={actionIconButtonClass}><FileDown aria-hidden="true" className="h-4 w-4" />{generatingPdf ? 'Generando PDF…' : 'Descargar PDF'}</button>
          <button type="button" onClick={() => void handlePdf(true)} disabled={!canExport || generatingPdf} title="Abrir PDF para imprimir" className={actionIconButtonClass}><Printer aria-hidden="true" className="h-4 w-4" /><span className="sr-only">Abrir PDF para imprimir</span></button>
        </div>}
      </div>

      <nav aria-label="Tipo de reporte" className="report-print-hidden space-y-3">
        <div className="sm:hidden">
          <label htmlFor="report-mobile" className="mb-1 block text-sm font-semibold">Reporte</label>
          <select id="report-mobile" value={activeReport} onChange={(event) => selectReport(event.target.value as ReportId)} className={`${fieldClass} w-full`}>
            {[
              { label: 'Comercial y Pricing', ids: ['commercial', 'visits', 'pricing'] },
              { label: 'Operaciones', ids: ['operations'] },
              { label: 'Finanzas', ids: ['billing', 'customer_payments', 'receivable', 'payable', 'overdue', 'supplier_payments'] },
            ].map((group) => availableReports.some((report) => group.ids.includes(report.id)) && <optgroup key={group.label} label={group.label}>{availableReports.filter((report) => group.ids.includes(report.id)).map((report) => <option key={report.id} value={report.id}>{report.label}</option>)}</optgroup>)}
          </select>
        </div>
        <div className="hidden flex-wrap gap-x-6 gap-y-3 sm:flex">
          {[
            { label: 'Comercial y Pricing', ids: ['commercial', 'visits', 'pricing'] },
            { label: 'Operaciones', ids: ['operations'] },
            { label: 'Finanzas', ids: ['billing', 'customer_payments', 'receivable', 'payable', 'overdue', 'supplier_payments'] },
          ].map((group) => availableReports.some((report) => group.ids.includes(report.id)) && (
            <div key={group.label} className="min-w-0">
              <p className="mb-2 text-xs font-semibold text-slate-500">{group.label}</p>
              <div className="flex flex-wrap gap-2">{availableReports.filter((report) => group.ids.includes(report.id)).map((report) => (
                <button key={report.id} type="button" aria-pressed={activeReport === report.id} onClick={() => selectReport(report.id)} className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${activeReport === report.id ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{report.label}</button>
              ))}</div>
            </div>
          ))}
        </div>
      </nav>

      <FinancialReportPanel side="receivable" active={activeReport === 'receivable'} />
      <FinancialReportPanel side="payable" active={activeReport === 'payable'} />

      {!financialReport && <>
      {activeReport === 'operations' && <div className="report-print-hidden flex flex-wrap items-center gap-2" aria-label="Nivel de detalle">
        {([['operations', 'Operaciones'], ['bookings', 'Bookings'], ['readiness', 'Preparación de embarques']] as const).map(([level, label]) => <button key={level} type="button" aria-pressed={operationsGranularity === level} onClick={() => updateView({ level, status: ALL, sort: '' })} className={`rounded-lg border px-3 py-2 text-sm ${operationsGranularity === level ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'}`}>{label}</button>)}
      </div>}

      <section className={`${cardClass} report-print-hidden min-w-0`} aria-label="Filtros del reporte">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold"><Filter aria-hidden="true" className="h-4 w-4" />Filtros{activeFilterCount > 0 && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">{activeFilterCount} activos</span>}</h2>
          <button type="button" aria-expanded={mobileFiltersOpen} aria-controls="report-filter-fields" onClick={() => setMobileFiltersOpen((open) => !open)} className="rounded-lg px-2 py-2 text-sm font-semibold text-blue-700 dark:text-blue-300 sm:hidden">{mobileFiltersOpen ? 'Ocultar filtros' : 'Mostrar filtros'}</button>
          <button type="button" onClick={() => updateView({ ...defaultReportView(activeReport), level: operationsGranularity })} className="rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950">Restablecer filtros</button>
        </div>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300"><strong>Filtra por:</strong> {dateBasis}.</p>
        <p className="mb-3 text-xs text-slate-500">Período: {dateRangeLabel}</p>
        {['receivable', 'payable', 'overdue'].includes(activeReport) && <p className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">{activeReport === 'overdue' ? 'Se incluyen las deudas vencidas pendientes de todos los períodos al restablecer los filtros. ' : ''}Los saldos son actuales; elegir fechas de vencimiento no reconstruye un cierre histórico.</p>}
        <div id="report-filter-fields" className={mobileFiltersOpen ? '' : 'hidden sm:block'}>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0"><label htmlFor="report-from" className="mb-1 block text-xs font-medium text-slate-500">Desde</label><input id="report-from" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => updateView({ from: event.target.value })} className={`${fieldClass} min-w-0 w-full`} /></div>
          <div className="min-w-0"><label htmlFor="report-to" className="mb-1 block text-xs font-medium text-slate-500">Hasta</label><input id="report-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => updateView({ to: event.target.value })} className={`${fieldClass} min-w-0 w-full`} /></div>
          <div className="min-w-0"><label htmlFor="report-client" className="mb-1 block text-xs font-medium text-slate-500">{['payable', 'supplier_payments'].includes(activeReport) ? 'Proveedor' : activeReport === 'overdue' ? 'Cliente / proveedor' : 'Cliente'}</label><select id="report-client" value={clientFilter} onChange={(event) => updateView({ client: event.target.value })} className={`${fieldClass} w-full`}>{options.clients.map((option) => <option key={option}>{option}</option>)}</select></div>
          {showSeller && <div className="min-w-0"><label htmlFor="report-seller" className="mb-1 block text-xs font-medium text-slate-500">{activeReport === 'pricing' ? 'Responsable Pricing' : 'Vendedor'}</label><select id="report-seller" value={sellerFilter} onChange={(event) => updateView({ seller: event.target.value })} className={`${fieldClass} w-full`}>{options.sellers.map((option) => <option key={option}>{option}</option>)}</select></div>}
          {showService && <div className="min-w-0"><label htmlFor="report-service" className="mb-1 block text-xs font-medium text-slate-500">Servicio</label><select id="report-service" value={serviceFilter} onChange={(event) => updateView({ service: event.target.value })} className={`${fieldClass} w-full`}>{options.services.map((option) => <option key={option}>{option}</option>)}</select></div>}
          {showStatus && <div className="min-w-0"><label htmlFor="report-status" className="mb-1 block text-xs font-medium text-slate-500">Estado</label><select id="report-status" value={statusFilter} onChange={(event) => updateView({ status: event.target.value })} className={`${fieldClass} w-full`}>{options.statuses.map((option) => <option key={option}>{option}</option>)}</select></div>}
          {showCurrency && <div className="min-w-0"><label htmlFor="report-currency" className="mb-1 block text-xs font-medium text-slate-500">Moneda</label><select id="report-currency" value={currencyFilter} onChange={(event) => updateView({ currency: event.target.value })} className={`${fieldClass} w-full`}>{options.currencies.map((option) => <option key={option}>{option}</option>)}</select></div>}
          {showPaymentMethod && <div className="min-w-0"><label htmlFor="report-method" className="mb-1 block text-xs font-medium text-slate-500">Forma de pago</label><select id="report-method" value={paymentMethodFilter} onChange={(event) => updateView({ method: event.target.value })} className={`${fieldClass} w-full`}>{options.paymentMethods.map((option) => <option key={option}>{option}</option>)}</select></div>}
          {activeReport === 'customer_payments' && <>
            <div className="min-w-0"><label htmlFor="report-fiscal" className="mb-1 block text-xs font-medium text-slate-500">Tipo fiscal</label><select id="report-fiscal" value={fiscalTypeFilter} onChange={(event) => updateView({ fiscal: event.target.value })} className={`${fieldClass} w-full`}>{options.fiscalTypes.map((option) => <option key={option}>{option}</option>)}</select></div>
          </>}
          {['billing', 'customer_payments'].includes(activeReport) && <div className="min-w-0"><label htmlFor="report-pos" className="mb-1 block text-xs font-medium text-slate-500">Punto de venta</label><select id="report-pos" value={pointOfSaleFilter} onChange={(event) => updateView({ pos: event.target.value })} className={`${fieldClass} w-full`}>{options.pointsOfSale.map((option) => <option key={option}>{option}</option>)}</select></div>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(activeReport === 'visits'
            ? ([['day', 'Hoy'], ['week', 'Esta semana'], ['visit-month', 'Este mes completo'], ['all', 'Todas las fechas']] as const)
            : ([['month', 'Este mes'], ['quarter', 'Trimestre actual'], ['year', 'Este año'], ['all', 'Todas las fechas']] as const)
          ).map(([preset, label]) => <button key={preset} type="button" onClick={() => updateView(presetRange(preset))} aria-pressed={activeDatePreset === preset} className={presetButtonClass(preset)}>{label}</button>)}
          {activeDatePreset === 'custom' && <span className="self-center text-xs text-amber-700 dark:text-amber-300">Período personalizado</span>}
        </div>
        </div>
        {invalidRange && <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">La fecha inicial debe ser anterior o igual a la fecha final.</p>}
      </section>

      {loadError ? <section role="alert" className={`${cardClass} space-y-3`}>
        <h2 className="text-lg font-semibold">Reporte no disponible</h2><p className="text-sm text-slate-600 dark:text-slate-300">{loadError}</p>
        <button type="button" onClick={() => void loadReports()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Reintentar</button>
      </section> : busy ? <div role="status" aria-label="Cargando reporte"><PageSkeleton cards={3} rows={7} /></div> : invalidRange ? null : <>
        <div className="report-print-section grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {pdfData.metrics.map((metric) => <div key={metric.label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#0b1220]"><p className="text-xs text-slate-500 dark:text-slate-400">{metric.label}</p><p className="mt-1 break-words text-xl font-bold tabular-nums text-slate-900 dark:text-white">{rows.length ? metric.value : 'Sin datos'}</p></div>)}
        </div>
        <section className={`${cardClass} report-print-section min-w-0`}>
          <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
            <div className="min-w-0"><h2 className="font-semibold">{reportTitle}</h2><p className="mt-1 text-xs text-slate-500">{reportScope}</p><p className="mt-1 text-xs text-slate-500">{dateRangeLabel} · {rows.length} registros</p></div>
            <div className="report-print-hidden min-w-0 lg:w-72 lg:shrink-0"><label htmlFor="report-search" className="mb-1 block text-xs font-medium text-slate-500">Buscar en el reporte</label><input id="report-search" type="search" placeholder="Documento, cliente o descripción" value={view.search} onChange={(event) => updateView({ search: event.target.value })} className={`${fieldClass} w-full`} /></div>
          </div>
          {rows.length === 0 ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Sin resultados para estos filtros" description="Prueba otro período o restablece los filtros. No se encontraron registros que coincidan." /> : <>
            <p className="mb-2 text-xs text-slate-500">Ordena con los encabezados. Los totales y las exportaciones incluyen los {rows.length} registros filtrados.</p>
            <div role="region" aria-label="Resultados del reporte" tabIndex={0} className="report-print-table max-w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                  {columns.map((column) => <th key={column.key} scope="col" aria-sort={view.sort === column.key ? view.direction === 'asc' ? 'ascending' : 'descending' : 'none'} className={`px-3 py-2 ${column.align === 'right' ? 'text-right' : ''}`}><button type="button" className="min-h-9 whitespace-nowrap font-semibold hover:text-blue-600" onClick={() => updateView({ sort: column.key, direction: view.sort === column.key && view.direction === 'asc' ? 'desc' : 'asc' })}>{column.label} {view.sort === column.key ? view.direction === 'asc' ? '↑' : '↓' : '↕'}</button></th>)}
                  <th scope="col" className="report-print-hidden px-3 py-2">Documento</th>
                </tr></thead>
                <tbody>{visibleRows.map((row) => <tr key={String(row.__key)} className="border-b border-slate-100 hover:bg-slate-50/60 dark:border-slate-800 dark:hover:bg-slate-800/30">
                  {columns.map((column) => <td key={column.key} className={`px-3 py-3 text-slate-700 dark:text-slate-300 ${column.align === 'right' ? 'text-right font-semibold tabular-nums' : ''}`}>{row[column.key]}</td>)}
                  <td className="report-print-hidden px-3 py-3">{row.__href && canAccessPath(role, row.__href.split('?')[0]) ? <Link href={row.__href} className="whitespace-nowrap font-semibold text-blue-700 underline dark:text-blue-300" aria-label={'Abrir documento ' + (row.numero || row.documento || row.booking || row.routing || row.factura || '')}>Ver documento</Link> : '—'}</td>
                </tr>)}</tbody>
                {activeTotalColumns.length > 0 && <tfoot><tr className="border-t-2 border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/60">{columns.map((column) => <td key={column.key} className={`px-3 py-3 text-xs font-bold ${column.align === 'right' ? 'text-right' : ''}`}>{pdfTotals[column.key] || ''}</td>)}<td className="report-print-hidden" /></tr></tfoot>}
              </table>
            </div>
            <div className="report-print-hidden"><Pagination page={page} pageSize={view.pageSize} total={rows.length} onPageChange={(next) => updateView({ page: next })} onPageSizeChange={(pageSize) => updateView({ pageSize })} /></div>
          </>}
        </section>
      </>}
      </>}
    </div>
  )
}
