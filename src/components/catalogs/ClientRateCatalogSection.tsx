'use client'

import { useMemo, useRef, useState } from 'react'
import { Edit3 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage, parseSortOrder } from '@/src/lib/catalog-errors'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import {
  EmptyRow, FormActions, FormPanelHeader, RowToggle, SearchInput, SectionHeader, ToggleRow,
  focusPanel, formPanelClass, rowActionClass, rowClass, sectionClass, thClass, theadRowClass, useRowToggles,
} from './catalog-ui'
import type { CatalogSectionProps, ClientRateCatalogRow } from './types'

const emptyForm = {
  code: '',
  label: '',
  category: 'Otros Cargos',
  unit: 'flat',
  is_destination_rate: false,
  is_optional_charge: false,
  optional_item_type: 'origin_charge',
  taxable: false,
  active: true,
  sort_order: '100',
}

const optionalItemTypes = [
  { value: 'origin_charge', label: 'Origen' },
  { value: 'destination_charge', label: 'Destino' },
  { value: 'documentation', label: 'Documentación' },
  { value: 'other', label: 'Otro' },
]

export function ClientRateCatalogSection({ rows, setRows, loading, onSaved }: CatalogSectionProps<ClientRateCatalogRow>) {
  const [form, setForm] = useState(emptyForm)
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(item => !query || item.code.toLowerCase().includes(query)
      || item.label.toLowerCase().includes(query) || item.category.toLowerCase().includes(query))
  }, [rows, search])
  const categories = useMemo(() => [...new Set(rows.map(item => item.category).filter(Boolean))].sort(), [rows])
  const units = useMemo(() => [...new Set(rows.map(item => item.unit).filter((unit): unit is string => Boolean(unit)))].sort(), [rows])

  const reset = () => { setEditingCode(null); setForm(emptyForm) }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const code = (editingCode ?? form.code).trim()
    const label = form.label.trim()
    const category = form.category.trim()
    if (!code || !label || !category) {
      toast.info('Código, nombre y categoría son requeridos')
      return
    }

    setSaving(true)
    const payload = {
      label,
      category,
      unit: form.unit.trim() || null,
      is_destination_rate: form.is_destination_rate,
      is_optional_charge: form.is_optional_charge,
      optional_item_type: form.is_optional_charge ? form.optional_item_type || 'origin_charge' : null,
      taxable: form.taxable,
      active: form.active,
      sort_order: parseSortOrder(form.sort_order),
    }
    const { error } = editingCode
      ? await supabase.from('client_rate_catalog').update(payload).eq('code', editingCode).select('code').single()
      : await supabase.from('client_rate_catalog').insert({ ...payload, code }).select('code').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `Ya existe un cargo con código ${code}. Búscalo en la lista y edítalo.` }))
      return
    }

    toast.success(editingCode ? 'Cargo actualizado' : 'Cargo agregado')
    reset()
    onSaved()
  }

  const edit = (item: ClientRateCatalogRow) => {
    setEditingCode(item.code)
    setForm({
      code: item.code,
      label: item.label,
      category: item.category,
      unit: item.unit || '',
      is_destination_rate: item.is_destination_rate,
      is_optional_charge: item.is_optional_charge,
      optional_item_type: item.optional_item_type || 'origin_charge',
      taxable: item.taxable,
      active: item.active !== false,
      sort_order: String(item.sort_order ?? 100),
    })
    focusPanel(formRef)
  }

  const toggle = (item: ClientRateCatalogRow) => {
    const nextActive = item.active === false
    void toggles.run(`rate:${item.code}`,
      () => setRows(current => current.map(row => row.code === item.code ? { ...row, active: nextActive } : row)),
      () => supabase.from('client_rate_catalog').update({ active: nextActive }).eq('code', item.code).select('code').single(),
      nextActive ? 'Cargo visible' : 'Cargo oculto')
  }

  return (
    <section id="cargos-cliente" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Pricing Miami" title="Tarifas y cargos por cliente" description="Define qué cargos aparecen en el perfil del cliente y cuáles pueden agregarse como cargos opcionales en Pricing." />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <form ref={formRef} onSubmit={save} className={formPanelClass(Boolean(editingCode))}>
          <FormPanelHeader title={editingCode ? 'Editar cargo' : 'Nuevo cargo'} hint={<>El código se guarda en <code>client_rates.rate_code</code>.</>} onReset={editingCode ? reset : undefined} />
          <fieldset disabled={saving} className="space-y-3">
            <FormField label="Código" required>
              <input value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} className={fieldClass} placeholder="handling_fee" disabled={Boolean(editingCode)} />
            </FormField>
            <FormField label="Nombre visible" required>
              <input value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} className={fieldClass} placeholder="Handling" />
            </FormField>
            <div className="grid grid-cols-[1fr_1fr_80px] gap-3">
              <FormField label="Categoría" required>
                <input value={form.category} list="client-rate-categories" onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} className={fieldClass} />
                <datalist id="client-rate-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
              </FormField>
              <FormField label="Unidad">
                <input value={form.unit} list="client-rate-units" onChange={(event) => setForm((current) => ({ ...current, unit: event.target.value }))} className={fieldClass} />
                <datalist id="client-rate-units">{units.map(u => <option key={u} value={u} />)}</datalist>
              </FormField>
              <FormField label="Orden">
                <NumberInput min={0} step={1} value={form.sort_order} onChange={(event) => setForm((current) => ({ ...current, sort_order: event.target.value }))} className={fieldClass} />
              </FormField>
            </div>
            <ToggleRow title="Tarifa por destino SPS/TGU" checked={form.is_destination_rate} onToggle={() => setForm((current) => ({ ...current, is_destination_rate: !current.is_destination_rate }))} />
            <ToggleRow title="Cargo opcional en Pricing" checked={form.is_optional_charge} onToggle={() => setForm((current) => ({ ...current, is_optional_charge: !current.is_optional_charge }))} />
            {form.is_optional_charge && (
              <FormField label="Tipo de cargo opcional">
                <select value={form.optional_item_type} onChange={(event) => setForm((current) => ({ ...current, optional_item_type: event.target.value }))} className={fieldClass}>
                  {optionalItemTypes.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </FormField>
            )}
            <div className="rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
              <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-800 dark:text-slate-100">
                <input type="checkbox" checked={!form.taxable}
                  onChange={event => setForm(current => ({ ...current, taxable: !event.target.checked }))}
                  className="h-4 w-4 shrink-0 accent-[#B3282D]" />
                <span className="font-semibold">Exento de ISV</span>
              </label>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Marcado: sin ISV. Desmarcado: servicio gravable. No crees otro servicio para cambiar su condición fiscal.</p>
            </div>
            <ToggleRow title="Visible" checked={form.active} onToggle={() => setForm((current) => ({ ...current, active: !current.active }))} />
            <FormActions saving={saving} editing={Boolean(editingCode)} onCancel={reset} label={editingCode ? 'Guardar cambios' : 'Agregar cargo'} />
          </fieldset>
        </form>

        <div className="min-w-0">
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar cargo, código o categoría" />
          {loading ? <TableSkeleton rows={6} cols={4} /> : (
            <div className="max-h-[560px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700/70">
              <table className="w-full text-sm">
                <thead><tr className={theadRowClass}><th className={thClass}>Cargo</th><th className={thClass}>Reglas</th><th className={thClass}>Visible</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
                <tbody>
                  {visible.length === 0 && <EmptyRow colSpan={4} filtered={Boolean(search)} noun="cargos" />}
                  {visible.map((item) => (
                    <tr key={item.code} className={rowClass(editingCode === item.code)}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{item.label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{item.code} · {item.category} · {item.unit || '-'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {item.is_destination_rate ? 'Destino SPS/TGU' : 'Global'}
                        {item.is_optional_charge ? ' · Opcional' : ''}
                        {item.taxable ? ' · Gravado con ISV' : ' · Exento de ISV'}
                      </td>
                      <td className="px-4 py-3"><RowToggle checked={item.active !== false} disabled={toggles.isBusy(`rate:${item.code}`)} onToggle={() => toggle(item)} label={`${item.active !== false ? 'Ocultar' : 'Mostrar'} cargo ${item.label}`} on="Visible" off="Oculto" /></td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(item)} className={rowActionClass} aria-label={`Editar cargo ${item.label}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
