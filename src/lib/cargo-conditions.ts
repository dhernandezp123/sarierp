/**
 * Condiciones de la carga que piden agentes y navieras: fecha de carga lista,
 * mercancía peligrosa (IMO/UN) y apilable por línea. Se guardan en
 * `quotations` y `quotation_cargo_lines`; vacío significa "Por confirmar".
 */

/** Respuesta de tres estados: '' = por confirmar (no es lo mismo que "No"). */
export type TriState = '' | 'yes' | 'no'

export const toTriState = (value: boolean | null | undefined): TriState =>
  value === true ? 'yes' : value === false ? 'no' : ''

export const fromTriState = (value: TriState | string | null | undefined): boolean | null =>
  value === 'yes' ? true : value === 'no' ? false : null

export const IMO_CLASSES: Array<{ value: string; label: string }> = [
  { value: '1.1', label: '1.1 Explosivos (riesgo de explosión en masa)' },
  { value: '1.2', label: '1.2 Explosivos (riesgo de proyección)' },
  { value: '1.3', label: '1.3 Explosivos (riesgo de incendio)' },
  { value: '1.4', label: '1.4 Explosivos (riesgo menor)' },
  { value: '1.5', label: '1.5 Explosivos muy insensibles' },
  { value: '1.6', label: '1.6 Artículos extremadamente insensibles' },
  { value: '2.1', label: '2.1 Gases inflamables' },
  { value: '2.2', label: '2.2 Gases no inflamables, no tóxicos' },
  { value: '2.3', label: '2.3 Gases tóxicos' },
  { value: '3', label: '3 Líquidos inflamables' },
  { value: '4.1', label: '4.1 Sólidos inflamables' },
  { value: '4.2', label: '4.2 Combustión espontánea' },
  { value: '4.3', label: '4.3 Peligrosos en contacto con agua' },
  { value: '5.1', label: '5.1 Comburentes' },
  { value: '5.2', label: '5.2 Peróxidos orgánicos' },
  { value: '6.1', label: '6.1 Tóxicos' },
  { value: '6.2', label: '6.2 Infecciosos' },
  { value: '7', label: '7 Radiactivos' },
  { value: '8', label: '8 Corrosivos' },
  { value: '9', label: '9 Misceláneos' },
]

export const PACKING_GROUPS = ['I', 'II', 'III'] as const

/**
 * Normaliza "un1263, UN 1993 1263" a "UN1263; UN1993". Devuelve error si
 * algún elemento no es un número UN de cuatro dígitos.
 */
export function normalizeUnNumbers(raw: string | null | undefined): { value: string | null; error: string | null } {
  const text = String(raw ?? '').toUpperCase().replace(/UN\s*(?=\d)/g, 'UN').trim()
  if (!text) return { value: null, error: null }
  const tokens = text.split(/[;,/\s]+/).filter(Boolean)
  const numbers: string[] = []
  for (const token of tokens) {
    const match = /^(?:UN)?(\d{4})$/.exec(token)
    if (!match) return { value: null, error: `"${token}" no es un número UN válido (formato UN1234)` }
    const value = `UN${match[1]}`
    if (!numbers.includes(value)) numbers.push(value)
  }
  return { value: numbers.join('; '), error: null }
}

export type CargoConditionsForm = {
  cargo_ready_date: string
  dangerous_goods: TriState
  dg_un_numbers: string
  dg_imo_class: string
  dg_packing_group: string
}

export const emptyCargoConditions = (): CargoConditionsForm => ({
  cargo_ready_date: '',
  dangerous_goods: '',
  dg_un_numbers: '',
  dg_imo_class: '',
  dg_packing_group: '',
})

type StoredConditions = Partial<{
  cargo_ready_date: string | null
  dangerous_goods: boolean | null
  dg_un_numbers: string | null
  dg_imo_class: string | null
  dg_packing_group: string | null
}>

/** Carga una cotización guardada en el formulario. */
export const cargoConditionsFromRecord = (record: StoredConditions | null | undefined, { includeReadyDate = true } = {}): CargoConditionsForm => ({
  cargo_ready_date: includeReadyDate ? String(record?.cargo_ready_date || '').slice(0, 10) : '',
  dangerous_goods: toTriState(record?.dangerous_goods),
  dg_un_numbers: record?.dg_un_numbers || '',
  dg_imo_class: record?.dg_imo_class || '',
  dg_packing_group: record?.dg_packing_group || '',
})

/** Columnas a guardar. Los detalles IMO solo se envían si la carga es peligrosa. */
export function cargoConditionsPayload(form: CargoConditionsForm) {
  const dangerous = fromTriState(form.dangerous_goods)
  return {
    cargo_ready_date: form.cargo_ready_date || null,
    dangerous_goods: dangerous,
    dg_un_numbers: dangerous ? normalizeUnNumbers(form.dg_un_numbers).value : null,
    dg_imo_class: dangerous ? form.dg_imo_class || null : null,
    dg_packing_group: dangerous ? form.dg_packing_group || null : null,
  }
}

/**
 * Al enviar a Pricing debe constar si la carga es peligrosa y, si lo es, su
 * número UN y clase IMO. Un número UN mal escrito bloquea siempre porque la
 * base lo rechazaría. La fecha y "apilable" son opcionales.
 */
export function collectCargoConditionIssues(form: CargoConditionsForm, sendsToPricing: boolean) {
  const issues: Array<{ field: string; message: string }> = []
  const add = (field: string, message: string) => issues.push({ field, message })
  if (sendsToPricing && !form.dangerous_goods) add('dangerous_goods', 'Indica si la carga es peligrosa (IMO)')
  if (form.dangerous_goods === 'yes') {
    const un = normalizeUnNumbers(form.dg_un_numbers)
    if (un.error) add('dg_un_numbers', un.error)
    else if (sendsToPricing && !un.value) add('dg_un_numbers', 'Ingresa el número UN de la carga peligrosa')
    if (sendsToPricing && !form.dg_imo_class) add('dg_imo_class', 'Selecciona la clase IMO de la carga peligrosa')
  }
  return issues
}

/** Texto para pantallas internas: "Por confirmar", "No" o "Sí · UN1866 · Clase 3 · Grupo III". */
export function describeDangerousGoods(record: StoredConditions | null | undefined) {
  if (record?.dangerous_goods === false) return 'No'
  if (record?.dangerous_goods !== true) return 'Por confirmar'
  return ['Sí', record.dg_un_numbers || 'UN por confirmar',
    record.dg_imo_class ? `Clase ${record.dg_imo_class}` : 'Clase por confirmar',
    record.dg_packing_group ? `Grupo ${record.dg_packing_group}` : null,
  ].filter(Boolean).join(' · ')
}

export const describeTriState = (value: boolean | null | undefined, no = 'No') =>
  value === true ? 'Sí' : value === false ? no : 'Por confirmar'
