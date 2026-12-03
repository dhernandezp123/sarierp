'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Check, CopyPlus, Edit3, PackageCheck, Plus, RotateCcw } from 'lucide-react'
import { supabase } from '@/src/lib/supabase/client'
import { formatDate, formatMoney, toDateInputValue } from '@/src/lib/format'
import { cardClass, fieldClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import {
  DTHC_STATUS_LABEL, dthcCoverage, dthcRateStatus, nextDthcValidity, validateDthcForm,
  type DthcCoverage, type DthcFormErrors, type DthcFormValues, type DthcStatus,
} from '@/src/lib/carrier-dthc'
import { FormField } from '@/src/components/ui/form-field'
import { FinanceNumberInput } from '@/src/components/ui/FinanceNumberInput'
import { Pagination } from '@/src/components/ui/Pagination'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import { EmptyState } from '@/src/components/ui/EmptyState'
import { ToggleSwitch } from '@/src/components/ui/toggle-switch'
import { CarrierBadge } from '@/src/components/ui/CarrierBadge'

type Container = { id: string; name: string; active: boolean | null; category?: string | null }
type Port = { id: string; name: string; active: boolean | null; type?: string | null; countries?: { name: string } | null }
type Carrier = { code: string; name: string; type: string; active: boolean }
type Rate = {
  id: string; carrier_code: string; container_type_id: string; port_id: string | null
  cost_amount: number; currency: string; tax_rate: number
  valid_from: string; valid_until: string; active: boolean
}
type Mode = { kind: 'new' } | { kind: 'edit'; id: string } | { kind: 'renew'; from: Rate }

const CURRENCIES = ['USD', 'HNL']
const STATUS_ORDER: DthcStatus[] = ['vigente', 'por_vencer', 'proxima', 'vencida', 'inactiva']
const statusClass: Record<DthcStatus, string> = {
  vigente: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30',
  por_vencer: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30',
  proxima: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-500/30',
  vencida: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30',
  inactiva: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
}
const coverageMeta: Record<DthcCoverage, { symbol: string; label: string; className: string }> = {
  completa: { symbol: '✓', label: 'Vigente para todos los puertos', className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  por_vencer: { symbol: '!', label: 'Vigente, vence pronto', className: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  parcial: { symbol: '◐', label: 'Solo algunos puertos', className: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' },
  sin_tarifa: { symbol: '✕', label: 'Sin DTHC vigente', className: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' },
}

const blankForm = (): DthcFormValues => ({
  carrier_code: '', container_type_id: '', port_id: '', cost_amount: '',
  currency: 'USD', tax_rate: '0', valid_from: toDateInputValue(), valid_until: '', active: true,
})

function FieldError({ message }: { message?: string }) {
  return message ? <span className="text-xs text-rose-600 dark:text-rose-300">{message}</span> : null
}

export function CarrierDthcCatalog({ carriers, containers, ports }: {
  carriers: Carrier[]; containers: Container[]; ports: Port[]
}) {
  const [rates, setRates] = useState<Rate[]>([])
  const [form, setForm] = useState<DthcFormValues>(blankForm)
  const [mode, setMode] = useState<Mode>({ kind: 'new' })
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [filterCarrier, setFilterCarrier] = useState('')
  const [filterContainer, setFilterContainer] = useState('')
  const [filterStatus, setFilterStatus] = useState<'' | DthcStatus>('')
  const [showCoverage, setShowCoverage] = useState(true)
  const formRef = useRef<HTMLDivElement>(null)
  const today = toDateInputValue()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase.from('carrier_dthc_rates').select('*')
        .order('valid_from', { ascending: false }).order('created_at', { ascending: false })
      if (error) throw error
      setLoadError('')
      setRates((data || []) as Rate[])
    } catch {
      setLoadError('No se pudo cargar el catálogo DTHC. Verifica la conexión y que la migración esté aplicada.')
      setRates([])
    } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(initialLoad)
  }, [load])

  const carrierName = useCallback((code: string) => carriers.find(c => c.code === code)?.name || code, [carriers])
  const containerName = useCallback((id: string) => containers.find(c => c.id === id)?.name || 'Contenedor no disponible', [containers])
  const portLabel = useCallback((id: string | null) => {
    if (!id) return 'Todos los puertos'
    const port = ports.find(p => p.id === id)
    return port ? `${port.name}${port.countries?.name ? ` · ${port.countries.name}` : ''}` : 'Puerto no disponible'
  }, [ports])

  const oceanCarriers = useMemo(() => carriers.filter(c => c.type === 'ocean' && c.active), [carriers])
  const activeContainers = useMemo(() => containers.filter(c => c.active !== false), [containers])
  // Los DTHC aplican a FCL; si el catálogo distingue categorías, la cobertura muestra solo FCL.
  const coverageContainers = useMemo(() => {
    const fcl = activeContainers.filter(c => /fcl/i.test(c.category || ''))
    return fcl.length ? fcl : activeContainers
  }, [activeContainers])
  const seaPorts = useMemo(() => ports.filter(p => (p.active !== false && (!p.type || p.type === 'Puerto')) || p.id === form.port_id), [ports, form.port_id])

  const statusById = useMemo(() => new Map(rates.map(r => [r.id, dthcRateStatus(r, today)])), [rates, today])
  const metrics = useMemo(() => {
    const count = (s: DthcStatus) => rates.filter(r => statusById.get(r.id) === s).length
    let gaps = 0
    for (const carrier of oceanCarriers) for (const container of coverageContainers)
      if (dthcCoverage(rates, carrier.code, container.id, today) === 'sin_tarifa') gaps++
    return { vigentes: count('vigente') + count('por_vencer'), porVencer: count('por_vencer'), gaps }
  }, [rates, statusById, oceanCarriers, coverageContainers, today])

  const filtered = useMemo(() => rates.filter(r =>
    (!filterCarrier || r.carrier_code === filterCarrier) &&
    (!filterContainer || r.container_type_id === filterContainer) &&
    (!filterStatus || statusById.get(r.id) === filterStatus)
  ), [rates, filterCarrier, filterContainer, filterStatus, statusById])
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const hasFilters = Boolean(filterCarrier || filterContainer || filterStatus)

  const errors: DthcFormErrors = submitted ? validateDthcForm(form) : {}
  const set = <K extends keyof DthcFormValues>(key: K, value: DthcFormValues[K]) => setForm(f => ({ ...f, [key]: value }))

  const focusForm = () => window.requestAnimationFrame(() =>
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  const reset = () => { setMode({ kind: 'new' }); setForm(blankForm()); setSubmitted(false) }
  const edit = (rate: Rate) => {
    setMode({ kind: 'edit', id: rate.id })
    setSubmitted(false)
    setForm({ carrier_code: rate.carrier_code, container_type_id: rate.container_type_id,
      port_id: rate.port_id || '', cost_amount: String(rate.cost_amount), currency: rate.currency,
      tax_rate: String(rate.tax_rate), valid_from: rate.valid_from, valid_until: rate.valid_until, active: rate.active })
    focusForm()
  }
  const renew = (rate: Rate) => {
    setMode({ kind: 'renew', from: rate })
    setSubmitted(false)
    setForm({ carrier_code: rate.carrier_code, container_type_id: rate.container_type_id,
      port_id: rate.port_id || '', cost_amount: String(rate.cost_amount), currency: rate.currency,
      tax_rate: String(rate.tax_rate), active: true, ...nextDthcValidity(rate.valid_from, rate.valid_until) })
    focusForm()
  }
  const startFromCoverage = (carrierCode: string, containerId: string) => {
    setMode({ kind: 'new' })
    setSubmitted(false)
    setForm({ ...blankForm(), carrier_code: carrierCode, container_type_id: containerId })
    focusForm()
  }
  const showRatesFor = (carrierCode: string, containerId: string) => {
    setFilterCarrier(carrierCode)
    setFilterContainer(containerId)
    setFilterStatus('')
    setPage(1)
  }

  const save =async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSubmitted(true)
    if (Object.keys(validateDthcForm(form)).length) {
      toast.error('Revisa los campos marcados.')
      return
    }
    setSaving(true)
    try {
      const payload = { ...form, port_id: form.port_id || null, cost_amount: Number(form.cost_amount),
        tax_rate: Number(form.tax_rate), currency: form.currency.trim().toUpperCase() }
      const result = mode.kind === 'edit'
        ? await supabase.from('carrier_dthc_rates').update(payload).eq('id', mode.id).select('id').single()
        : await supabase.from('carrier_dthc_rates').insert(payload).select('id').single()
      if (result.error) { toast.error(result.error.message); return }
      toast.success(mode.kind === 'edit' ? 'Tarifa DTHC actualizada.' : 'Tarifa DTHC agregada.', {
        description: 'Se aplicará en las próximas selecciones de tarifa FCL.',
      })
      reset()
      setPage(1)
      await load()
    } catch {
      toast.error('No se pudo guardar el DTHC. Intenta nuevamente.')
    } finally { setSaving(false) }
  }

  const formTitle = mode.kind === 'edit' ? 'Editar tarifa DTHC' : mode.kind === 'renew' ? 'Renovar tarifa DTHC' : 'Nueva tarifa DTHC'
  const disabled = saving || loading || Boolean(loadError)
  const selectableCarriers = carriers.filter(c => c.type === 'ocean' && (c.active || c.code === form.carrier_code))
  const selectableContainers = containers.filter(c => c.active !== false || c.id === form.container_type_id)
  const currencyOptions = CURRENCIES.includes(form.currency) ? CURRENCIES : [...CURRENCIES, form.currency]

  return <section className={`${cardClass} scroll-mt-32`} id="dthc-catalog">
    <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 dark:border-slate-800 lg:flex-row lg:items-start lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-300">Pricing</p>
        <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">DTHC por naviera</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
          Costo por contenedor que se carga al seleccionar una tarifa FCL, con venta igual al costo. Una tarifa de puerto específico tiene prioridad sobre «Todos los puertos».
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:w-96">
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-xs text-slate-500 dark:text-slate-400">Vigentes</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{loading ? '–' : metrics.vigentes}</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-xs text-slate-500 dark:text-slate-400">Por vencer</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-300">{loading ? '–' : metrics.porVencer}</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="text-xs text-slate-500 dark:text-slate-400">Sin cobertura</p>
          <p className="text-2xl font-bold text-rose-600 dark:text-rose-300">{loading ? '–' : metrics.gaps}</p>
        </div>
      </div>
    </div>

    {loadError && <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
      <span>{loadError}</span>
      <button type="button" onClick={() => void load()} className={secondaryButtonClass}>Reintentar</button>
    </div>}

    {!loading && !loadError && oceanCarriers.length > 0 && coverageContainers.length > 0 && <div className="mt-5 rounded-xl border border-slate-200 dark:border-slate-700/70">
      <button type="button" onClick={() => setShowCoverage(v => !v)} aria-expanded={showCoverage}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span>
          <span className="block text-sm font-semibold text-slate-900 dark:text-white">Cobertura al {formatDate(today)}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">Navieras marítimas activas por tipo de contenedor. Haz clic en una celda para registrar su tarifa.</span>
        </span>
        <span className="text-xs font-semibold text-slate-500">{showCoverage ? 'Ocultar' : 'Mostrar'}</span>
      </button>
      {showCoverage && <div className="border-t border-slate-100 px-4 pb-4 pt-3 dark:border-slate-800">
        <div className="max-h-[360px] overflow-auto">
          <table className="text-sm">
            <thead><tr>
              <th className="sticky left-0 top-0 z-10 bg-white px-2 py-2 text-left text-xs font-semibold text-slate-500 dark:bg-[#0b1220]">Naviera</th>
              {coverageContainers.map(c => <th key={c.id} className="sticky top-0 bg-white px-2 py-2 text-center text-xs font-semibold text-slate-500 dark:bg-[#0b1220]">{c.name}</th>)}
            </tr></thead>
            <tbody>{oceanCarriers.map(carrier => <tr key={carrier.code}>
              <td className="sticky left-0 bg-white px-2 py-1 dark:bg-[#0b1220]"><CarrierBadge code={carrier.code} size="sm" showName /></td>
              {coverageContainers.map(container => {
                const coverage = dthcCoverage(rates, carrier.code, container.id, today)
                const meta = coverageMeta[coverage]
                return <td key={container.id} className="px-1 py-1 text-center">
                  <button type="button" disabled={disabled} title={`${carrier.name} · ${container.name}: ${meta.label}`}
                    aria-label={`${carrier.name} ${container.name}: ${meta.label}. ${coverage === 'completa' ? 'Ver tarifas.' : 'Registrar tarifa.'}`}
                    onClick={() => coverage === 'completa'
                      ? showRatesFor(carrier.code, container.id)
                      : startFromCoverage(carrier.code, container.id)}
                    className={`h-8 w-12 rounded-lg text-sm font-bold transition hover:ring-2 hover:ring-slate-300 disabled:opacity-50 dark:hover:ring-slate-600 ${meta.className}`}>
                    {meta.symbol}
                  </button>
                </td>
              })}
            </tr>)}</tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          {(Object.keys(coverageMeta) as DthcCoverage[]).map(k => <span key={k} className="inline-flex items-center gap-1.5">
            <span className={`inline-flex h-5 w-6 items-center justify-center rounded font-bold ${coverageMeta[k].className}`}>{coverageMeta[k].symbol}</span>{coverageMeta[k].label}
          </span>)}
        </div>
      </div>}
    </div>}

    <div className="mt-5 grid gap-5 lg:grid-cols-[360px_1fr]">
      <div ref={formRef} className={`scroll-mt-24 self-start rounded-xl border p-4 transition-colors ${mode.kind === 'new' ? 'border-slate-200 dark:border-slate-700/70' : 'border-blue-300 bg-blue-50/40 dark:border-blue-500/40 dark:bg-blue-500/5'}`}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">{formTitle}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode.kind === 'edit' ? `${carrierName(form.carrier_code)} · ${containerName(form.container_type_id)}`
                : mode.kind === 'renew' ? `Nueva vigencia a partir de la que vence el ${formatDate(mode.from.valid_until)}.`
                : 'Costo unitario por contenedor.'}
            </p>
          </div>
          {mode.kind !== 'new' && <button type="button" onClick={reset} aria-label="Cancelar y volver a nueva tarifa"
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
            <RotateCcw className="h-4 w-4" />
          </button>}
        </div>
        <form onSubmit={save} noValidate>
          <fieldset disabled={disabled} className="space-y-3 disabled:opacity-60">
            <FormField label="Naviera" required>
              <select className={fieldClass} aria-invalid={Boolean(errors.carrier_code)} value={form.carrier_code} onChange={e => set('carrier_code', e.target.value)}>
                <option value="">Seleccionar naviera</option>
                {selectableCarriers.map(c => <option key={c.code} value={c.code}>{c.name}{!c.active ? ' (inactiva)' : ''}</option>)}
              </select>
              <FieldError message={errors.carrier_code} />
            </FormField>
            <FormField label="Tipo de contenedor" required>
              <select className={fieldClass} aria-invalid={Boolean(errors.container_type_id)} value={form.container_type_id} onChange={e => set('container_type_id', e.target.value)}>
                <option value="">Seleccionar contenedor</option>
                {selectableContainers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <FieldError message={errors.container_type_id} />
            </FormField>
            <FormField label="Puerto de destino" hint="Déjalo en «Todos los puertos» salvo que el puerto tenga un DTHC distinto.">
              <select className={fieldClass} value={form.port_id} onChange={e => set('port_id', e.target.value)}>
                <option value="">Todos los puertos</option>
                {seaPorts.map(p => <option key={p.id} value={p.id}>{portLabel(p.id)}</option>)}
                {form.port_id && !ports.some(p => p.id === form.port_id) && <option value={form.port_id}>Puerto no disponible</option>}
              </select>
            </FormField>
            <div className="finance-field-row">
              <FormField label="Costo unitario" required>
                <FinanceNumberInput numericKind="money" type="number" min="0" step="0.01" aria-invalid={Boolean(errors.cost_amount)} value={form.cost_amount} onChange={e => set('cost_amount', e.target.value)} />
                <FieldError message={errors.cost_amount} />
              </FormField>
              <FormField label="Moneda" financeSize="quantity" hint={form.currency !== 'USD' ? 'Si el flete está en otra moneda, Pricing no podrá aprobar la cotización hasta unificarla.' : undefined}>
                <select className={fieldClass} value={form.currency} onChange={e => set('currency', e.target.value)}>
                  {currencyOptions.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <FieldError message={errors.currency} />
              </FormField>
              <FormField label="ISV (%)" required>
                <FinanceNumberInput numericKind="percentage" type="number" min="0" max="100" step="0.01" aria-invalid={Boolean(errors.tax_rate)} value={form.tax_rate} onChange={e => set('tax_rate', e.target.value)} />
                <FieldError message={errors.tax_rate} />
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Vigente desde" required>
                <input className={fieldClass} type="date" aria-invalid={Boolean(errors.valid_from)} value={form.valid_from} onChange={e => set('valid_from', e.target.value)} />
                <FieldError message={errors.valid_from} />
              </FormField>
              <FormField label="Vigente hasta" required>
                <input className={fieldClass} type="date" min={form.valid_from || undefined} aria-invalid={Boolean(errors.valid_until)} value={form.valid_until} onChange={e => set('valid_until', e.target.value)} />
                <FieldError message={errors.valid_until} />
              </FormField>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
              <span>
                <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">Activa</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Inactiva no se aplica en nuevas selecciones.</span>
              </span>
              <ToggleSwitch checked={form.active} onChange={() => set('active', !form.active)} label="Tarifa DTHC activa" disabled={disabled} />
            </div>
            <div className="flex gap-2">
              {mode.kind !== 'new' && <button type="button" onClick={reset} className={secondaryButtonClass}>Cancelar</button>}
              <button type="submit" className={`${primaryButtonClass} flex flex-1 items-center justify-center gap-2`}>
                {mode.kind === 'edit' ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {saving ? 'Guardando…' : mode.kind === 'edit' ? 'Guardar cambios' : 'Agregar DTHC'}
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Los cambios no recalculan cotizaciones existentes; los DTHC manuales y ajustes de Pricing se conservan.
            </p>
          </fieldset>
        </form>
      </div>

      <div className="min-w-0">
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <select aria-label="Filtrar por naviera" className={fieldClass} value={filterCarrier} onChange={e => { setFilterCarrier(e.target.value); setPage(1) }}>
            <option value="">Todas las navieras</option>
            {carriers.filter(c => c.type === 'ocean' && (c.active || rates.some(r => r.carrier_code === c.code))).map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
          <select aria-label="Filtrar por contenedor" className={fieldClass} value={filterContainer} onChange={e => { setFilterContainer(e.target.value); setPage(1) }}>
            <option value="">Todos los contenedores</option>
            {containers.filter(c => c.active !== false || rates.some(r => r.container_type_id === c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select aria-label="Filtrar por estado" className={fieldClass} value={filterStatus} onChange={e => { setFilterStatus(e.target.value as '' | DthcStatus); setPage(1) }}>
            <option value="">Todos los estados</option>
            {STATUS_ORDER.map(s => <option key={s} value={s}>{DTHC_STATUS_LABEL[s]}</option>)}
          </select>
        </div>

        {loading ? <TableSkeleton rows={5} cols={6} /> : loadError ? null : rates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
            <EmptyState icon={<PackageCheck className="h-6 w-6" />} title="Aún no hay tarifas DTHC"
              description="Agrega la primera tarifa para que se cargue automáticamente al seleccionar una tarifa FCL." />
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
            <EmptyState title="Sin resultados" description="Ninguna tarifa coincide con los filtros."
              action={hasFilters ? { label: 'Limpiar filtros', onClick: () => { setFilterCarrier(''); setFilterContainer(''); setFilterStatus('') } } : undefined} />
          </div>
        ) : <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/70">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 bg-slate-50 text-left dark:border-slate-700 dark:bg-slate-900/60">
                <th className="px-4 py-3">Naviera</th><th className="px-4 py-3">Contenedor</th><th className="px-4 py-3">Puerto</th>
                <th className="px-4 py-3 text-right">Costo</th><th className="px-4 py-3 text-right">ISV</th>
                <th className="px-4 py-3">Vigencia</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3 text-right">Acciones</th>
              </tr></thead>
              <tbody>{filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize).map(r => {
                const status = statusById.get(r.id) || 'inactiva'
                const isEditing = mode.kind === 'edit' && mode.id === r.id
                const label = `${carrierName(r.carrier_code)} ${containerName(r.container_type_id)}`
                return <tr key={r.id} className={`border-b border-slate-100 last:border-0 dark:border-slate-800 ${isEditing ? 'bg-blue-50/60 dark:bg-blue-500/10' : ''}`}>
                  <td className="px-4 py-3"><CarrierBadge code={r.carrier_code} size="sm" showName /></td>
                  <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100">{containerName(r.container_type_id)}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{portLabel(r.port_id)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatMoney(Number(r.cost_amount), r.currency)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{Number(r.tax_rate)}%</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatDate(r.valid_from)} – {formatDate(r.valid_until)}</td>
                  <td className="px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${statusClass[status]}`}>{DTHC_STATUS_LABEL[status]}</span></td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button type="button" disabled={saving} onClick={() => edit(r)} aria-label={`Editar DTHC ${label}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-700"><Edit3 className="h-3.5 w-3.5" />Editar</button>
                      <button type="button" disabled={saving} onClick={() => renew(r)} aria-label={`Renovar DTHC ${label}`} title="Crear la siguiente vigencia con los mismos datos"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-700"><CopyPlus className="h-3.5 w-3.5" />Renovar</button>
                    </div>
                  </td>
                </tr>
              })}</tbody>
            </table>
          </div>
          <Pagination page={visiblePage} pageSize={pageSize} total={filtered.length} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>}
      </div>
    </div>
  </section>
}
