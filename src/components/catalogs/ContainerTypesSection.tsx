'use client'

import { useMemo, useRef, useState } from 'react'
import { Edit3, PackagePlus } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage } from '@/src/lib/catalog-errors'
import { FormField } from '@/src/components/ui/form-field'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import {
  EmptyRow, FormActions, FormPanelHeader, RowToggle, SearchInput, SectionHeader, ToggleRow,
  focusPanel, formPanelClass, rowActionClass, rowClass, sectionClass, thClass, theadRowClass, useRowToggles,
} from './catalog-ui'
import type { CatalogSectionProps, ContainerType } from './types'

const emptyForm = { name: '', category: '', active: true }

export function ContainerTypesSection({ rows, setRows, loading, onSaved }: CatalogSectionProps<ContainerType>) {
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(true)
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(item => (showInactive || item.active !== false)
      && (!query || item.name.toLowerCase().includes(query) || item.category?.toLowerCase().includes(query)))
  }, [rows, search, showInactive])
  const categories = useMemo(() => [...new Set(rows.map(c => c.category).filter((c): c is string => Boolean(c)))].sort(), [rows])
  const activeCount = rows.filter(item => item.active !== false).length

  const reset = () => { setForm(emptyForm); setEditingId(null) }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const name = form.name.trim()
    if (!name) {
      toast.info('Nombre del tipo requerido')
      return
    }

    setSaving(true)
    const payload = { name, category: form.category.trim() || null, active: form.active }
    const { error } = editingId
      ? await supabase.from('container_types').update(payload).eq('id', editingId).select('id').single()
      : await supabase.from('container_types').insert(payload).select('id').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `Ya existe un tipo de contenedor llamado ${name}.` }))
      return
    }

    toast.success(editingId ? 'Tipo actualizado' : 'Tipo agregado')
    reset()
    onSaved()
  }

  const edit = (item: ContainerType) => {
    setEditingId(item.id)
    setForm({ name: item.name, category: item.category || '', active: item.active !== false })
    focusPanel(formRef)
  }

  const toggle = (item: ContainerType) => {
    const nextActive = item.active === false
    void toggles.run(`container:${item.id}`,
      () => setRows(current => current.map(row => row.id === item.id ? { ...row, active: nextActive } : row)),
      () => supabase.from('container_types').update({ active: nextActive }).eq('id', item.id).select('id').single(),
      nextActive ? 'Tipo visible en cotizaciones' : 'Tipo oculto de cotizaciones')
  }

  return (
    <section id="contenedores" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Cotizaciones" title="Tipos de contenedor / transporte"
        description="Los tipos activos aparecen en la sección de carga para FCL/FTL. Apaga un tipo para ocultarlo sin afectar cotizaciones anteriores."
        aside={<div className="grid grid-cols-2 gap-3 sm:w-64">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500 dark:text-slate-400">Activos</p>
            <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{loading ? '–' : activeCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500 dark:text-slate-400">Ocultos</p>
            <p className="text-2xl font-bold text-slate-700 dark:text-slate-200">{loading ? '–' : rows.length - activeCount}</p>
          </div>
        </div>} />

      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <form ref={formRef} onSubmit={save} className={formPanelClass(Boolean(editingId))}>
          <FormPanelHeader title={editingId ? 'Editar tipo' : 'Nuevo tipo'} hint="Ej. 20GP, 40HC, Reefer, Breakbulk." onReset={editingId ? reset : undefined} />
          <fieldset disabled={saving} className="space-y-3">
            <FormField label="Nombre" required>
              <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={fieldClass} placeholder="Ej. 40HC" />
            </FormField>
            <FormField label="Categoría" hint="Usa FCL para los contenedores marítimos; DTHC los toma de aquí.">
              <input value={form.category} list="container-categories" onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} className={fieldClass} placeholder="Ej. FCL, FTL, Breakbulk" />
              <datalist id="container-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
            </FormField>
            <ToggleRow title="Visible en cotizaciones" description="Si está apagado, no aparece como opción nueva." checked={form.active} onToggle={() => setForm((current) => ({ ...current, active: !current.active }))} />
            <FormActions saving={saving} editing={Boolean(editingId)} onCancel={reset} label={editingId ? 'Guardar cambios' : 'Agregar tipo'} icon={editingId ? undefined : <PackagePlus className="h-4 w-4" />} />
          </fieldset>
        </form>

        <div className="min-w-0">
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1"><SearchInput value={search} onChange={setSearch} placeholder="Buscar tipo o categoría" bare /></div>
            <label className="flex h-12 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} className="rounded" />
              Ver ocultos
            </label>
          </div>
          {loading ? <TableSkeleton rows={5} cols={4} /> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/70">
              <table className="w-full text-sm">
                <thead><tr className={theadRowClass}><th className={thClass}>Tipo</th><th className={thClass}>Categoría</th><th className={thClass}>Visibilidad</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
                <tbody>
                  {visible.length === 0 && <EmptyRow colSpan={4} filtered={Boolean(search) || !showInactive} noun="tipos" />}
                  {visible.map((item) => (
                    <tr key={item.id} className={rowClass(editingId === item.id)}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{item.name}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{item.category || 'Sin categoría'}</td>
                      <td className="px-4 py-3"><RowToggle checked={item.active !== false} disabled={toggles.isBusy(`container:${item.id}`)} onToggle={() => toggle(item)} label={`${item.active !== false ? 'Ocultar' : 'Mostrar'} tipo ${item.name}`} on="Visible" off="Oculto" /></td>
                      <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(item)} className={rowActionClass} aria-label={`Editar tipo ${item.name}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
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
