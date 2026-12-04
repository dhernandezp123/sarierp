'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Copy, ExternalLink, FileText, History, Mail, MapPin, Package, ScanLine, Search, X } from 'lucide-react'
import { loadMiamiInventory } from '@/src/lib/miami-reads'
import { readAllReportRows } from '@/src/lib/report-query'

import { supabase } from '@/src/lib/supabase/client'
import { useUser } from '@/src/hooks/useUser'
import { sendMiamiPackageAssignmentEmail } from '@/src/lib/miami-assignment-email'
import { formatMiamiDateTime, toMiamiDateInputValue } from '@/src/lib/format'
import { cardClass, fieldClass, fieldLabelClass } from '@/src/lib/ui-classes'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import { EmptyState } from '@/src/components/ui/EmptyState'
import { Pagination } from '@/src/components/ui/Pagination'

// ─── Types ───────────────────────────────────────────────────────────────────

type Pkg = {
  id: string
  tracking_number: string
  carrier: string | null
  tipo_carga: string | null
  cargo_status: string | null
  status: string
  weight_lbs: number | null
  warehouse_number: string | null
  cliente_id: string | null
  rack_location: string | null
  manifest_id: string | null
  received_at: string
  clientes?: { nombre: string | null } | null
  miami_package_documents?: PackageDocument[] | null
}

type PackageDocument = {
  id: string
  file_name: string
  file_path: string
  status: string
  created_at: string
}

type ScannedItem = {
  packageId: string
  tracking: string
  warehouse: string | null
  cliente: string | null
  rack: string
}

