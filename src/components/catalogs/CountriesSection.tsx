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
import type { CatalogSectionProps, Country } from './types'

export function CountriesSection({ rows, setRows, loading, onSaved }: CatalogSectionProps<Country>) {
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const toggles = useRowToggles(onSaved)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows.filter(country => !query || country.name.toLowerCase().includes(query))
  }, [rows, search])

  const reset = () => { setEditingId(null); setName('') }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      toast.info('Nombre de país requerido')
      return
    }

    setSaving(true)
    const { error } = editingId
      ? await supabase.from('countries').update({ name: trimmed }).eq('id', editingId).select('id').single()
      : await supabase.from('countries').insert({ name: trimmed }).select('id').single()
    setSaving(false)
    if (error) {
      toast.error(catalogErrorMessage(error, { duplicate: `${trimmed} ya existe en el catálogo de países.` }))
      return
    }

    toast.success(editingId ? 'País actualizado' : 'País agregado')
    reset()
    onSaved()
  }

  const edit = (country: Country) => {
    setEditingId(country.id)
    setName(country.name)
    focusPanel(formRef)
  }

  const toggle = (country: Country) => {
    const nextActive = country.active === false
    void toggles.run(`country:${country.id}`,
      () => setRows(current => current.map(row => row.id === country.id ? { ...row, active: nextActive } : row)),
      () => supabase.from('countries').update({ active: nextActive }).eq('id', country.id).select('id').single(),
      nextActive ? `${country.name} activo` : `${country.name} inactivo`)
  }

  return (
    <section id="paises" className={`${cardClass} ${sectionClass}`}>
      <SectionHeader eyebrow="Rutas" title="Países" description="Catálogo de países usado por rutas y clientes. Un país inactivo no aparece en nuevos puertos." />
      <form ref={formRef} onSubmit={save} className={`${formPanelClass(Boolean(editingId))} mb-4`}>
        <fieldset disabled={saving} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <FormField label={editingId ? 'Editar país' : 'Nuevo país'} className="flex-1">
            <input className={fieldClass} placeholder="Ej. Honduras" value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
          <FormActions saving={saving} editing={Boolean(editingId)} onCancel={reset} label={editingId ? 'Guardar' : 'Agregar'} compact />
        </fieldset>
      </form>
      <SearchInput value={search} onChange={setSearch} placeholder="Buscar país" />
      {loading ? <TableSkeleton rows={4} cols={3} /> : (
        <div className="max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-sm">
            <thead><tr className={theadRowClass}><th className={thClass}>País</th><th className={thClass}>Estado</th><th className={`${thClass} text-right`}>Acciones</th></tr></thead>
            <tbody>
              {visible.length === 0 && <EmptyRow colSpan={3} filtered={Boolean(search)} noun="países" />}
              {visible.map((country) => (
                <tr key={country.id} className={rowClass(editingId === country.id)}>
                  <td className={`px-4 py-3 font-medium ${country.active === false ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}>{country.name}</td>
                  <td className="px-4 py-3"><RowToggle checked={country.active !== false} disabled={toggles.isBusy(`country:${country.id}`)} onToggle={() => toggle(country)} label={`${country.active !== false ? 'Desactivar' : 'Activar'} ${country.name}`} on="Activo" off="Inactivo" /></td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={() => edit(country)} className={rowActionClass} aria-label={`Editar país ${country.name}`}><Edit3 className="h-3.5 w-3.5" />Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
