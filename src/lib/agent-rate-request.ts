import { AGENT_EMAIL_TEMPLATE_KEYS, renderEmailTemplate, type EmailTemplate } from '@/src/lib/email-templates'
import { usesOwnPricing } from '@/src/lib/quotation-products'
import { formatDate } from '@/src/lib/format'

export type RateRequestLanguage = 'es' | 'en'
type Value = string | number | null | undefined

export type RateRequestQuotation = Partial<Record<
  'quote_type' | 'service_product' | 'trade_direction' | 'quotation_number' |
  'origen' | 'destino' | 'puerto_origen' | 'puerto_destino' | 'incoterm' |
  'pickup_address' | 'delivery_address' | 'commodity' | 'peso_kg' |
  'gross_weight' | 'volumen_cbm' | 'cantidad_bultos' | 'package_details' |
  'preferred_carrier' | 'cargo_ready_date' | 'dg_un_numbers' | 'dg_imo_class' |
  'dg_packing_group', Value>> & { dangerous_goods?: boolean | null }
export type RateRequestContainer = { quantity: Value; container_type_name: Value }
export type RateRequestCargo = {
  quantity: Value; package_type: Value; length: Value; width: Value; height: Value
  dimension_unit: Value; weight_lbs: Value; cbm?: Value; stackable?: boolean | null
}
export type RateRequestSignature = { userName?: string | null; companyName?: string | null }

export const AGENT_RATE_REQUEST_TEMPLATE_KEYS: Record<RateRequestLanguage, string> = AGENT_EMAIL_TEMPLATE_KEYS

const LBS_PER_KG = 2.20462
// Mismas listas que muestran las direcciones en el formulario de cotización.
const PICKUP_INCOTERMS = ['EXW', 'FCA']
const DELIVERY_INCOTERMS = ['DAP', 'DDP']

/** Solo LCL/FCL que Pricing cotiza con agentes; Miami y Aduanas tienen tarifa propia. */
export function canRequestAgentRates(quote: Pick<RateRequestQuotation, 'quote_type' | 'service_product'>) {
  const mode = String(quote.quote_type || '').trim().toUpperCase()
  return ['LCL', 'FCL'].includes(mode) && !usesOwnPricing(String(quote.service_product || ''))
}

const positive = (v: Value) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

const formatNumber = (n: number, maxDecimals: number, minDecimals = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: minDecimals, maximumFractionDigits: maxDecimals })

const TEXT = {
  es: {
    missing: '[Por confirmar]',
    import: 'Importación',
    export: 'Exportación',
    containers: 'Contenedores',
    packages: 'Bultos',
    each: 'c/u',
    unitTbc: 'unidad por confirmar',
    yes: 'Sí',
    no: 'No',
    notStackable: 'No apilable',
    lines: (n: string) => `línea(s) ${n}`,
    dg: (un: string, cls: string, pg: string) => `Sí: ${un}, clase ${cls}${pg ? `, grupo de embalaje ${pg}` : ''}`,
    scope: {
      pickup: 'Recolección en la dirección del proveedor',
      pickupFca: 'Recolección o manejo desde el lugar de entrega FCA (indicar si aplica)',
      exportClearance: 'Despacho de exportación en origen',
      exportClearanceBySeller: 'Despacho de exportación por cuenta del vendedor (no incluir)',
      originCharges: 'Gastos locales en origen (manejo en terminal, documentación)',
      freight: 'Flete marítimo internacional puerto a puerto',
      freightCollect: 'Flete marítimo internacional por cuenta del comprador (collect): indicar tarifa y condiciones para el consignatario',
      prepaidBySeller: 'Flete internacional prepagado por el embarcador: confirmar los cargos collect que apliquen al consignatario',
      sellerToDestination: 'Transporte a cargo del vendedor hasta destino: confirmar cualquier cargo collect que aplique al consignatario',
      destinationCharges: 'Gastos locales en destino (manejo en terminal, liberación de documentos)',
      delivery: 'Entrega en la dirección indicada',
      deliveryNoCustoms: 'Entrega en la dirección indicada (sin despacho de importación ni impuestos)',
      importClearance: 'Despacho de importación en destino',
      duties: 'Aranceles e impuestos de importación: indicar estimado por separado',
      generic: 'Gastos en origen y destino que apliquen (detallar por separado)',
      dangerous: 'Carga peligrosa: confirmar aceptación de la naviera y recargos IMO/DG',
    },
  },
  en: {
    missing: '[To be confirmed]',
    import: 'Import',
    export: 'Export',
    containers: 'Containers',
    packages: 'Packages',
    each: 'each',
    unitTbc: 'unit to be confirmed',
    yes: 'Yes',
    no: 'No',
    notStackable: 'Non-stackable',
    lines: (n: string) => `line(s) ${n}`,
    dg: (un: string, cls: string, pg: string) => `Yes: ${un}, class ${cls}${pg ? `, packing group ${pg}` : ''}`,
    scope: {
      pickup: "Pickup at the supplier's address",
      pickupFca: 'Pickup or handling from the FCA delivery place (indicate if applicable)',
      exportClearance: 'Export customs clearance at origin',
      exportClearanceBySeller: 'Export customs clearance by the seller (do not include)',
      originCharges: 'Origin local charges (terminal handling, documentation)',
      freight: 'International ocean freight, port to port',
      freightCollect: "International ocean freight for the buyer's account (collect): please quote rate and terms for the consignee",
      prepaidBySeller: 'International freight prepaid by the shipper: please confirm any collect charges for the consignee',
      sellerToDestination: 'Transport arranged by the seller to destination: please confirm any collect charges for the consignee',
      destinationCharges: 'Destination local charges (terminal handling, document release)',
      delivery: 'Delivery to the address provided',
      deliveryNoCustoms: 'Delivery to the address provided (excluding import clearance and duties)',
      importClearance: 'Import customs clearance at destination',
      duties: 'Import duties and taxes: please provide an estimate separately',
      generic: 'Applicable origin and destination charges (itemized separately)',
      dangerous: 'Dangerous goods: please confirm carrier acceptance and IMO/DG surcharges',
    },
  },
} as const

