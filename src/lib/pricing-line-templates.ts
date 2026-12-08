import { calculateTaxAmount } from './tax'

/** Tipos de línea de venta; la base valida la misma lista en las plantillas. */
export const PRICING_ITEM_TYPES = [
  'Flete',
  'Origen',
  'Destino',
  'Seguro',
  'Documentación',
  'Aduana',
  'Inland',
  'Profit',
  'Otro',
] as const

export type QuantityMode = 'fixed' | 'per_container'

export type TemplateLine = {
  item_type: string
  description: string
  supplier: string | null
  cost_amount: number
  sale_amount: number
  taxable: boolean
  quantity_mode: QuantityMode
  quantity: number
  notes: string | null
}

export type PricingLineTemplate = {
  id: string
  cliente_id: string | null
  name: string
  quote_type: string | null
  currency: string
  lines: TemplateLine[]
  is_active?: boolean | null
  updated_at?: string | null
}

/** Línea en edición: los montos quedan como texto mientras se escriben. */
export type LineDraft = {
  key: string
  item_type: string
  description: string
  supplier: string
  cost_amount: string
  sale_amount: string
  taxable: boolean
  quantity_mode: QuantityMode
  quantity: string
  notes: string
}

export type PreviewLine = LineDraft & { selected: boolean; duplicate: boolean }

type ExistingItem = { description?: string | null; currency?: string | null }
type SourceItem = ExistingItem & {
  item_type?: string | null
  supplier?: string | null
  cost_amount?: number | string | null
  sale_amount?: number | string | null
  quantity?: number | string | null
  taxable?: boolean | null
  notes?: string | null
}

export const MAX_TEMPLATE_LINES = 30

let keySequence = 0
const nextKey = () => `line-${++keySequence}`

/** Compara descripciones sin importar mayúsculas, tildes ni espacios repetidos. */
export const normalizeDescription = (value?: string | null) =>
  String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

const normalizeCurrency = (value?: string | null) => (value || 'USD').trim().toUpperCase() || 'USD'

const toNumber = (value: string | number | null | undefined) => {
  if (typeof value === 'string' && value.trim() === '') return Number.NaN
  return Number(value)
}

const roundMoney = (value: number) => Math.round(value * 100) / 100

/** Unidades de contenedor de la cotización (2 x 40HC + 1 x 20GP = 3). */
export function containerUnits(containers: Array<{ quantity?: number | string | null }> = []) {
  return containers.reduce((sum, container) => {
    const quantity = Number(container.quantity || 0)
    return Number.isInteger(quantity) && quantity > 0 ? sum + quantity : sum
  }, 0)
}

/** Plantillas aplicables: las del cliente primero, luego las generales. */
export function templatesForQuotation(
  templates: PricingLineTemplate[],
  quotation: { cliente_id?: string | null; quote_type?: string | null },
) {
  const quoteType = normalizeDescription(quotation.quote_type)
  return templates
    .filter(template => template.is_active !== false)
    .filter(template => !template.cliente_id || template.cliente_id === quotation.cliente_id)
    .filter(template => !template.quote_type || normalizeDescription(template.quote_type) === quoteType)
    .sort((a, b) => Number(Boolean(b.cliente_id)) - Number(Boolean(a.cliente_id))
      || a.name.localeCompare(b.name, 'es'))
}

export function lineToDraft(line: TemplateLine): LineDraft {
  return {
    key: nextKey(),
    item_type: line.item_type,
    description: line.description,
    supplier: line.supplier || '',
    cost_amount: String(line.cost_amount),
    sale_amount: String(line.sale_amount),
    taxable: line.taxable,
    quantity_mode: line.quantity_mode,
    quantity: String(line.quantity),
    notes: line.notes || '',
  }
}

export function emptyLineDraft(): LineDraft {
  return lineToDraft({
    item_type: 'Destino', description: '', supplier: null, cost_amount: 0, sale_amount: 0,
    taxable: false, quantity_mode: 'fixed', quantity: 1, notes: null,
  })
}

/**
 * Prepara la vista previa: resuelve la cantidad por contenedor y desmarca las
 * líneas que la cotización ya tiene para no duplicarlas.
 */
export function buildTemplatePreview(
  template: PricingLineTemplate,
  { containers = [], existingItems = [] }: {
    containers?: Array<{ quantity?: number | string | null }>
    existingItems?: ExistingItem[]
  },
) {
  const units = containerUnits(containers)
  const existing = new Set(existingItems.map(item => normalizeDescription(item.description)))
  let missingContainers = false
  const lines: PreviewLine[] = template.lines.map(line => {
    const draft = lineToDraft(line)
    if (line.quantity_mode === 'per_container') {
      if (units > 0) draft.quantity = String(units)
      else missingContainers = true
    }
    const duplicate = existing.has(normalizeDescription(line.description))
    return { ...draft, selected: !duplicate, duplicate }
  })
  return { lines, missingContainers, units }
}

