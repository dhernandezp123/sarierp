'use client'

import { useMemo, useRef, useState } from 'react'
import { Edit3 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage, parseSortOrder } from '@/src/lib/catalog-errors'
import type { CarrierType } from '@/src/lib/constants/carriers'
import { notifyCarrierCatalogUpdated } from '@/src/hooks/useCarrierCatalog'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import {
  EmptyRow, FormActions, FormPanelHeader, RowToggle, SearchInput, SectionHeader, ToggleRow,
  focusPanel, formPanelClass, rowActionClass, rowClass, sectionClass, thClass, theadRowClass, useRowToggles,
} from './catalog-ui'
import type { CarrierCatalogRow, CatalogSectionProps } from './types'

type CarrierForm = Omit<CarrierCatalogRow, 'sort_order'> & { sort_order: string }

const emptyForm: CarrierForm = {
  code: '', name: '', type: 'ocean', bg_color: '#1E3A5F', text_color: '#FFFFFF', active: true, sort_order: '100',
}
const typeLabel: Record<CarrierType, string> = { ocean: 'Marítimo', air: 'Aéreo', ground: 'Terrestre' }

export function CarrierCatalogSection({ rows, setRows, loading, onSaved }: CatalogSectionProps<CarrierCatalogRow>) {
  const [form, setForm] = useState<CarrierForm>(emptyForm)
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(item => !query || item.code.toLowerCase().includes(query) || item.name.toLowerCase().includes(query))
  }, [rows, search])

  const reset = () => { setEditingCode(null); setForm(emptyForm) }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const code = (editingCode ?? form.code).trim().toUpperCase()
    const payload = {
      name: form.name.trim(),
      type: form.type,
      bg_color: form.bg_color,
      text_color: form.text_color,
      active: form.active,
      sort_order: parseSortOrder(form.sort_order),
    }
    if (!code || !payload.name) {
      toast.info('Código y nombre de la naviera son requeridos')
      return
    }

    setSaving(true)
    // Alta y edición separadas: un upsert reemplazaba en silencio una naviera existente con el mismo código.
    const { error } = editingCode
      ? await supabase.from('carrier_catalog').update(payload).eq('code', editingCode).select('code').single()
      : await supabase.from('carrier_catalog').insert({ ...payload, code }).select('code').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `Ya existe una naviera con código ${code}. Búscala en la lista y edítala.` }))
      return
    }

    toast.success(editingCode ? 'Naviera actualizada' : 'Naviera agregada')
    reset()
    notifyCarrierCatalogUpdated()
    onSaved()
  }

  const edit = (item: CarrierCatalogRow) => {
    setEditingCode(item.code)
    setForm({ ...item, sort_order: String(item.sort_order ?? 100) })
    focusPanel(formRef)
  }

  const toggle = (item: CarrierCatalogRow) => {
    const nextActive = !item.active
    void toggles.run(`carrier:${item.code}`,
      () => setRows(current => current.map(row => row.code === item.code ? { ...row, active: nextActive } : row)),
      () => supabase.from('carrier_catalog').update({ active: nextActive }).eq('code', item.code).select('code').single(),
      nextActive ? `${item.name} visible en cotizaciones` : `${item.name} oculta de cotizaciones`,
      notifyCarrierCatalogUpdated)
  }

  return (
    <section id="navieras" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Cotizaciones" title="Navieras y carriers" description="Administra las opciones del selector y los colores de sus badges." />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <form ref={formRef} onSubmit={save} className={formPanelClass(Boolean(editingCode))}>
          <FormPanelHeader title={editingCode ? 'Editar naviera' : 'Nueva naviera'}
            hint={editingCode ? `Código ${editingCode} (no editable)` : 'Usa el código corto del carrier, ej. MSC.'}
            onReset={editingCode ? reset : undefined} />
          <fieldset disabled={saving} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Código" required>
                <input className={fieldClass} placeholder="MSC" value={form.code} disabled={Boolean(editingCode)} onChange={(e) => setForm((v) => ({ ...v, code: e.target.value.toUpperCase() }))} />
              </FormField>
              <FormField label="Tipo">
                <select className={fieldClass} value={form.type} onChange={(e) => setForm((v) => ({ ...v, type: e.target.value as CarrierType }))}>
                  <option value="ocean">Marítimo</option><option value="air">Aéreo</option><option value="ground">Terrestre</option>
                </select>
              </FormField>
            </div>
            <FormField label="Nombre completo" required>
              <input className={fieldClass} placeholder="Mediterranean Shipping Company" value={form.name} onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))} />
            </FormField>
            <div className="grid grid-cols-3 gap-3">
              <FormField label="Fondo">
                <input type="color" className="h-11 w-full rounded-lg border border-slate-200 p-1 dark:border-slate-700" value={form.bg_color} onChange={(e) => setForm((v) => ({ ...v, bg_color: e.target.value }))} />
              </FormField>
              <FormField label="Texto">
                <input type="color" className="h-11 w-full rounded-lg border border-slate-200 p-1 dark:border-slate-700" value={form.text_color} onChange={(e) => setForm((v) => ({ ...v, text_color: e.target.value }))} />
              </FormField>
              <FormField label="Orden" hint="Menor primero">
                <NumberInput min={0} step={1} className={fieldClass} value={form.sort_order} onChange={(e) => setForm((v) => ({ ...v, sort_order: e.target.value }))} />
              </FormField>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Vista previa
              <span style={{ backgroundColor: form.bg_color, color: form.text_color }} className="rounded-md px-2 py-1 text-xs font-bold">{form.code || 'COD'}</span>
              <span className="truncate text-sm text-slate-700 dark:text-slate-200">{form.name || 'Nombre'}</span>
            </div>
            <ToggleRow title="Visible" description="Disponible en el selector de cotizaciones." checked={form.active} onToggle={() => setForm((v) => ({ ...v, active: !v.active }))} />
            <FormActions saving={saving} editing={Boolean(editingCode)} onCancel={reset} label={editingCode ? 'Guardar cambios' : 'Agregar naviera'} />
          </fieldset>
        </form>
        <div className="min-w-0">
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar código o nombre" />
          {loading ? <TableSkeleton rows={5} cols={4} /> : (
            <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700/70">
              <table className="w-full text-sm">
                <thead><tr className={theadRowClass}><th className={thClass}>Naviera</th><th className={thClass}>Tipo</th><th className={thClass}>Visible</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
                <tbody>
                  {visible.length === 0 && <EmptyRow colSpan={4} filtered={Boolean(search)} noun="navieras" />}
                  {visible.map((item) => (
                    <tr key={item.code} className={rowClass(editingCode === item.code)}>
                      <td className="px-4 py-3"><span className="inline-flex items-center gap-2"><span style={{ backgroundColor: item.bg_color, color: item.text_color }} className="rounded-md px-2 py-1 text-xs font-bold">{item.code}</span><span>{item.name}</span></span></td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{typeLabel[item.type] ?? item.type}</td>
                      <td className="px-4 py-3"><RowToggle checked={item.active} disabled={toggles.isBusy(`carrier:${item.code}`)} onToggle={() => toggle(item)} label={`${item.active ? 'Ocultar' : 'Mostrar'} naviera ${item.name}`} on="Visible" off="Oculta" /></td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(item)} className={rowActionClass} aria-label={`Editar naviera ${item.name}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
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