/**
 * Alcance que se pide al agente del exterior. Sari atiende el tramo local
 * (destino en importaciones, origen en exportaciones), así que solo se pide
 * lo que el Incoterm deja a cargo del cliente fuera de Honduras más el flete.
 */
/** "Sí" si todas las líneas lo son; si no, qué líneas no son apilables o faltan por confirmar. */
function stackableSummary(lines: RateRequestCargo[], language: RateRequestLanguage) {
  const t = TEXT[language]
  const numbersWhere = (value: boolean | null) => lines
    .map((line, index) => ((line.stackable ?? null) === value ? String(index + 1) : null))
    .filter(Boolean).join(', ')
  const no = numbersWhere(false)
  const unknown = numbersWhere(null)
  const yes = numbersWhere(true)
  if (!no && !yes) return t.missing
  if (!no && !unknown) return t.yes
  const parts: string[] = []
  if (no) parts.push(`${t.no}: ${t.lines(no)}`)
  else parts.push(`${t.yes}: ${t.lines(yes)}`)
  if (unknown) parts.push(`${t.missing}: ${t.lines(unknown)}`)
  return parts.join('; ')
}

function scopeLines(direction: string, incoterm: string, language: RateRequestLanguage): string[] {
  const s = TEXT[language].scope
  if (direction === 'import') {
    switch (incoterm) {
      case 'EXW': return [s.pickup, s.exportClearance, s.originCharges, s.freight]
      case 'FCA': return [s.pickupFca, s.originCharges, s.freight, s.exportClearanceBySeller]
      case 'FOB': return [s.freight]
      case 'CFR':
      case 'CIF': return [s.prepaidBySeller]
      case 'DAP':
      case 'DDP': return [s.sellerToDestination]
    }
  }
  if (direction === 'export') {
    switch (incoterm) {
      case 'EXW':
      case 'FCA':
      case 'FOB': return [s.freightCollect]
      case 'CFR':
      case 'CIF': return [s.freight]
      case 'DAP': return [s.freight, s.destinationCharges, s.deliveryNoCustoms]
      case 'DDP': return [s.freight, s.destinationCharges, s.importClearance, s.duties, s.delivery]
    }
  }
  return [s.freight, s.generic]
}

/**
 * Variables de la plantilla. Lista explícita: notas internas, identidad del
 * cliente, precios y tarifa objetivo nunca entran al correo. Las direcciones
 * solo se incluyen cuando están del lado del agente (recolección en origen
 * de una importación EXW/FCA, entrega en destino de una exportación DAP/DDP),
 * de modo que la dirección del cliente local no sale de la empresa.
 */
