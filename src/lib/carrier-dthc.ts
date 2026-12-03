// Reglas de presentación del catálogo DTHC por naviera (FLOW-081).
// La fuente de verdad de la aplicación sigue siendo la RPC select_agent_quote_with_dthc;
// estas funciones solo resumen vigencia y cobertura para la interfaz.

export type DthcRateLike = {
  carrier_code: string
  container_type_id: string
  port_id: string | null
  valid_from: string
  valid_until: string
  active: boolean
}

export type DthcStatus = 'vigente' | 'por_vencer' | 'proxima' | 'vencida' | 'inactiva'

/** Días antes del vencimiento en que una tarifa vigente se marca como "Por vencer". */
export const DTHC_EXPIRY_WARNING_DAYS = 15

export const DTHC_STATUS_LABEL: Record<DthcStatus, string> = {
  vigente: 'Vigente',
  por_vencer: 'Por vencer',
  proxima: 'Próxima',
  vencida: 'Vencida',
  inactiva: 'Inactiva',
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** `today` en formato YYYY-MM-DD local (usar toDateInputValue). */
export function dthcRateStatus(rate: Pick<DthcRateLike, 'valid_from' | 'valid_until' | 'active'>, today: string): DthcStatus {
  if (!rate.active) return 'inactiva'
  if (rate.valid_until < today) return 'vencida'
  if (rate.valid_from > today) return 'proxima'
  return dayNumber(rate.valid_until) - dayNumber(today) <= DTHC_EXPIRY_WARNING_DAYS ? 'por_vencer' : 'vigente'
}

export type DthcFormValues = {
  carrier_code: string
  container_type_id: string
  port_id: string
  cost_amount: string
  currency: string
  tax_rate: string
  valid_from: string
  valid_until: string
  active: boolean
}

export type DthcFormErrors = Partial<Record<keyof DthcFormValues, string>>

export function validateDthcForm(form: DthcFormValues): DthcFormErrors {
  const errors: DthcFormErrors = {}
  if (!form.carrier_code) errors.carrier_code = 'Selecciona la naviera.'
  if (!form.container_type_id) errors.container_type_id = 'Selecciona el tipo de contenedor.'
  const cost = Number(form.cost_amount)
  if (!form.cost_amount.trim()) errors.cost_amount = 'Ingresa el costo.'
  else if (!Number.isFinite(cost) || cost < 0) errors.cost_amount = 'El costo no puede ser negativo.'
  const tax = Number(form.tax_rate)
  if (!form.tax_rate.trim() || !Number.isFinite(tax) || tax < 0 || tax > 100) errors.tax_rate = 'Entre 0 y 100.'
  if (!/^[A-Z]{3}$/.test(form.currency.trim().toUpperCase())) errors.currency = 'Moneda inválida.'
  if (!form.valid_from) errors.valid_from = 'Indica el inicio.'
  if (!form.valid_until) errors.valid_until = 'Indica el fin.'
  else if (form.valid_from && form.valid_until < form.valid_from) errors.valid_until = 'Debe ser igual o posterior al inicio.'
  return errors
}

/** Siguiente vigencia sugerida al renovar: empieza el día después del fin y dura lo mismo. */
export function nextDthcValidity(validFrom: string, validUntil: string): { valid_from: string; valid_until: string } {
  const from = dayNumber(validFrom)
  const until = dayNumber(validUntil)
  const toIso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10)
  return { valid_from: toIso(until + 1), valid_until: toIso(until + 1 + (until - from)) }
}

/**
 * Cobertura por naviera y contenedor, a la fecha indicada:
 * - completa: existe una tarifa vigente para "Todos los puertos".
 * - por_vencer: la tarifa general vigente vence pronto.
 * - parcial: solo hay tarifas vigentes por puerto específico.
 * - sin_tarifa: ninguna tarifa vigente; la selección FCL avisará DTHC faltante.
 */
export type DthcCoverage = 'completa' | 'por_vencer' | 'parcial' | 'sin_tarifa'

export function dthcCoverage(rates: DthcRateLike[], carrierCode: string, containerTypeId: string, today: string): DthcCoverage {
  let general: DthcStatus | null = null
  let specific = false
  for (const rate of rates) {
    if (rate.carrier_code !== carrierCode || rate.container_type_id !== containerTypeId) continue
    const status = dthcRateStatus(rate, today)
    if (status !== 'vigente' && status !== 'por_vencer') continue
    if (rate.port_id) specific = true
    else if (general !== 'vigente') general = status
  }
  if (general === 'vigente') return 'completa'
  if (general === 'por_vencer') return 'por_vencer'
  return specific ? 'parcial' : 'sin_tarifa'
}
