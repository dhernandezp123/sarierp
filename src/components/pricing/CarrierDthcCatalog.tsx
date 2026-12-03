'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { formatDate, formatMoney } from '@/src/lib/format'
import { cardClass, fieldClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { FormField, FormSection } from '@/src/components/ui/form-field'
import { FinanceNumberInput } from '@/src/components/ui/FinanceNumberInput'
import { Pagination } from '@/src/components/ui/Pagination'

type Named = { id: string; name: string; active: boolean | null }
type Carrier = { code: string; name: string; type: string; active: boolean }
type Rate = {
  id: string; carrier_code: string; container_type_id: string; port_id: string | null
  cost_amount: number; currency: string; tax_rate: number
  valid_from: string; valid_until: string; active: boolean
}
const emptyForm = {
  carrier_code: '', container_type_id: '', port_id: '', cost_amount: '',
  currency: 'USD', tax_rate: '0', valid_from: '', valid_until: '', active: true,
}

export function CarrierDthcCatalog({ carriers, containers, ports }: {
  carriers: Carrier[]; containers: Named[]; ports: Named[]
}) {
  const [rates, setRates] = useState<Rate[]>([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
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

  const reset = () => { setEditingId(null); setForm(emptyForm) }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const cost = Number(form.cost_amount)
    const tax = Number(form.tax_rate)
    if (!form.carrier_code || !form.container_type_id || !form.valid_from || !form.valid_until ||
      !form.cost_amount.trim() || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(tax) || tax < 0 || tax > 100 ||
      form.valid_until < form.valid_from || !/^[A-Z]{3}$/.test(form.currency.trim().toUpperCase())) {
      toast.error('Completa naviera, contenedor, costo, moneda y vigencia válidos.')
      return
    }
    setSaving(true)
    try {
      const payload = { ...form, port_id: form.port_id || null, cost_amount: cost,
        tax_rate: tax, currency: form.currency.trim().toUpperCase() }
      const result = editingId
        ? await supabase.from('carrier_dthc_rates').update(payload).eq('id', editingId).select('id').single()
        : await supabase.from('carrier_dthc_rates').insert(payload).select('id').single()
      if (result.error) { toast.error(result.error.message); return }
      toast.success('Tarifa DTHC guardada. Se aplicará al seleccionar una tarifa FCL.')
      reset()
      setPage(1)
      await load()
    } catch {
      toast.error('No se pudo guardar el DTHC. Intenta nuevamente.')
    } finally { setSaving(false) }
  }
  const edit = (rate: Rate) => {
    setEditingId(rate.id)
    setForm({ carrier_code: rate.carrier_code, container_type_id: rate.container_type_id,
      port_id: rate.port_id || '', cost_amount: String(rate.cost_amount), currency: rate.currency,
      tax_rate: String(rate.tax_rate), valid_from: rate.valid_from, valid_until: rate.valid_until, active: rate.active })
  }
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(rates.length / pageSize)))

  return <div className={cardClass} id="dthc-catalog">
    <FormSection title="DTHC por naviera" description="Costo por contenedor. Al seleccionar una tarifa FCL, la venta se carga igual al costo. Las tarifas de un puerto tienen prioridad sobre las de todos los puertos.">
      {loadError && <p role="alert" className="mb-4 text-sm text-rose-600">{loadError} <button type="button" onClick={() => void load()} className={secondaryButtonClass}>Reintentar</button></p>}
      <form onSubmit={save} className="space-y-4">
        <fieldset disabled={saving || loading || Boolean(loadError)} className="space-y-4 disabled:opacity-60">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Naviera" required><select className={fieldClass} required value={form.carrier_code} onChange={e => setForm({ ...form, carrier_code: e.target.value })}>
              <option value="">Seleccionar naviera</option>
              {carriers.filter(c => c.type === 'ocean' && (c.active || c.code === form.carrier_code)).map(c => <option key={c.code} value={c.code}>{c.name}{!c.active ? ' (inactiva)' : ''}</option>)}
            </select></FormField>
            <FormField label="Tipo de contenedor" required><select className={fieldClass} required value={form.container_type_id} onChange={e => setForm({ ...form, container_type_id: e.target.value })}>
              <option value="">Seleccionar contenedor</option>
              {containers.filter(c => c.active !== false || c.id === form.container_type_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></FormField>
            <FormField label="Puerto de destino"><select className={fieldClass} value={form.port_id} onChange={e => setForm({ ...form, port_id: e.target.value })}>
              <option value="">Todos los puertos</option>
              {ports.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></FormField>
          </div>
          <div className="finance-field-row">
            <FormField label="Costo unitario" required><FinanceNumberInput numericKind="money" type="number" min="0" step="0.01" required value={form.cost_amount} onChange={e => setForm({ ...form, cost_amount: e.target.value })} /></FormField>
            <FormField label="Moneda" financeSize="quantity"><input className={fieldClass} required maxLength={3} value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></FormField>
            <FormField label="ISV (%)" hint="Usar el tratamiento fiscal aplicable."><FinanceNumberInput numericKind="percentage" type="number" required min="0" max="100" step="0.01" value={form.tax_rate} onChange={e => setForm({ ...form, tax_rate: e.target.value })} /></FormField>
            <FormField label="Vigente desde" required><input className={fieldClass} type="date" required value={form.valid_from} onChange={e => setForm({ ...form, valid_from: e.target.value })} /></FormField>
            <FormField label="Vigente hasta" required><input className={fieldClass} type="date" required min={form.valid_from} value={form.valid_until} onChange={e => setForm({ ...form, valid_until: e.target.value })} /></FormField>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FormField label="Estado"><select className={fieldClass} value={String(form.active)} onChange={e => setForm({ ...form, active: e.target.value === 'true' })}><option value="true">Activa</option><option value="false">Inactiva</option></select></FormField>
            <button type="button" onClick={reset} className={secondaryButtonClass}>Cancelar</button>
            <button type="submit" className={primaryButtonClass}>{saving ? 'Guardando…' : editingId ? 'Actualizar DTHC' : 'Agregar DTHC'}</button>
          </div>
        </fieldset>
      </form>
      <p className="my-4 text-xs text-slate-500">Los cambios del catálogo no recalculan cotizaciones existentes. Los DTHC manuales y ajustes de Pricing se conservan.</p>
      {loading ? <p role="status">Cargando DTHC…</p> : !loadError && <>
        {rates.length === 0 ? <p className="text-sm text-slate-500">Agrega la primera tarifa DTHC para habilitar la carga automática.</p> : <div className="overflow-x-auto">
          <table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="p-2">Naviera / contenedor</th><th className="p-2">Puerto</th><th className="p-2">Costo / ISV</th><th className="p-2">Vigencia</th><th className="p-2">Estado</th><th className="p-2">Acciones</th></tr></thead>
            <tbody>{rates.slice((visiblePage - 1) * pageSize, visiblePage * pageSize).map(r => <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
              <td className="p-2">{carriers.find(c => c.code === r.carrier_code)?.name || r.carrier_code}<br />{containers.find(c => c.id === r.container_type_id)?.name || 'Contenedor no disponible'}</td>
              <td className="p-2">{r.port_id ? ports.find(p => p.id === r.port_id)?.name || 'Puerto no disponible' : 'Todos los puertos'}</td>
              <td className="p-2 whitespace-nowrap">{formatMoney(Number(r.cost_amount), r.currency)}<br />{Number(r.tax_rate)}%</td>
              <td className="p-2 whitespace-nowrap">{formatDate(r.valid_from)} – {formatDate(r.valid_until)}</td>
              <td className="p-2">{r.active ? 'Activa' : 'Inactiva'}</td>
              <td className="p-2"><button type="button" disabled={saving} onClick={() => edit(r)} className={secondaryButtonClass} aria-label={`Editar DTHC ${r.carrier_code}`}>Editar</button></td>
            </tr>)}</tbody>
          </table>
          <Pagination page={visiblePage} pageSize={pageSize} total={rates.length} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </div>}
      </>}
    </FormSection>
  </div>
}
