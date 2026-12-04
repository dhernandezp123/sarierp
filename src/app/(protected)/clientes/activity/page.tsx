'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Activity, ChevronDown, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { useUser } from '@/src/hooks/useUser'
import { supabase } from '@/src/lib/supabase/client'
import { FinancePageHeader } from '@/src/components/invoicing/FinanceWorkspace'
import { FinancialReportExport } from '@/src/components/invoicing/FinancialReportExport'
import { Pagination } from '@/src/components/ui/Pagination'
import { EmptyState } from '@/src/components/ui/EmptyState'
import { FormField } from '@/src/components/ui/form-field'
import { canAccessPath } from '@/src/lib/permissions'
import { formatDate, formatDateTime } from '@/src/lib/format'
import { cardClass, fieldClassSm, focusRingClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import {
  activityKinds, activityOrders, activityRanges, clientActivityReport, defaultActivityFilters,
  filterClientActivity, loadClientActivity, summarizeClientActivity, type ActivityFilters, type ClientActivityRow,
} from '@/src/lib/client-activity-report'

// Keep the workspace offset for an in-tab round trip. A shared link falls back to its client row.
let lastReadingPosition: { href: string; top: number } | null = null

export default function ClientActivityPage() {
  const { user, profile, loading } = useUser()
  if (loading) return <p role="status">Consultando usuario…</p>
  if (!user || !profile || profile.status !== 'Aprobado' || !profile.is_active || !['Admin', 'Ventas', 'Contabilidad', 'Finanzas'].includes(profile.rol)) {
    return <p role="alert">No tienes permiso para consultar este reporte.</p>
  }
  return <ActivityTable canOpenProfile={canAccessPath(profile.rol, '/clientes')} key={`${user.id}:${profile.tenant_id}:${profile.rol}`}/>
}

function option<K extends string>(value: string | null, options: Record<K, string>, fallback: K): K {
  return value && Object.hasOwn(options, value) ? value as K : fallback
}

export function ActivityTable({ canOpenProfile = true }: { canOpenProfile?: boolean }) {
  const params = useSearchParams()
  const [filters, setFilters] = useState<ActivityFilters>(() => ({
    search: params.get('search') ?? '',
    order: option(params.get('order'), activityOrders, defaultActivityFilters.order),
    kind: option(params.get('kind'), activityKinds, defaultActivityFilters.kind),
    inactivity: option(params.get('inactivity'), activityRanges, defaultActivityFilters.inactivity),
  }))
  const [page, setPage] = useState(() => Math.max(1, Math.floor(Number(params.get('page'))) || 1))
  const [size, setSize] = useState(() => [50, 100].includes(Number(params.get('size'))) ? Number(params.get('size')) : 25)
  const [showFilters, setShowFilters] = useState(params.get('filters') === '1')
  const [expanded, setExpanded] = useState<string | null>(null)
  const returnTo = useRef(params.get('client'))
  const [state, setState] = useState<{ rows: ClientActivityRow[]; thresholds: number[]; generatedAt: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    void loadClientActivity(async (offset, limit) => await supabase.rpc('get_client_activity', { p_offset: offset, p_limit: limit }), () => active)
      .then(data => { if (active) setState({ ...data, generatedAt: new Date().toISOString() }) })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'No se pudo consultar la actividad de clientes.') })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [refresh])

  const rows = useMemo(() => state ? filterClientActivity(state.rows, filters) : [], [state, filters])
  const report = useMemo(() => state ? clientActivityReport(rows, filters, state.generatedAt) : null, [state, rows, filters])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / size)))
  const visibleRows = rows.slice((currentPage - 1) * size, currentPage * size)
  const filterCount = Number(filters.order !== defaultActivityFilters.order) + Number(filters.kind !== 'all') + Number(filters.inactivity !== 'all')

  useEffect(() => {
    if (!state || !returnTo.current) return
    const link = document.getElementById(`client-${returnTo.current}`)
    returnTo.current = null
    link?.focus({ preventScroll: true })
    const workspace = link?.closest<HTMLElement>('[data-erp-workspace]')
    if (workspace && lastReadingPosition?.href === window.location.pathname + window.location.search) {
      workspace.scrollTop = lastReadingPosition.top
    }
    link?.scrollIntoView({ block: 'nearest' })
  }, [state])

  function change<K extends keyof ActivityFilters>(key: K, value: ActivityFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }))
    setPage(1)
  }
  function reset() {
    setFilters(defaultActivityFilters)
    setPage(1)
  }
  function reload() {
    setBusy(true)
    setError('')
    setRefresh(value => value + 1)
  }

  const navigation = new URLSearchParams()
  for (const key of Object.keys(filters) as (keyof ActivityFilters)[]) {
    if (filters[key] !== defaultActivityFilters[key]) navigation.set(key, filters[key])
  }
  if (currentPage > 1) navigation.set('page', String(currentPage))
  if (size !== 25) navigation.set('size', String(size))
  if (showFilters) navigation.set('filters', '1')

  return <div className="space-y-5">
    <FinancePageHeader eyebrow="Clientes · Seguimiento comercial" title="Actividad de clientes"
      description="Identifica a quién dar seguimiento y consulta la actividad de su cuenta." icon={Activity}
      actions={<><Link className={secondaryButtonClass} href="/clientes">Volver a clientes</Link>
        {report && !busy && !error && <FinancialReportExport compact data={report} filename="actividad-clientes" disabled={!rows.length}/>}</>}/>
    <section className={`${cardClass} flex flex-wrap items-end gap-3 !p-4`} aria-label="Filtros de actividad">
      <FormField label="Cliente" className="min-w-0 flex-1 md:min-w-44 md:max-w-xs"><input type="search" className={fieldClassSm}
        placeholder="Buscar por nombre…" value={filters.search} onChange={e => change('search', e.target.value)}/></FormField>
      <button type="button" className={`${secondaryButtonClass} !h-10 !px-3 md:hidden`} aria-expanded={showFilters}
        aria-controls="activity-filters" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={16}/> Filtros{filterCount > 0 && ` (${filterCount})`}</button>
      <div id="activity-filters" className={`${showFilters ? 'grid' : 'hidden'} w-full gap-3 sm:grid-cols-2 md:flex md:w-auto md:flex-wrap md:items-end`}>
        <FormField label="Ordenar por"><select className={fieldClassSm} value={filters.order} onChange={e => change('order', e.target.value as ActivityFilters['order'])}>
          {Object.entries(activityOrders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></FormField>
        <FormField label="Actividad"><select className={fieldClassSm} value={filters.kind} onChange={e => change('kind', e.target.value as ActivityFilters['kind'])}>
          {Object.entries(activityKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></FormField>
        <FormField label="Inactividad"><select className={fieldClassSm} value={filters.inactivity} onChange={e => change('inactivity', e.target.value as ActivityFilters['inactivity'])}>
          {Object.entries(activityRanges).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></FormField>
        <button type="button" aria-label="Restablecer filtros" title="Restablecer filtros" className={`${secondaryButtonClass} !h-10 !px-3`} onClick={reset}><RotateCcw size={16}/></button>
      </div>
    </section>
    <section className={`${cardClass} space-y-4 !p-4 sm:!p-6`} aria-label="Resultados de actividad">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status">
          {state && <><p className="font-semibold">{rows.length} de {state.rows.length} clientes</p>
            <p className="text-xs text-slate-500">Última consulta · {formatDateTime(state.generatedAt)}</p></>}
          {busy && <p className="text-sm">{state ? 'Actualizando…' : 'Consultando la cartera completa…'}</p>}
        </div>
        <button type="button" aria-label="Actualizar" disabled={busy} className={`${secondaryButtonClass} !h-9 !px-3`} onClick={reload}>
          <RefreshCw size={15} className={busy ? 'motion-safe:animate-spin' : ''}/> Actualizar
        </button>
      </div>
      {error && <div role="alert" className="space-y-2 rounded-xl border border-amber-300 p-3 text-sm dark:border-amber-900/60"><p>{error} {state && 'Se muestran los datos de la última consulta.'}</p>
        <button type="button" className={secondaryButtonClass} onClick={reload}>Reintentar</button></div>}
      {state && (rows.length ? <>
        <table className="block w-full text-sm md:table"><caption className="sr-only">Cartera por actividad comercial</caption>
          <thead className="sr-only md:not-sr-only md:table-header-group"><tr className="text-left text-xs text-slate-500">
            {['Cliente', 'Días sin actividad', 'Última actividad', 'Detalle'].map(label => <th key={label} scope="col" className="px-2 py-3">{label}</th>)}
          </tr></thead>
          <tbody className="block md:table-row-group">{visibleRows.map(row => {
            const activity = summarizeClientActivity(row)
            const highlighted = row.inactivity_days !== null && state.thresholds.some(threshold => row.inactivity_days! >= threshold)
            const query = new URLSearchParams(navigation)
            query.set('client', row.id)
            const fromActivity = `/clientes/activity?${query}`
            const isOpen = expanded === row.id
            return <Fragment key={row.id}>
              <tr className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 border-t py-3 md:table-row">
                <td className="min-w-0 md:p-2">{canOpenProfile ? <Link id={`client-${row.id}`} className={`break-words font-semibold text-blue-700 hover:underline dark:text-blue-300 ${focusRingClass}`}
                  href={`/clientes/${encodeURIComponent(row.id)}?desde=actividad&${query}`} prefetch={false}
                  onNavigate={() => {
                    const workspace = document.querySelector<HTMLElement>('[data-erp-workspace]')
                    lastReadingPosition = workspace ? { href: fromActivity, top: workspace.scrollTop } : null
                    window.history.replaceState(null, '', fromActivity)
                  }}>{row.name}</Link> : <span className="break-words font-semibold">{row.name}</span>}</td>
                <td className="text-right md:p-2 md:text-left"><span className={highlighted ? 'font-semibold text-amber-700 dark:text-amber-300' : 'font-medium'}>
                  {row.inactivity_days === null ? 'Sin fecha base' : `${row.inactivity_days} ${row.inactivity_days === 1 ? 'día' : 'días'}`}</span>
                  {row.inactivity_days !== null && <small className="block text-xs text-slate-500">{activity.base}</small>}
                </td>
                <td className="text-slate-600 md:p-2 dark:text-slate-300">{activity.label}{activity.date && ` · ${formatDate(activity.date)}`}</td>
                <td className="text-right md:p-2"><button type="button" aria-expanded={isOpen} aria-label={`Fechas de ${row.name}`}
                  onClick={() => setExpanded(isOpen ? null : row.id)} className={`inline-flex min-h-8 items-center gap-1 rounded px-1 text-xs ${focusRingClass}`}>
                  Fechas <ChevronDown size={14} className={isOpen ? 'rotate-180' : ''}/></button></td>
              </tr>
              {isOpen && <tr className="block md:table-row"><td colSpan={4} className="block rounded-lg bg-slate-50 p-3 md:table-cell dark:bg-slate-900">
                <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    ['Registro', formatDate(row.created_date, 'Sin fecha')],
                    ['Última cotización', formatDate(row.last_quotation, 'Sin cotizaciones')],
                    ['Última operación registrada', formatDate(row.last_operation, 'Sin operaciones')],
                    ['Último movimiento efectivo', formatDate(row.last_movement, 'Sin movimiento')],
                  ].map(([label, date]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd>{date}</dd></div>)}
                </dl>
              </td></tr>}
            </Fragment>
          })}</tbody>
        </table>
        <Pagination page={currentPage} pageSize={size} total={rows.length} onPageChange={setPage} onPageSizeChange={value => { setSize(value); setPage(1) }}/>
        <p className="text-xs text-slate-500">La exportación incluye todos los resultados filtrados en el orden seleccionado.</p>
      </> : <EmptyState title={state.rows.length ? 'Sin coincidencias' : 'Sin clientes disponibles para tu usuario'}
        action={state.rows.length ? { label: 'Restablecer filtros', onClick: reset } : undefined}/>)}
      <p className="text-xs leading-relaxed text-slate-500">El movimiento efectivo corresponde a la salida real de un booking o a una recepción en Miami. Editar el perfil no reinicia el contador. Ventas consulta únicamente su cartera.</p>
    </section>
  </div>
}
