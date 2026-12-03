'use client'

import { useCallback, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check, Plus, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { fieldClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { catalogErrorMessage, type DbError } from '@/src/lib/catalog-errors'
import { ToggleSwitch } from '@/src/components/ui/toggle-switch'

// Piezas compartidas por las secciones de /catalogs. Mantienen el mismo patrón:
// formulario de 360 px a la izquierda, tabla a la derecha, fila en edición resaltada.

export const thClass = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400'
export const theadRowClass = 'border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60'
export const rowActionClass = 'inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
export const sectionClass = 'scroll-mt-32'

export const rowClass = (editing: boolean) =>
  `border-b border-slate-100 last:border-0 dark:border-slate-800 ${editing ? 'bg-blue-50/60 dark:bg-blue-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`

export const formPanelClass = (editing: boolean) =>
  `scroll-mt-32 self-start rounded-xl border p-4 transition-colors ${editing ? 'border-blue-300 bg-blue-50/40 dark:border-blue-500/40 dark:bg-blue-500/5' : 'border-slate-200 dark:border-slate-700/70'}`

export const focusPanel = (ref: RefObject<HTMLElement | null>) => window.requestAnimationFrame(() =>
  ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))

/** Cambio de visibilidad optimista con bloqueo por fila; si falla, recarga el catálogo. */
export function useRowToggles(reload: () => void) {
  // La ref decide de forma síncrona (evita doble clic); el estado solo pinta el botón deshabilitado.
  const pending = useRef<Set<string>>(new Set())
  const [busy, setBusy] = useState<Set<string>>(() => new Set())
  const run = useCallback(async (
    key: string,
    apply: () => void,
    request: () => PromiseLike<{ error: DbError }>,
    success: string,
    after?: () => void,
  ) => {
    if (pending.current.has(key)) return
    pending.current.add(key)
    setBusy(new Set(pending.current))
    apply()
    const { error } = await request()
    pending.current.delete(key)
    setBusy(new Set(pending.current))
    if (error) {
      toast.error(catalogErrorMessage(error, { fallback: 'No se pudo cambiar la visibilidad.' }))
      reload()
      return
    }
    after?.()
    toast.success(success)
  }, [reload])
  return { isBusy: (key: string) => busy.has(key), run }
}

export function SectionHeader({ eyebrow, title, description, aside }: { eyebrow: string; title: string; description: string; aside?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-4 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-start lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-300">{eyebrow}</p>
        <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {aside}
    </div>
  )
}

export function FormPanelHeader({ title, hint, onReset }: { title: string; hint: ReactNode; onReset?: () => void }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h3 className="font-semibold text-slate-900 dark:text-white">{title}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      </div>
      {onReset && <button type="button" onClick={onReset} aria-label="Cancelar edición"
        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
        <RotateCcw className="h-4 w-4" />
      </button>}
    </div>
  )
}

export function FormActions({ saving, editing, onCancel, label, icon, compact = false }: {
  saving: boolean; editing: boolean; onCancel: () => void; label: string; icon?: ReactNode; compact?: boolean
}) {
  return (
    <div className={`flex gap-2 ${compact ? 'justify-end' : ''}`}>
      {editing && <button type="button" onClick={onCancel} className={secondaryButtonClass}>Cancelar</button>}
      <button type="submit" className={`${primaryButtonClass} flex items-center justify-center gap-2 ${compact ? '' : 'flex-1'}`}>
        {icon ?? (editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />)}
        {saving ? 'Guardando…' : label}
      </button>
    </div>
  )
}

export function ToggleRow({ title, description, checked, onToggle }: { title: string; description?: string; checked: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
      <span>
        <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</span>
        {description && <span className="text-xs text-slate-500 dark:text-slate-400">{description}</span>}
      </span>
      <ToggleSwitch checked={checked} onChange={onToggle} label={title} />
    </div>
  )
}

export function RowToggle({ checked, disabled, onToggle, label, on, off }: { checked: boolean; disabled: boolean; onToggle: () => void; label: string; on: string; off: string }) {
  return (
    <span className="flex items-center gap-2">
      <ToggleSwitch checked={checked} onChange={onToggle} disabled={disabled} label={label} />
      <span className={`text-sm font-medium ${checked ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>{checked ? on : off}</span>
    </span>
  )
}

export function SearchInput({ value, onChange, placeholder, bare = false }: { value: string; onChange: (value: string) => void; placeholder: string; bare?: boolean }) {
  return (
    <div className={`relative ${bare ? '' : 'mb-3'}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input type="search" aria-label={placeholder} value={value} onChange={(event) => onChange(event.target.value)} className={`${fieldClass} pl-9`} placeholder={placeholder} />
    </div>
  )
}

export function EmptyRow({ colSpan, filtered, noun }: { colSpan: number; filtered: boolean; noun: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center">
        <p className="font-semibold text-slate-700 dark:text-slate-200">{filtered ? 'Sin resultados' : `Aún no hay ${noun}`}</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{filtered ? 'Ajusta la búsqueda o los filtros.' : 'Usa el formulario para agregar el primero.'}</p>
      </td>
    </tr>
  )
}
