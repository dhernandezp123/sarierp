'use client'

import { useMemo, useRef, useState } from 'react'
import { Edit3 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { cardClass, fieldClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage } from '@/src/lib/catalog-errors'
import { FormField } from '@/src/components/ui/form-field'
import { TableSkeleton } from '@/src/components/ui/TableSkeleton'
import {
  EmptyRow, FormActions, RowToggle, SearchInput, SectionHeader,
  focusPanel, formPanelClass, rowActionClass, rowClass, sectionClass, thClass, theadRowClass, useRowToggles,
} from './catalog-ui'
import type { CatalogSectionProps, Country, Port } from './types'

const portTypes = ['Puerto', 'Ciudad', 'Aeropuerto', 'Frontera']
const emptyForm = { name: '', country_id: '', type: 'Puerto' }

export function PortsSection({ rows, setRows, loading, onSaved, countries }: CatalogSectionProps<Port> & { countries: Country[] }) {
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(port => (!typeFilter || port.type === typeFilter)
      && (!query || port.name.toLowerCase().includes(query) || port.countries?.name.toLowerCase().includes(query)))
  }, [rows, search, typeFilter])
  const selectableCountries = countries.filter(country => country.active !== false || country.id === form.country_id)

  const reset = () => { setEditingId(null); setForm(emptyForm) }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const name = form.name.trim()
    if (!name) {
      toast.info('Nombre de puerto requerido')
      return
    }
    if (!form.country_id) {
      toast.info('Selecciona un país')
      return
    }

    setSaving(true)
    const payload = { name, country_id: form.country_id, type: form.type }
    const { error } = editingId
      ? await supabase.from('ports').update(payload).eq('id', editingId).select('id').single()
      : await supabase.from('ports').insert(payload).select('id').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `${name} ya existe para ese país.` }))
      return
    }

    toast.success(editingId ? 'Puerto / ciudad actualizado' : 'Puerto / ciudad agregado')
    reset()
    onSaved()
  }

  const edit = (port: Port) => {
    setEditingId(port.id)
    setForm({ name: port.name, country_id: port.country_id || '', type: port.type || 'Puerto' })
    focusPanel(formRef)
  }

  const toggle = (port: Port) => {
    const nextActive = port.active === false
    void toggles.run(`port:${port.id}`,
      () => setRows(current => current.map(row => row.id === port.id ? { ...row, active: nextActive } : row)),
      () => supabase.from('ports').update({ active: nextActive }).eq('id', port.id).select('id').single(),
      nextActive ? `${port.name} disponible en cotizaciones` : `${port.name} oculto de cotizaciones`)
  }

  return (
    <section id="puertos" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Rutas" title="Puertos / Ciudades" description="Orígenes y destinos disponibles para las cotizaciones. Uno inactivo deja de ofrecerse sin afectar cotizaciones anteriores." />
      <form ref={formRef} onSubmit={save} className={`${formPanelClass(Boolean(editingId))} mb-4`}>
        <fieldset disabled={saving} className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <FormField label={editingId ? 'Editar nombre' : 'Puerto o ciudad'} required>
              <input className={fieldClass} placeholder="Ej. Puerto Cortés" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
            </FormField>
            <FormField label="País" required>
              <select className={fieldClass} value={form.country_id} onChange={(event) => setForm((current) => ({ ...current, country_id: event.target.value }))}>
                <option value="">Seleccionar país</option>
                {selectableCountries.map((country) => <option key={country.id} value={country.id}>{country.name}{country.active === false ? ' (inactivo)' : ''}</option>)}
              </select>
            </FormField>
            <FormField label="Tipo">
              <select className={fieldClass} value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}>
                {portTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </FormField>
          </div>
          <FormActions saving={saving} editing={Boolean(editingId)} onCancel={reset} label={editingId ? 'Guardar cambios' : 'Agregar puerto / ciudad'} compact />
        </fieldset>
      </form>
      <div className="mb-3 grid gap-3 sm:grid-cols-[1fr_180px]">
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar nombre o país" bare />
        <select aria-label="Filtrar por tipo" className={fieldClass} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
          <option value="">Todos los tipos</option>
          {portTypes.map((type) => <option key={type}>{type}</option>)}
        </select>
      </div>
      {loading ? <TableSkeleton rows={5} cols={5} /> : (
        <div className="max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-sm">
            <thead><tr className={theadRowClass}><th className={thClass}>Nombre</th><th className={thClass}>País</th><th className={thClass}>Tipo</th><th className={thClass}>Estado</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
            <tbody>
              {visible.length === 0 && <EmptyRow colSpan={5} filtered={Boolean(search || typeFilter)} noun="puertos" />}
              {visible.map((port) => (
                <tr key={port.id} className={rowClass(editingId === port.id)}>
                  <td className={`px-4 py-3 font-semibold ${port.active === false ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}>{port.name}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{port.countries?.name || 'Sin país'}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{port.type || '-'}</td>
                  <td className="px-4 py-3"><RowToggle checked={port.active !== false} disabled={toggles.isBusy(`port:${port.id}`)} onToggle={() => toggle(port)} label={`${port.active !== false ? 'Desactivar' : 'Activar'} ${port.name}`} on="Activo" off="Inactivo" /></td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(port)} className={rowActionClass} aria-label={`Editar ${port.name}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
