'use client'

import { useRef, useState } from 'react'
import { Edit3 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage, parseSortOrder } from '@/src/lib/catalog-errors'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import {
  EmptyRow, FormActions, FormPanelHeader, RowToggle, SectionHeader, ToggleRow,
  focusPanel, formPanelClass, rowActionClass, rowClass, sectionClass, thClass, theadRowClass, useRowToggles,
} from './catalog-ui'
import type { CatalogSectionProps, ServiceProductRow } from './types'

const emptyForm = { value: '', label: '', applies_client_rates: false, active: true, sort_order: '100' }

export function ServiceProductsSection({ rows, setRows, loading, onSaved }: CatalogSectionProps<ServiceProductRow>) {
  const [form, setForm] = useState(emptyForm)
  const [editingValue, setEditingValue] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const reset = () => { setEditingValue(null); setForm(emptyForm) }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const value = (editingValue ?? form.value).trim()
    const label = form.label.trim()
    if (!value || !label) {
      toast.info('Código y nombre del producto son requeridos')
      return
    }

    setSaving(true)
    const payload = {
      label,
      applies_client_rates: form.applies_client_rates,
      active: form.active,
      sort_order: parseSortOrder(form.sort_order),
    }
    const { error } = editingValue
      ? await supabase.from('service_products').update(payload).eq('value', editingValue).select('value').single()
      : await supabase.from('service_products').insert({ ...payload, value }).select('value').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `Ya existe un producto con código ${value}. Búscalo en la lista y edítalo.` }))
      return
    }

    toast.success(editingValue ? 'Producto actualizado' : 'Producto agregado')
    reset()
    onSaved()
  }

  const edit = (item: ServiceProductRow) => {
    setEditingValue(item.value)
    setForm({
      value: item.value,
      label: item.label,
      applies_client_rates: item.applies_client_rates,
      active: item.active !== false,
      sort_order: String(item.sort_order ?? 100),
    })
    focusPanel(formRef)
  }

  const toggle = (item: ServiceProductRow) => {
    const nextActive = item.active === false
    void toggles.run(`product:${item.value}`,
      () => setRows(current => current.map(row => row.value === item.value ? { ...row, active: nextActive } : row)),
      () => supabase.from('service_products').update({ active: nextActive }).eq('value', item.value).select('value').single(),
      nextActive ? 'Producto visible' : 'Producto oculto')
  }

  return (
    <section id="productos" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Cotizaciones" title="Productos / servicios" description="Estos productos aparecen en nuevas cotizaciones. El código no se puede cambiar porque lo usan cotizaciones históricas." />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <form ref={formRef} onSubmit={save} className={formPanelClass(Boolean(editingValue))}>
          <FormPanelHeader title={editingValue ? 'Editar producto' : 'Nuevo producto'} hint={<>Usa códigos estables como <code>other_origin_fcl</code>.</>} onReset={editingValue ? reset : undefined} />
          <fieldset disabled={saving} className="space-y-3">
            <FormField label="Código" required>
              <input value={form.value} onChange={(event) => setForm((current) => ({ ...current, value: event.target.value }))} className={fieldClass} placeholder="other_origin_fcl" disabled={Boolean(editingValue)} />
            </FormField>
            <div className="grid grid-cols-[1fr_96px] gap-3">
              <FormField label="Nombre visible" required>
                <input value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} className={fieldClass} placeholder="Otros cargos en origen" />
              </FormField>
              <FormField label="Orden">
                <NumberInput min={0} step={1} value={form.sort_order} onChange={(event) => setForm((current) => ({ ...current, sort_order: event.target.value }))} className={fieldClass} />
              </FormField>
            </div>
            <ToggleRow title="Usa tarifas Miami del cliente" checked={form.applies_client_rates} onToggle={() => setForm((current) => ({ ...current, applies_client_rates: !current.applies_client_rates }))} />
            <ToggleRow title="Visible" checked={form.active} onToggle={() => setForm((current) => ({ ...current, active: !current.active }))} />
            <FormActions saving={saving} editing={Boolean(editingValue)} onCancel={reset} label={editingValue ? 'Guardar cambios' : 'Agregar producto'} />
          </fieldset>
        </form>

        {loading ? <TableSkeleton rows={5} cols={4} /> : (
          <div className="min-w-0 self-start overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/70">
            <table className="w-full text-sm">
              <thead><tr className={theadRowClass}><th className={thClass}>Producto</th><th className={thClass}>Miami</th><th className={thClass}>Visible</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
              <tbody>
                {rows.length === 0 && <EmptyRow colSpan={4} filtered={false} noun="productos" />}
                {rows.map((item) => (
                  <tr key={item.value} className={rowClass(editingValue === item.value)}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{item.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{item.value}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{item.applies_client_rates ? 'Sí' : 'No'}</td>
                    <td className="px-4 py-3"><RowToggle checked={item.active !== false} disabled={toggles.isBusy(`product:${item.value}`)} onToggle={() => toggle(item)} label={`${item.active !== false ? 'Ocultar' : 'Mostrar'} producto ${item.label}`} on="Visible" off="Oculto" /></td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(item)} className={rowActionClass} aria-label={`Editar producto ${item.label}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
