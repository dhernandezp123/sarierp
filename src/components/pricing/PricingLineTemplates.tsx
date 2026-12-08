'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, ListPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { fieldClassSm, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { formatMoney } from '@/src/lib/format'
import { cn } from '@/src/lib/utils'
import { supabase } from '@/src/lib/supabase/client'
import { calculateTaxAmount } from '@/src/lib/tax'
import {
  MAX_TEMPLATE_LINES,
  PRICING_ITEM_TYPES,
  buildPricingItemRows,
  buildTemplatePreview,
  draftsFromPricingItems,
  emptyLineDraft,
  lineToDraft,
  templateLinesFromDrafts,
  templatesForQuotation,
  validatePreview,
  validateTemplateDraft,
  type LineDraft,
  type PreviewLine,
  type PricingLineTemplate,
  type TemplateDraft,
} from '@/src/lib/pricing-line-templates'

export type PricingItemInsert = ReturnType<typeof buildPricingItemRows>[number]

type SourceItem = Parameters<typeof draftsFromPricingItems>[0][number]

type View =
  | { kind: 'list' }
  | { kind: 'apply'; template: PricingLineTemplate; lines: PreviewLine[]; missingContainers: boolean }
  | { kind: 'edit'; id: string | null; draft: TemplateDraft; omitted: LineDraft[] }

const smallButton = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50'
const currencies = ['USD', 'HNL']