export function buildAgentRateRequestVars(
  quote: RateRequestQuotation,
  containers: RateRequestContainer[],
  cargo: RateRequestCargo[],
  language: RateRequestLanguage,
  signature: RateRequestSignature = {},
): Record<string, string> {
  const t = TEXT[language]
  const text = (v: Value) => String(v ?? '').trim()
  const orMissing = (v: Value) => text(v) || t.missing
  const mode = text(quote.quote_type).toUpperCase()
  if (!['LCL', 'FCL'].includes(mode)) throw new Error('La solicitud requiere una cotización LCL o FCL.')
  const isFcl = mode === 'FCL'
  const direction = text(quote.trade_direction).toLowerCase()
  const incoterm = text(quote.incoterm).toUpperCase()

  const pickupApplies = direction === 'import' && PICKUP_INCOTERMS.includes(incoterm)
  const deliveryApplies = direction === 'export' && DELIVERY_INCOTERMS.includes(incoterm)

  let detail: string
  let totalKg = positive(quote.peso_kg)
  let totalWeight = totalKg ? `${formatNumber(totalKg, 2)} kg` : ''
  let totalVolume = ''
  let stackable = ''

  if (isFcl) {
    const rows = containers
      .filter(c => positive(c.quantity) && text(c.container_type_name))
      .map(c => `${positive(c.quantity)} x ${text(c.container_type_name)}`)
    detail = `${t.containers}: ${rows.length ? rows.join('; ') : t.missing}`
    const gross = positive(quote.gross_weight)
    if (!totalWeight && gross) totalWeight = `${formatNumber(gross, 2)} (${t.unitTbc})`
  } else {
    const lines = cargo.filter(c => positive(c.quantity))
    if (lines.length) {
      detail = `${t.packages}:\n` + lines.map(c => {
        const parts = [`${positive(c.quantity)} x ${text(c.package_type) || t.missing}`]
        const dims = [c.length, c.width, c.height].map(positive)
        if (dims.some(Boolean)) {
          parts.push(`${dims.map(d => (d ? formatNumber(d, 2) : t.missing)).join(' x ')} ${text(c.dimension_unit)}`.trim())
        }
        const unitLbs = positive(c.weight_lbs)
        if (unitLbs) parts.push(`${formatNumber(unitLbs / LBS_PER_KG, 2, 2)} kg ${t.each}`)
        const cbm = positive(c.cbm)
        if (cbm) parts.push(`${formatNumber(cbm, 3, 2)} m³`)
        if (c.stackable === false) parts.push(t.notStackable)
        return `- ${parts.join(' · ')}`
      }).join('\n')
    } else {
      detail = `${t.packages}: ${positive(quote.cantidad_bultos) ?? t.missing}`
    }
    if (!totalKg) {
      const sumLbs = lines.reduce((sum, c) => sum + (positive(c.weight_lbs) || 0) * (positive(c.quantity) || 0), 0)
      totalKg = sumLbs > 0 ? sumLbs / LBS_PER_KG : null
      if (totalKg) totalWeight = `${formatNumber(totalKg, 2)} kg`
    }
    const cbm = positive(quote.volumen_cbm) ?? (lines.reduce((sum, c) => sum + (positive(c.cbm) || 0), 0) || null)
    totalVolume = cbm ? `${formatNumber(cbm, 3, 2)} m³` : t.missing
    stackable = stackableSummary(lines, language)
  }

  const scope = scopeLines(direction, incoterm, language)
  if (quote.dangerous_goods === true) scope.push(t.scope.dangerous)

  return {
    referencia: orMissing(quote.quotation_number),
    modalidad: mode,
    operacion: direction === 'import' ? t.import : direction === 'export' ? t.export : t.missing,
    incoterm: incoterm || t.missing,
    origen: orMissing(quote.origen),
    puerto_origen: orMissing(quote.puerto_origen),
    destino: orMissing(quote.destino),
    puerto_destino: orMissing(quote.puerto_destino),
    direccion_recoleccion: pickupApplies ? orMissing(quote.pickup_address) : '',
    direccion_entrega: deliveryApplies ? orMissing(quote.delivery_address) : '',
    naviera_preferida: text(quote.preferred_carrier),
    mercancia: orMissing(quote.commodity),
    detalle_carga: detail,
    peso_total: totalWeight || t.missing,
    volumen_total: totalVolume,
    detalle_empaque: text(quote.package_details),
    carga_peligrosa: quote.dangerous_goods === true
      ? t.dg(text(quote.dg_un_numbers) || t.missing, text(quote.dg_imo_class) || t.missing, text(quote.dg_packing_group))
      : quote.dangerous_goods === false ? t.no : t.missing,
    apilable: stackable,
    fecha_carga_lista: formatDate(text(quote.cargo_ready_date) || null, t.missing),
    alcance: scope.map(line => `- ${line}`).join('\n'),
    firma: [text(signature.userName), text(signature.companyName)].filter(Boolean).join('\n'),
  }
}

export function buildAgentRateRequest(
  template: Pick<EmailTemplate, 'asunto' | 'cuerpo'>,
  quote: RateRequestQuotation,
  containers: RateRequestContainer[],
  cargo: RateRequestCargo[],
  language: RateRequestLanguage,
  signature: RateRequestSignature = {},
) {
  const vars = buildAgentRateRequestVars(quote, containers, cargo, language, signature)
  return {
    subject: renderEmailTemplate(template.asunto, vars),
    body: renderEmailTemplate(template.cuerpo, vars),
  }
}

/**
 * Un agente va en Para; varios van en CCO con el propio usuario en Para,
 * para que los agentes no vean a sus competidores.
 */
export function buildAgentRateRequestMailto(
  agentEmails: string[],
  ownEmail: string | null | undefined,
  subject: string,
  body: string,
) {
  const emails = [...new Set(agentEmails.map(e => e.trim()).filter(Boolean))]
  const to = emails.length === 1 ? emails[0] : (ownEmail || '').trim()
  const params = [`subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`]
  if (emails.length > 1) params.unshift(`bcc=${encodeURIComponent(emails.join(','))}`)
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?${params.join('&')}`
}