type PackageEvent = {
  id: string
  event_type: string
  old_status: string | null
  new_status: string | null
  notes: string | null
  created_at: string
  metadata: Record<string, unknown> | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const CARGO_STATUSES = [
  'Recibido en Miami',
  'En Consolidación',
  'En Tránsito',
  'Llegado Honduras',
  'Entregado',
] as const

type CargoStatus = typeof CARGO_STATUSES[number]

const STATUS_CLS: Record<CargoStatus, string> = {
  'Recibido en Miami':  'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  'En Consolidación':   'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  'En Tránsito':        'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  'Llegado Honduras':   'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  'Entregado':          'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
}

const shiftDateKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const nextStatus = (current: CargoStatus | string | null): CargoStatus | null => {
  if (!current) return 'En Consolidación'
  const idx = CARGO_STATUSES.indexOf(current as CargoStatus)
  if (idx === -1 || idx === CARGO_STATUSES.length - 1) return null
  return CARGO_STATUSES[idx + 1]
}

const previousStatus = (current: CargoStatus | string | null): CargoStatus | null => {
  if (!current) return null
  const idx = CARGO_STATUSES.indexOf(current as CargoStatus)
  if (idx <= 0) return null
  return CARGO_STATUSES[idx - 1]
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function InventarioPage() {
  const { profile, user } = useUser()
  const context = (profile?.tenant_id || '') + ':' + (user?.id || '')
  const loadVersion = useRef(0)
  const activeContext = useRef<string | null>(context)
  const historyVersion = useRef(0)
  const [loadedContext, setLoadedContext] = useState('')
  const [loadError, setLoadError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [packages, setPackages] = useState<Pkg[]>([])
  const [loading, setLoading]   = useState(true)
  const [search, setSearch]     = useState('')
  const [filterCargo, setFilterCargo]   = useState<string>('En bodega')
  const [filterTipo, setFilterTipo]     = useState<string>('Todos')
  const [filterSource, setFilterSource] = useState<string>('Todos')
  const [receivedFrom, setReceivedFrom] = useState('')
  const [receivedTo, setReceivedTo] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [updatingId, setUpdatingId]     = useState<string | null>(null)
  const [emailingId, setEmailingId]     = useState<string | null>(null)
  const [historyPackage, setHistoryPackage] = useState<Pkg | null>(null)
  const [historyEvents, setHistoryEvents] = useState<PackageEvent[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [reversePackage, setReversePackage] = useState<Pkg | null>(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [scanRack, setScanRack] = useState('')
  const [rackConfirmed, setRackConfirmed] = useState(false)
  const [scanCode, setScanCode] = useState('')
  const [scanSaving, setScanSaving] = useState(false)
  const [scanned, setScanned] = useState<ScannedItem[]>([])
  const rackRef = useRef<HTMLInputElement>(null)
  const scanRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (activeContext.current !== context) return
    const version = ++loadVersion.current
    const isCurrent = () => version === loadVersion.current && activeContext.current === context
    setLoading(true)
    setLoadError('')
    try {
      const rows = await loadMiamiInventory(supabase, isCurrent)
      if (isCurrent()) { setPackages(rows as unknown as Pkg[]); setLoadedContext(context) }
    } catch (error) {
      if (isCurrent()) setLoadError(error instanceof Error ? error.message : 'No se pudo cargar el inventario completo.')
    } finally { if (isCurrent()) setLoading(false) }
  }, [context])

  useEffect(() => {
    activeContext.current = context
    const timeout = window.setTimeout(() => void load(), 0)
    return () => { window.clearTimeout(timeout); activeContext.current = null; loadVersion.current += 1 }
  }, [load, context])

  const copyInvoiceUploadLink = async (pkg: Pkg) => {
    const link = `${window.location.origin}/portal/paquetes/${pkg.id}?section=factura-comercial#factura-comercial`
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Enlace de carga copiado', {
        description: 'El cliente deberá iniciar sesión en el portal para adjuntar la factura.',
      })
    } catch {
      toast.error('No se pudo copiar el enlace')
    }
  }

  const openLatestCommercialInvoice = async (pkg: Pkg) => {
    const latest = [...(pkg.miami_package_documents ?? [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (!latest) return

    const { data, error } = await supabase.storage
      .from('miami-package-documents')
      .createSignedUrl(latest.file_path, 60)

    if (error || !data?.signedUrl) {
      toast.error('No se pudo abrir la factura comercial')
      return
    }

    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const sendAssignmentNotice = async (pkg: Pkg) => {
    setEmailingId(pkg.id)
    const result = await sendMiamiPackageAssignmentEmail(pkg.id)
    setEmailingId(null)

    if (!result.ok) {
      toast.error('No se pudo enviar el aviso', { description: result.error })
      return
    }
    if (result.skipped) {
      toast.info('El cliente no tiene correo principal configurado')
      return
    }
    toast.success(result.alreadySent ? 'El aviso ya había sido procesado' : 'Aviso enviado al contacto principal')
  }

  const advanceStatus = async (pkg: Pkg) => {
    const next = nextStatus(pkg.cargo_status)
    if (!next) return
    setUpdatingId(pkg.id)
    const { error } = await supabase.rpc('advance_miami_package_status', {
      p_package_id: pkg.id,
      p_next_status: next,
      p_notes: null,
    })
    setUpdatingId(null)
    if (error) { toast.error(error.message); return }
    toast.success(`Estado actualizado: ${next}`)
    load()
  }

  const openHistory = async (pkg: Pkg) => {
    const version = ++historyVersion.current
    const isCurrent = () => version === historyVersion.current && activeContext.current === context
    setHistoryPackage(pkg)
    setHistoryEvents([])
    setHistoryError('')
    setHistoryLoading(true)
    try {
      const rows = await readAllReportRows((from, to) => supabase.from('miami_package_events')
        .select('id, event_type, old_status, new_status, notes, created_at, metadata')
        .eq('package_id', pkg.id).order('created_at', { ascending: false }).order('id').range(from, to),
        { label: 'historial del paquete', isCurrent })
      if (isCurrent()) setHistoryEvents(rows as PackageEvent[])
    } catch (error) {
      if (isCurrent()) setHistoryError(error instanceof Error ? error.message : 'No se pudo cargar el historial.')
    } finally { if (isCurrent()) setHistoryLoading(false) }
  }

  const reverseStatus = async () => {
    if (!reversePackage) return
    if (!reverseReason.trim()) {
      toast.error('Indica el motivo del reverso')
      return
    }
    setReversing(true)
    const { error } = await supabase.rpc('reverse_miami_package_status', {
      p_package_id: reversePackage.id,
      p_reason: reverseReason.trim(),
    })
    setReversing(false)
    if (error) { toast.error(error.message); return }
    toast.success('Estado reversado; el movimiento queda en historial')
    setReversePackage(null)
    setReverseReason('')
    load()
  }

  // ── Conteo por rack ───────────────────────────────────────────────────────
  const startCount = () => {
    if (!scanRack.trim()) {
      toast.error('Escanea o escribe el número de rack')
      return
    }
    setScanRack(scanRack.trim().toUpperCase())
    setRackConfirmed(true)
    setTimeout(() => scanRef.current?.focus(), 50)
  }

  const changeRack = () => {
    setRackConfirmed(false)
    setScanRack('')
    setScanCode('')
    setTimeout(() => rackRef.current?.focus(), 50)
  }

  const scanPackage = async () => {
    const code = scanCode.trim()
    if (!code || scanSaving) return
    setScanSaving(true)
    const { data, error } = await supabase.rpc('set_miami_package_location', {
      p_tracking: code,
      p_rack: scanRack.trim(),
    })
    setScanSaving(false)
    setScanCode('')
    scanRef.current?.focus()
    if (error) { toast.error(error.message); return }
    const row = Array.isArray(data) ? data[0] : data
    if (!row) { toast.error('Sin respuesta al ubicar el paquete'); return }
    toast.success(
      `${row.tracking_number} → Rack ${row.new_rack}${row.cliente_nombre ? ` · ${row.cliente_nombre}` : ''}`
    )
    setScanned((prev) => [
      {
        packageId: row.package_id,
        tracking: row.tracking_number,
        warehouse: row.warehouse_number,
        cliente: row.cliente_nombre,
        rack: row.new_rack,
      },
      ...prev.filter((s) => s.packageId !== row.package_id),
    ])
  }

  const closeScan = () => {
    setScanOpen(false)
    setRackConfirmed(false)
    setScanRack('')
    setScanCode('')
    setScanned([])
    load()
  }

  // ── KPIs ──────────────────────────────────────────────────────────────────
  const inBodega: CargoStatus[] = ['Recibido en Miami', 'En Consolidación']
  const isInBodega = (p: Pkg) => {
    const cs = p.cargo_status as CargoStatus | null
    return cs ? inBodega.includes(cs) : true
  }

  const kpis: Record<string, number> = {}
  CARGO_STATUSES.forEach((s) => { kpis[s] = packages.filter((p) => p.cargo_status === s).length })
  const sinRackCount = packages.filter((p) => isInBodega(p) && !p.rack_location).length

  const todayKey = toMiamiDateInputValue()
  const yesterdayKey = shiftDateKey(todayKey, -1)
  const weekStartKey = shiftDateKey(todayKey, -6)
  const activeReceivedPreset = !receivedFrom && !receivedTo
    ? 'Todos'
    : receivedFrom === todayKey && receivedTo === todayKey
      ? 'Hoy'
      : receivedFrom === yesterdayKey && receivedTo === yesterdayKey
        ? 'Ayer'
        : receivedFrom === weekStartKey && receivedTo === todayKey
          ? '7 días'
          : 'Rango'

  const applyReceivedPreset = (preset: 'Todos' | 'Hoy' | 'Ayer' | '7 días') => {
    if (preset === 'Todos') {
      setReceivedFrom('')
      setReceivedTo('')
    } else if (preset === 'Hoy') {
      setReceivedFrom(todayKey)
      setReceivedTo(todayKey)
    } else if (preset === 'Ayer') {
      setReceivedFrom(yesterdayKey)
      setReceivedTo(yesterdayKey)
    } else {
      setReceivedFrom(weekStartKey)
      setReceivedTo(todayKey)
    }
    setFilterCargo('Todos')
    setPage(1)
  }

  // ── Filters ───────────────────────────────────────────────────────────────
  const filtered = packages.filter((p) => {
    const q = search.toLowerCase()
    const matchSearch =
      !q ||
      p.tracking_number.toLowerCase().includes(q) ||
      p.warehouse_number?.toLowerCase().includes(q) ||
      p.rack_location?.toLowerCase().includes(q) ||
      p.clientes?.nombre?.toLowerCase().includes(q)

    const matchCargo =
      filterCargo === 'Todos' ? true :
      filterCargo === 'En bodega' ? isInBodega(p) :
      filterCargo === 'Sin rack' ? (isInBodega(p) && !p.rack_location) :
      p.cargo_status === filterCargo

    const matchTipo = filterTipo === 'Todos' || p.tipo_carga === filterTipo
    const matchSource = filterSource === 'Todos'
      || (filterSource === 'Individual' ? !p.manifest_id : Boolean(p.manifest_id))
    const receivedDateKey = toMiamiDateInputValue(p.received_at)
    const matchReceivedDate = (!receivedFrom || receivedDateKey >= receivedFrom)
      && (!receivedTo || receivedDateKey <= receivedTo)

    return matchSearch && matchCargo && matchTipo && matchSource && matchReceivedDate
  })

  const paginatedPackages = filtered.slice((page - 1) * pageSize, page * pageSize)

  // ─── Render ───────────────────────────────────────────────────────────────
  if (loadError) return <div className={cardClass}><p role="alert">{loadError}</p><button type="button" onClick={() => void load()} className={fieldClass}>Reintentar</button></div>
  if (loading || loadedContext !== context) return <TableSkeleton rows={6} cols={6} />

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
            Miami Bodega
          </p>
          <h1 className="mt-1 text-3xl font-bold text-slate-900 dark:text-white">Inventario</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Toda la carga en el sistema — filtra por estatus, tipo y búsqueda.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setScanOpen(true); setTimeout(() => rackRef.current?.focus(), 50) }}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
        >
          <ScanLine className="h-4 w-4" />
          Conteo por rack
        </button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {CARGO_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => { setFilterCargo(s); setPage(1) }}
            className={`rounded-2xl border p-3 text-left transition ${
              filterCargo === s
                ? 'border-blue-400 bg-blue-50 dark:border-blue-600 dark:bg-blue-950/30'
                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700/60 dark:bg-[#0b1220] dark:hover:border-slate-600'
            }`}
          >
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-tight">{s}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{kpis[s] ?? 0}</p>
          </button>
        ))}
        <button
          type="button"
          onClick={() => { setFilterCargo('Sin rack'); setPage(1) }}
          className={`rounded-2xl border p-3 text-left transition ${
            filterCargo === 'Sin rack'
              ? 'border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/30'
              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700/60 dark:bg-[#0b1220] dark:hover:border-slate-600'
          }`}
        >
          <p className="text-xs text-amber-600 dark:text-amber-400 leading-tight">Sin rack (en bodega)</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{sinRackCount}</p>
        </button>
      </div>

      {/* Filters */}
      <div className={`${cardClass} space-y-3 py-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              placeholder="Tracking, WH, rack, cliente..."
              className={`${fieldClass} pl-9`}
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {['En bodega', 'Sin rack', 'Todos', ...CARGO_STATUSES].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => { setFilterCargo(s); setPage(1) }}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  filterCargo === s
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <select value={filterTipo} onChange={(e) => { setFilterTipo(e.target.value); setPage(1) }} className={`${fieldClass} w-auto`}>
            <option value="Todos">Todos los tipos</option>
            <option>Paquetería</option>
            <option>LCL</option>
            <option>Aéreo Consolidado</option>
          </select>
          <span className="ml-auto text-xs text-slate-400">{filtered.length} paquete{filtered.length !== 1 ? 's' : ''}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">Historial de ingresos</p>
            <div className="flex flex-wrap gap-1.5">
              {(['Hoy', 'Ayer', '7 días', 'Todos'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyReceivedPreset(preset)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    activeReceivedPreset === preset
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {preset === '7 días' ? 'Últimos 7 días' : preset}
                </button>
              ))}
            </div>
          </div>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className={fieldLabelClass}>Desde</span>
            <input
              type="date"
              value={receivedFrom}
              max={receivedTo || undefined}
              onChange={(event) => { setReceivedFrom(event.target.value); setFilterCargo('Todos'); setPage(1) }}
              className={`${fieldClass} w-auto`}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className={fieldLabelClass}>Hasta</span>
            <input
              type="date"
              value={receivedTo}
              min={receivedFrom || undefined}
              onChange={(event) => { setReceivedTo(event.target.value); setFilterCargo('Todos'); setPage(1) }}
              className={`${fieldClass} w-auto`}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className={fieldLabelClass}>Origen</span>
            <select
              value={filterSource}
              onChange={(event) => { setFilterSource(event.target.value); setPage(1) }}
              className={`${fieldClass} w-auto`}
            >
              <option value="Todos">Todos los ingresos</option>
              <option value="Individual">Ingreso individual</option>
              <option value="Manifiesto">Por manifiesto</option>
            </select>
          </label>
        </div>
      </div>

      {/* Table */}
      <div className={`${cardClass} overflow-hidden p-0`}>
        {loading ? (
          <div className="p-6"><TableSkeleton rows={8} cols={8} /></div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Package className="h-6 w-6" />} title="Sin resultados" description="Ajusta los filtros para ver paquetes." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-900 dark:bg-[#081120]">
                  {['WH #', 'Tracking', 'Cliente', 'Rack', 'Tipo', 'Peso', 'Origen', 'Recibido', 'Estado', 'Factura', 'Avanzar', 'Historial'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-300 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paginatedPackages.map((p) => {
                  const cs = (p.cargo_status || 'Recibido en Miami') as CargoStatus
                  const next = nextStatus(cs)
                  const previous = previousStatus(cs)
                  return (
                    <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50/60 dark:border-slate-800 dark:hover:bg-slate-800/20">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {p.warehouse_number || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{p.tracking_number}</p>
                        {p.carrier && <p className="text-xs text-slate-400">{p.carrier}</p>}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {p.clientes?.nombre || <span className="text-slate-300 text-xs">Sin asignar</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {p.rack_location ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                            <MapPin className="h-3 w-3" />
                            {p.rack_location}
                          </span>
                        ) : (
                          <span className="text-slate-300 text-xs dark:text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {p.tipo_carga || 'Paquetería'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {p.weight_lbs ? `${p.weight_lbs} lbs` : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          p.manifest_id
                            ? 'bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}>
                          {p.manifest_id ? 'Manifiesto' : 'Individual'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap text-xs">
                        {formatMiamiDateTime(p.received_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_CLS[cs] || 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                          {cs}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(p.miami_package_documents?.length ?? 0) > 0 ? (
                            <button
                              type="button"
                              onClick={() => openLatestCommercialInvoice(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Recibida
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                              Pendiente
                            </span>
                          )}
                          {profile?.rol === 'Admin' && p.cliente_id && (
                            <>
                              <button
                                type="button"
                                onClick={() => copyInvoiceUploadLink(p)}
                                title="Copiar enlace autenticado para el cliente"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                Enlace
                              </button>
                              {p.status === 'Asignado' && (
                                <button
                                  type="button"
                                  onClick={() => sendAssignmentNotice(p)}
                                  disabled={emailingId === p.id}
                                  title="Enviar o reintentar el aviso por correo"
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-900/40"
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                  {emailingId === p.id ? 'Enviando...' : 'Avisar'}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {next && (
                            <button
                              type="button"
                              disabled={updatingId === p.id}
                              onClick={() => advanceStatus(p)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {updatingId === p.id ? '...' : `-> ${next}`}
                            </button>
                          )}
                          {previous && (
                            <button
                              type="button"
                              onClick={() => { setReversePackage(p); setReverseReason('') }}
                              className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 transition hover:bg-amber-100 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/50"
                            >
                              Reversar
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openHistory(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <History className="h-3.5 w-3.5" />
                          Ver
                        </button>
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
        )}
      </div>

      {historyPackage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#0b1220]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
                  Historial Miami
                </p>
                <h2 className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
                  {historyPackage.tracking_number}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {historyPackage.warehouse_number || 'Sin WH'} · {historyPackage.cargo_status || 'Sin estado'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPackage(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
              {historyError ? <p role="alert" className="text-red-600">{historyError}<button type="button" onClick={() => historyPackage && void openHistory(historyPackage)} className={fieldClass}>Reintentar</button></p> : historyLoading ? (
                <div className="space-y-3">
                  {[...Array(3)].map((_, index) => (
                    <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ))}
                </div>
              ) : historyEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Sin eventos registrados para este paquete.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {historyEvents.map((event) => {
                    const shipmentNumber =
                      typeof event.metadata?.shipment_number === 'string'
                        ? event.metadata.shipment_number
                        : null
                    return (
                      <div key={event.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {event.new_status || event.event_type}
                            </p>
                            {event.old_status && event.new_status && (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {event.old_status} &gt; {event.new_status}
                              </p>
                            )}
                            {shipmentNumber && (
                              <p className="mt-0.5 font-mono text-xs text-blue-600 dark:text-blue-300">
                                {shipmentNumber}
                              </p>
                            )}
                            {event.notes && (
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{event.notes}</p>
                            )}
                          </div>
                          <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                            {formatMiamiDateTime(event.created_at)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {reversePackage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#0b1220]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-600 dark:text-amber-300">
                  Reverso de estado
                </p>
                <h2 className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
                  {reversePackage.tracking_number}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {reversePackage.cargo_status || 'Sin estado'} &gt; {previousStatus(reversePackage.cargo_status) || 'Anterior'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setReversePackage(null); setReverseReason('') }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="mt-5 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Motivo del reverso <span className="text-red-500">*</span>
            </label>
            <textarea
              value={reverseReason}
              onChange={(event) => setReverseReason(event.target.value)}
              rows={3}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-amber-400 dark:focus:ring-amber-950"
              placeholder="Ej. Corrección por escaneo accidental, paquete no salió en este despacho..."
            />

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => { setReversePackage(null); setReverseReason('') }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={reverseStatus}
                disabled={reversing || !reverseReason.trim()}
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {reversing ? 'Reversando...' : 'Confirmar reverso'}
              </button>
            </div>
          </div>
        </div>
      )}

      {scanOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#0b1220]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
                  Conteo por rack
                </p>
                <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                  {rackConfirmed ? (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-blue-600 dark:text-blue-300" />
                      Rack {scanRack}
                    </span>
                  ) : (
                    'Paso 1: identifica el rack'
                  )}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {rackConfirmed
                    ? 'Escanea cada tracking; se guarda la ubicación al instante.'
                    : 'Escanea la etiqueta del rack o escribe su número.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeScan}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-5 py-4">
              {!rackConfirmed ? (
                <div className="flex gap-3">
                  <div className="relative flex-1">
                    <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={rackRef}
                      value={scanRack}
                      onChange={(e) => setScanRack(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); startCount() } }}
                      placeholder="Ej. R-01, A3, RACK-12..."
                      className={`${fieldClass} pl-9 font-mono`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={startCount}
                    disabled={!scanRack.trim()}
                    className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    Iniciar conteo
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex gap-3">
                    <div className="relative flex-1">
                      <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        ref={scanRef}
                        value={scanCode}
                        onChange={(e) => setScanCode(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scanPackage() } }}
                        placeholder="Escanea o escribe el tracking o WH#..."
                        className={`${fieldClass} pl-9 font-mono`}
                        disabled={scanSaving}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={changeRack}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Cambiar rack
                    </button>
                  </div>

                  <div className="mt-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Ubicados en esta sesión: <span className="font-semibold text-slate-900 dark:text-white">{scanned.length}</span>
                    </p>
                    {scanned.length > 0 && (
                      <div className="mt-2 max-h-[40vh] overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900/60">
                              {['Tracking', 'WH #', 'Cliente', 'Rack'].map((h) => (
                                <th key={h} className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {scanned.map((s) => (
                              <tr key={s.packageId} className="border-t border-slate-100 dark:border-slate-800">
                                <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">{s.tracking}</td>
                                <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-300">{s.warehouse || '—'}</td>
                                <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">{s.cliente || 'Sin asignar'}</td>
                                <td className="px-3 py-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-300">{s.rack}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end border-t border-slate-100 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={closeScan}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Terminar conteo
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