export function PricingLineTemplates({
  quotation, clientName, containers, pricingItems, taxRate, canManage, canApply, createdBy, onApply,
}: {
  quotation: { id: string; cliente_id?: string | null; quote_type?: string | null }
  clientName?: string | null
  containers: Array<{ quantity?: number | string | null }>
  pricingItems: SourceItem[]
  taxRate: number
  canManage: boolean
  canApply: boolean
  createdBy?: string | null
  /** Inserta las filas; devuelve false si no se aplicaron (error o motivo cancelado). */
  onApply: (rows: PricingItemInsert[], template: PricingLineTemplate) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [templates, setTemplates] = useState<PricingLineTemplate[]>([])
  const [view, setView] = useState<View>({ kind: 'list' })
  const [confirmingDeactivate, setConfirmingDeactivate] = useState<string | null>(null)
  const quoteType = quotation.quote_type?.trim() || null
  const clientLabel = clientName?.trim() || 'este cliente'

  const load = async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('pricing_line_templates')
      .select('id, cliente_id, name, quote_type, currency, lines, is_active, updated_at')
      .eq('is_active', true)
    setLoading(false)
    if (error) {
      toast.error('No se pudieron cargar las plantillas.', { description: error.message })
      return
    }
    setTemplates(templatesForQuotation((data || []) as PricingLineTemplate[], quotation))
  }

  const openDialog = () => {
    setView({ kind: 'list' })
    setConfirmingDeactivate(null)
    setOpen(true)
    void load()
  }

  const startApply = (template: PricingLineTemplate) => {
    const preview = buildTemplatePreview(template, { containers, existingItems: pricingItems })
    setView({ kind: 'apply', template, lines: preview.lines, missingContainers: preview.missingContainers })
  }

  const startEdit = (template: PricingLineTemplate | null, fromQuotation = false) => {
    if (template) {
      setView({ kind: 'edit', id: template.id, omitted: [], draft: {
        name: template.name, forClient: Boolean(template.cliente_id), quoteType: template.quote_type,
        currency: template.currency, lines: template.lines.map(lineToDraft),
      } })
      return
    }
    const source = fromQuotation ? draftsFromPricingItems(pricingItems) : []
    const currency = (pricingItems[0]?.currency || 'USD').trim().toUpperCase() || 'USD'
    setView({ kind: 'edit', id: null, omitted: source.filter(line => !line.selected), draft: {
      name: '', forClient: Boolean(quotation.cliente_id), quoteType, currency,
      lines: fromQuotation ? source.filter(line => line.selected) : [emptyLineDraft()],
    } })
  }

  const apply = async () => {
    if (view.kind !== 'apply' || saving) return
    const issue = validatePreview(view.lines, { currency: view.template.currency, existingItems: pricingItems })
    if (issue) {
      toast.error(issue)
      return
    }
    const rows = buildPricingItemRows(view.lines, {
      quotationId: quotation.id, currency: view.template.currency, taxRate, createdBy,
    })
    setSaving(true)
    // El motivo de cambio usa su propio modal: este se cierra y se reabre si no se aplicó.
    setOpen(false)
    try {
      const applied = await onApply(rows, view.template)
      if (!applied) setOpen(true)
      else setView({ kind: 'list' })
    } finally {
      setSaving(false)
    }
  }

  const save = async () => {
    if (view.kind !== 'edit' || saving) return
    const issue = validateTemplateDraft(view.draft)
    if (issue) {
      toast.error(issue)
      return
    }
    if (view.draft.forClient && !quotation.cliente_id) {
      toast.error('La cotización no tiene cliente: guarda la plantilla como general.')
      return
    }
    const payload = {
      name: view.draft.name.trim(),
      cliente_id: view.draft.forClient ? quotation.cliente_id : null,
      quote_type: view.draft.quoteType,
      currency: view.draft.currency,
      lines: templateLinesFromDrafts(view.draft.lines),
    }
    setSaving(true)
    const { error } = view.id
      ? await supabase.from('pricing_line_templates').update(payload).eq('id', view.id)
      : await supabase.from('pricing_line_templates').insert(payload)
    setSaving(false)
    if (error) {
      toast.error(error.code === '23505'
        ? 'Ya existe una plantilla activa con ese nombre para el mismo alcance.'
        : 'No se pudo guardar la plantilla.', { description: error.code === '23505' ? undefined : error.message })
      return
    }
    toast.success(view.id ? 'Plantilla actualizada' : 'Plantilla guardada')
    setView({ kind: 'list' })
    await load()
  }

  const deactivate = async (id: string) => {
    setSaving(true)
    const { error } = await supabase.from('pricing_line_templates').update({ is_active: false }).eq('id', id)
    setSaving(false)
    setConfirmingDeactivate(null)
    if (error) {
      toast.error('No se pudo desactivar la plantilla.', { description: error.message })
      return
    }
    toast.success('Plantilla desactivada')
    await load()
  }

  const updateApplyLine = (key: string, patch: Partial<PreviewLine>) =>
    setView(current => current.kind === 'apply'
      ? { ...current, lines: current.lines.map(line => line.key === key ? { ...line, ...patch } : line) }
      : current)

  const updateDraft = (patch: Partial<TemplateDraft>) =>
    setView(current => current.kind === 'edit' ? { ...current, draft: { ...current.draft, ...patch } } : current)

  const updateDraftLine = (key: string, patch: Partial<LineDraft>) =>
    setView(current => current.kind === 'edit'
      ? { ...current, draft: { ...current.draft, lines: current.draft.lines.map(line => line.key === key ? { ...line, ...patch } : line) } }
      : current)

  const title = view.kind === 'apply' ? `Aplicar: ${view.template.name}`
    : view.kind === 'edit' ? (view.id ? 'Editar plantilla' : 'Nueva plantilla') : 'Plantillas de cargos'

  return <>
    <button type="button" onClick={openDialog} disabled={!canApply && !canManage}
      className={cn(secondaryButtonClass, 'inline-flex items-center gap-2 px-3 py-2')}>
      <ListPlus className="h-4 w-4" aria-hidden="true" />
      Plantillas
    </button>

    <Dialog open={open} onOpenChange={next => { if (!saving) setOpen(next) }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {view.kind !== 'list' && <button type="button" aria-label="Volver a la lista" onClick={() => setView({ kind: 'list' })}
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><ArrowLeft className="h-4 w-4" /></button>}
            {title}
          </DialogTitle>
          <DialogDescription>
            {view.kind === 'apply' ? 'Revisa cantidades y montos sugeridos. Las líneas que ya están en la cotización vienen desmarcadas.'
              : view.kind === 'edit' ? 'Los montos son sugeridos: se pueden ajustar al aplicar la plantilla.'
              : `Cargos recurrentes de ${clientLabel} y plantillas generales${quoteType ? ` para ${quoteType}` : ''}.`}
          </DialogDescription>
        </DialogHeader>

        {view.kind === 'list' && <div className="space-y-3">
          {canManage && <div className="flex flex-wrap justify-end gap-2">
            {pricingItems.length > 0 && <button type="button" className={cn(secondaryButtonClass, 'px-3 py-2')} onClick={() => startEdit(null, true)}>
              Guardar líneas de esta cotización
            </button>}
            <button type="button" className={cn(secondaryButtonClass, 'inline-flex items-center gap-1.5 px-3 py-2')} onClick={() => startEdit(null)}>
              <Plus className="h-4 w-4" aria-hidden="true" />Nueva en blanco
            </button>
          </div>}
          {loading ? <p className="py-8 text-center text-sm text-slate-500">Cargando plantillas…</p>
            : templates.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">
              No hay plantillas para {clientLabel}{quoteType ? ` en ${quoteType}` : ''}. Guarda las líneas de una cotización para reutilizarlas.
            </div>
            : <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {templates.map(template => <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-white">{template.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {template.cliente_id ? clientLabel : 'General'} · {template.quote_type || 'Todas las modalidades'} · {template.lines.length} {template.lines.length === 1 ? 'línea' : 'líneas'} · {template.currency}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-400">{template.lines.map(line => line.description).join(' · ')}</p>
                </div>
                {confirmingDeactivate === template.id
                  ? <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">¿Desactivar?</span>
                    <button type="button" disabled={saving} className={`${smallButton} bg-red-600 text-white hover:bg-red-700`} onClick={() => void deactivate(template.id)}>Desactivar</button>
                    <button type="button" className={`${smallButton} text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`} onClick={() => setConfirmingDeactivate(null)}>Cancelar</button>
                  </div>
                  : <div className="flex items-center gap-1">
                    {canManage && <>
                      <button type="button" className={`${smallButton} text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`} onClick={() => startEdit(template)}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Editar
                      </button>
                      <button type="button" aria-label={`Desactivar ${template.name}`} className={`${smallButton} text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30`} onClick={() => setConfirmingDeactivate(template.id)}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </>}
                    <button type="button" disabled={!canApply} className={`${smallButton} bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900`} onClick={() => startApply(template)}>
                      Usar
                    </button>
                  </div>}
              </li>)}
            </ul>}
          {!canApply && <p className="text-xs text-slate-500">La cotización no admite cambios de precios en su estado actual.</p>}
        </div>}

        {view.kind === 'apply' && <ApplyView view={view} taxRate={taxRate} saving={saving}
          onChange={updateApplyLine} onCancel={() => setView({ kind: 'list' })} onApply={() => void apply()} />}

        {view.kind === 'edit' && <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
            <FormField label="Nombre" required>
              <input className={fieldClassSm} value={view.draft.name} maxLength={120} placeholder="Ej. FCL Friopartes destino"
                onChange={event => updateDraft({ name: event.target.value })} />
            </FormField>
            <FormField label="Alcance" className="sm:w-48">
              <select className={fieldClassSm} value={view.draft.forClient ? 'client' : 'general'}
                onChange={event => updateDraft({ forClient: event.target.value === 'client' })}>
                {quotation.cliente_id && <option value="client">Solo {clientLabel}</option>}
                <option value="general">General</option>
              </select>
            </FormField>
            <FormField label="Modalidad" className="sm:w-40">
              <select className={fieldClassSm} value={view.draft.quoteType || ''}
                onChange={event => updateDraft({ quoteType: event.target.value || null })}>
                {view.draft.quoteType && view.draft.quoteType !== quoteType && <option value={view.draft.quoteType}>{view.draft.quoteType}</option>}
                {quoteType && <option value={quoteType}>{quoteType}</option>}
                <option value="">Todas</option>
              </select>
            </FormField>
            <FormField label="Moneda" className="sm:w-24">
              <select className={fieldClassSm} value={view.draft.currency} onChange={event => updateDraft({ currency: event.target.value })}>
                {[...new Set([...currencies, view.draft.currency])].map(currency => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </FormField>
          </div>

          {view.omitted.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <span>Se omitieron {view.omitted.length} {view.omitted.length === 1 ? 'línea' : 'líneas'} que cambian en cada cotización (flete, seguro o DTHC).</span>
            <button type="button" className="font-semibold underline" onClick={() => setView(current => current.kind === 'edit'
              ? { ...current, omitted: [], draft: { ...current.draft, lines: [...current.draft.lines, ...current.omitted] } } : current)}>
              Incluirlas
            </button>
          </div>}

          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Líneas</h3>
            <button type="button" disabled={view.draft.lines.length >= MAX_TEMPLATE_LINES}
              className={`${smallButton} text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800`}
              onClick={() => updateDraft({ lines: [...view.draft.lines, emptyLineDraft()] })}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />Agregar línea
            </button>
          </div>

          {view.draft.lines.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700">Agrega al menos una línea.</p>}
          {view.draft.lines.map((line, index) => <div key={line.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Línea {index + 1}</span>
              <button type="button" className={`${smallButton} text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30`}
                onClick={() => updateDraft({ lines: view.draft.lines.filter(item => item.key !== line.key) })}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Quitar
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,14rem)]">
              <FormField label="Tipo">
                <select className={fieldClassSm} value={line.item_type} onChange={event => updateDraftLine(line.key, { item_type: event.target.value })}>
                  {PRICING_ITEM_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                </select>
              </FormField>
              <FormField label="Descripción" required>
                <input className={fieldClassSm} value={line.description} maxLength={200}
                  onChange={event => updateDraftLine(line.key, { description: event.target.value })} />
              </FormField>
              <FormField label="Proveedor">
                <input className={fieldClassSm} value={line.supplier} maxLength={120}
                  onChange={event => updateDraftLine(line.key, { supplier: event.target.value })} />
              </FormField>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <FormField label="Cantidad" className="w-full sm:w-40">
                <select className={fieldClassSm} value={line.quantity_mode}
                  onChange={event => updateDraftLine(line.key, { quantity_mode: event.target.value as LineDraft['quantity_mode'], quantity: '1' })}>
                  <option value="fixed">Fija</option>
                  <option value="per_container">Por contenedor</option>
                </select>
              </FormField>
              {line.quantity_mode === 'fixed' && <FormField label="QTY" className="w-full sm:w-24">
                <NumberInput className={fieldClassSm} min={0} step="any" value={line.quantity}
                  onChange={event => updateDraftLine(line.key, { quantity: event.target.value })} />
              </FormField>}
              <FormField label="Costo unit." className="w-full sm:w-36">
                <NumberInput className={fieldClassSm} min={0} step="any" value={line.cost_amount}
                  onChange={event => updateDraftLine(line.key, { cost_amount: event.target.value })} />
              </FormField>
              <FormField label="Venta unit." className="w-full sm:w-36">
                <NumberInput className={fieldClassSm} min={0} step="any" value={line.sale_amount}
                  onChange={event => updateDraftLine(line.key, { sale_amount: event.target.value })} />
              </FormField>
              <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-300">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={line.taxable}
                  onChange={event => updateDraftLine(line.key, { taxable: event.target.checked })} />
                ISV {taxRate}%
              </label>
            </div>
          </div>)}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button type="button" className={secondaryButtonClass} onClick={() => setView({ kind: 'list' })}>Cancelar</button>
            <button type="button" className={primaryButtonClass} disabled={saving} onClick={() => void save()}>
              {saving ? 'Guardando…' : 'Guardar plantilla'}
            </button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  </>
}

function ApplyView({ view, taxRate, saving, onChange, onCancel, onApply }: {
  view: Extract<View, { kind: 'apply' }>
  taxRate: number
  saving: boolean
  onChange: (key: string, patch: Partial<PreviewLine>) => void
  onCancel: () => void
  onApply: () => void
}) {
  const currency = view.template.currency
  const selected = view.lines.filter(line => line.selected)
  const totals = selected.reduce((sum, line) => {
    const subtotal = (Number(line.sale_amount) || 0) * (Number(line.quantity) || 0)
    return { sale: sum.sale + subtotal, tax: sum.tax + calculateTaxAmount(line.taxable, subtotal, taxRate) }
  }, { sale: 0, tax: 0 })

  return <div className="space-y-3">
    {view.missingContainers && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
      La cotización no tiene contenedores registrados: los cargos por contenedor usan cantidad 1. Ajústala si corresponde.
    </p>}
    {view.lines.map(line => <div key={line.key} className={`rounded-xl border p-3 ${line.selected ? 'border-slate-200 dark:border-slate-700' : 'border-dashed border-slate-200 opacity-70 dark:border-slate-700'}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 h-4 w-4 rounded border-slate-300" checked={line.selected}
          onChange={event => onChange(line.key, { selected: event.target.checked })} />
        <span className="min-w-0">
          <span className="block font-medium text-slate-900 dark:text-white">{line.description}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {line.item_type}{line.supplier ? ` · ${line.supplier}` : ''} · {line.taxable ? `ISV ${taxRate}%` : 'Sin ISV'}
            {line.quantity_mode === 'per_container' ? ' · Por contenedor' : ''}
          </span>
          {line.duplicate && <span className="mt-1 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">Ya está en la cotización</span>}
        </span>
      </label>
      {line.selected && <div className="mt-3 flex flex-wrap gap-3 pl-7">
        <FormField label="QTY" className="w-full sm:w-24">
          <NumberInput className={fieldClassSm} min={0} step="any" value={line.quantity}
            onChange={event => onChange(line.key, { quantity: event.target.value })} />
        </FormField>
        <FormField label={`Costo unit. (${currency})`} className="w-full sm:w-40">
          <NumberInput className={fieldClassSm} min={0} step="any" value={line.cost_amount}
            onChange={event => onChange(line.key, { cost_amount: event.target.value })} />
        </FormField>
        <FormField label={`Venta unit. (${currency})`} className="w-full sm:w-40">
          <NumberInput className={fieldClassSm} min={0} step="any" value={line.sale_amount}
            onChange={event => onChange(line.key, { sale_amount: event.target.value })} />
        </FormField>
      </div>}
    </div>)}

    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Venta {formatMoney(totals.sale, currency)} · ISV {formatMoney(totals.tax, currency)} · <span className="font-semibold text-slate-900 dark:text-white">Total {formatMoney(totals.sale + totals.tax, currency)}</span>
      </p>
      <div className="flex gap-2">
        <button type="button" className={secondaryButtonClass} onClick={onCancel}>Cancelar</button>
        <button type="button" className={primaryButtonClass} disabled={saving || selected.length === 0} onClick={onApply}>
          {saving ? 'Agregando…' : `Agregar ${selected.length} ${selected.length === 1 ? 'cargo' : 'cargos'}`}
        </button>
      </div>
    </div>
  </div>
}