/** Valida una línea de venta (vista previa o plantilla). Devuelve el primer error. */
function lineIssue(line: LineDraft, index: number) {
  const label = `Línea ${index + 1}`
  if (!(PRICING_ITEM_TYPES as readonly string[]).includes(line.item_type)) return `${label}: tipo no válido.`
  const description = line.description.trim()
  if (!description) return `${label}: la descripción es obligatoria.`
  if (description.length > 200) return `${label}: la descripción admite hasta 200 caracteres.`
  if (line.supplier.trim().length > 120) return `${label}: el proveedor admite hasta 120 caracteres.`
  if (line.notes.trim().length > 500) return `${label}: las notas admiten hasta 500 caracteres.`
  const quantity = toNumber(line.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 9999) return `${label}: la cantidad debe ser mayor a cero.`
  for (const [field, name] of [['cost_amount', 'costo'], ['sale_amount', 'venta']] as const) {
    const amount = toNumber(line[field])
    if (!Number.isFinite(amount) || amount < 0 || amount > 999999999) return `${label}: revisa el ${name} (no negativo).`
  }
  return null
}

export function validatePreview(
  lines: PreviewLine[],
  { currency, existingItems = [] }: { currency: string; existingItems?: ExistingItem[] },
) {
  const selected = lines.filter(line => line.selected)
  if (!selected.length) return 'Selecciona al menos una línea.'
  const existingCurrencies = [...new Set(existingItems.map(item => normalizeCurrency(item.currency)))]
  const templateCurrency = normalizeCurrency(currency)
  if (existingCurrencies.length && !existingCurrencies.includes(templateCurrency)) {
    return `Las líneas de esta cotización están en ${existingCurrencies.join(', ')} y la plantilla en ${templateCurrency}.`
  }
  for (const [index, line] of lines.entries()) {
    if (!line.selected) continue
    const issue = lineIssue(line, index)
    if (issue) return issue
  }
  return null
}

/** Filas para pricing_items. El ISV se calcula sobre venta x cantidad, como el alta manual. */
export function buildPricingItemRows(
  lines: PreviewLine[],
  { quotationId, currency, taxRate, createdBy }: {
    quotationId: string; currency: string; taxRate: number; createdBy?: string | null
  },
) {
  return lines.filter(line => line.selected).map(line => {
    const quantity = toNumber(line.quantity)
    const sale = toNumber(line.sale_amount)
    const taxAmount = roundMoney(calculateTaxAmount(line.taxable, sale * quantity, taxRate))
    return {
      quotation_id: quotationId,
      item_type: line.item_type,
      description: line.description.trim(),
      cost_amount: toNumber(line.cost_amount),
      sale_amount: sale,
      quantity,
      taxable: line.taxable,
      tax_rate: line.taxable ? taxRate : 0,
      tax_amount: taxAmount,
      total_amount: roundMoney(sale * quantity + taxAmount),
      currency: normalizeCurrency(currency),
      supplier: line.supplier.trim() || null,
      notes: line.notes.trim() || null,
      created_by: createdBy ?? null,
    }
  })
}

/**
 * Líneas de una cotización como base para una plantilla. Flete, seguro y DTHC
 * cambian en cada cotización, así que vienen desmarcadas.
 */
export function draftsFromPricingItems(items: SourceItem[]) {
  return items.map(item => {
    const type = String(item.item_type || '')
    const description = String(item.description || '')
    const variable = type === 'Flete' || type === 'Seguro'
      || /\b(dthc|thc destino|destination thc|seguro|insurance)\b/i.test(description)
    const draft = lineToDraft({
      item_type: (PRICING_ITEM_TYPES as readonly string[]).includes(type) ? type : 'Otro',
      description: description.trim(),
      supplier: item.supplier?.trim() || null,
      cost_amount: Number(item.cost_amount || 0),
      sale_amount: Number(item.sale_amount || 0),
      taxable: item.taxable === true,
      quantity_mode: 'fixed',
      quantity: Number(item.quantity || 1) > 0 ? Number(item.quantity || 1) : 1,
      notes: item.notes?.trim() || null,
    })
    return { ...draft, selected: !variable, duplicate: false }
  })
}

export type TemplateDraft = {
  name: string
  forClient: boolean
  quoteType: string | null
  currency: string
  lines: LineDraft[]
}

export function validateTemplateDraft(draft: TemplateDraft) {
  const name = draft.name.trim()
  if (!name) return 'Escribe un nombre para la plantilla.'
  if (name.length > 120) return 'El nombre admite hasta 120 caracteres.'
  if (!/^[A-Z]{3}$/.test(normalizeCurrency(draft.currency))) return 'Moneda no válida.'
  if (!draft.lines.length) return 'La plantilla necesita al menos una línea.'
  if (draft.lines.length > MAX_TEMPLATE_LINES) return `Una plantilla admite hasta ${MAX_TEMPLATE_LINES} líneas.`
  const seen = new Set<string>()
  for (const [index, line] of draft.lines.entries()) {
    const issue = lineIssue(line, index)
    if (issue) return issue
    const key = normalizeDescription(line.description)
    if (seen.has(key)) return `Línea ${index + 1}: la descripción está repetida.`
    seen.add(key)
  }
  return null
}

export function templateLinesFromDrafts(lines: LineDraft[]): TemplateLine[] {
  return lines.map(line => ({
    item_type: line.item_type,
    description: line.description.trim(),
    supplier: line.supplier.trim() || null,
    cost_amount: toNumber(line.cost_amount),
    sale_amount: toNumber(line.sale_amount),
    taxable: line.taxable,
    quantity_mode: line.quantity_mode,
    quantity: toNumber(line.quantity),
    notes: line.notes.trim() || null,
  }))
}
