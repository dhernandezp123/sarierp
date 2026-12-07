import type { SupabaseClient } from '@supabase/supabase-js'

export type EmailTemplate = {
  template_key: string
  nombre: string
  descripcion?: string | null
  asunto: string
  cuerpo: string
}

// Plantillas dirigidas a agentes (solicitud de tarifas desde Pricing). No se
// ofrecen en los correos al cliente ni en Acciones Rápidas.
export const AGENT_EMAIL_TEMPLATE_KEYS = {
  es: 'solicitud_tarifas_agente_es',
  en: 'solicitud_tarifas_agente_en',
} as const

export const isAgentEmailTemplate = (templateKey: string) =>
  (Object.values(AGENT_EMAIL_TEMPLATE_KEYS) as string[]).includes(templateKey)

// Respaldo si la plantilla no existe o está inactiva en la base: mismo
// contenido que la semilla de la migración 20260706200000_email_templates
// y, para las de agentes, 20261207130000_agent_rate_request_email_templates.
export const DEFAULT_EMAIL_TEMPLATES: Record<string, EmailTemplate> = {
  cotizacion_cliente: {
    template_key: 'cotizacion_cliente',
    nombre: 'Cotización al cliente',
    asunto: 'Cotización {{numero_cotizacion}} - Sari Express',
    cuerpo: [
      'Buen día {{cliente}},',
      '',
      'Espero que se encuentre bien.',
      'En adjunto encontrarán nuestra cotización para el movimiento de su carga con origen {{origen}} y destino {{destino}}.',
      '',
      'Cotización #: {{numero_cotizacion}}',
      'Servicio: {{servicio}}',
      'Incoterm: {{incoterm}}',
      'Origen: {{origen}}',
      'Destino: {{destino}}',
      'Commodity: {{commodity}}',
      'Contenedores: {{contenedores}}',
      '',
      '{{titulo_tarifa}}',
      '{{etiqueta_carrier}}: {{carrier}}',
      'Tránsito: {{transito}}',
      'ETD estimado: {{etd}}',
      'Días libres: {{dias_libres}}',
      'Tarifa comercial: {{tarifa_comercial}}',
      'Tarifa válida hasta: {{valida_hasta}}',
      '',
      'Quedamos atentos a su confirmación y a cualquier consulta adicional.',
      '',
      '{{cierre}}',
    ].join('\n'),
  },
  seguimiento_cotizacion: {
    template_key: 'seguimiento_cotizacion',
    nombre: 'Seguimiento de cotización',
    asunto: 'Seguimiento Cotización {{numero_cotizacion}} - Sari Express',
    cuerpo: [
      'Buen día {{cliente}},',
      '',
      'Espero que se encuentre muy bien.',
      '',
      'Le escribo para dar seguimiento a la tarifa ofertada según nuestra referencia {{numero_cotizacion}}.',
      'Para nosotros es muy importante contar con su retroalimentación, ya que nos permitirá atender cualquier ajuste o comentario que considere necesario.',
      '',
      'Quedo atento(a) a sus observaciones y a cualquier información adicional que requiera para la evaluación o aprobación de la propuesta.',
      '',
      'Agradezco de antemano su atención y quedo pendiente de su respuesta.',
      '',
      '{{cierre}}',
    ].join('\n'),
  },
  [AGENT_EMAIL_TEMPLATE_KEYS.es]: {
    template_key: AGENT_EMAIL_TEMPLATE_KEYS.es,
    nombre: 'Solicitud de tarifas a agentes (español)',
    descripcion:
      'Correo que Pricing envía a los agentes para pedir tarifas LCL/FCL. Se genera desde el comparativo de Pricing; el alcance y las direcciones dependen del Incoterm y de la operación.',
    asunto: 'Solicitud de tarifas {{modalidad}} | {{origen}} → {{destino}} | Ref. {{referencia}}',
    cuerpo: [
      'Estimado agente,',
      '',
      'Por favor compartir sus mejores tarifas para el siguiente embarque:',
      '',
      'Referencia: {{referencia}}',
      'Modalidad: {{modalidad}}',
      'Operación: {{operacion}}',
      'Incoterm: {{incoterm}}',
      'Origen: {{origen}}',
      'Puerto de carga (POL): {{puerto_origen}}',
      'Destino: {{destino}}',
      'Puerto de descarga (POD): {{puerto_destino}}',
      'Dirección de recolección: {{direccion_recoleccion}}',
      'Dirección de entrega: {{direccion_entrega}}',
      'Naviera preferida: {{naviera_preferida}}',
      '',
      'DETALLE DE LA CARGA',
      'Mercancía: {{mercancia}}',
      '{{detalle_carga}}',
      'Peso bruto total: {{peso_total}}',
      'Volumen total: {{volumen_total}}',
      'Detalle de empaque: {{detalle_empaque}}',
      'Carga peligrosa (IMO/UN): {{carga_peligrosa}}',
      'Apilable: {{apilable}}',
      'Fecha de carga lista: {{fecha_carga_lista}}',
      '',
      'ALCANCE A COTIZAR',
      '{{alcance}}',
      '',
      'Favor indicar moneda y base de cobro, naviera, ruta y transbordo, tiempo de tránsito, próximo ETD, vigencia de la tarifa, días libres en destino, exclusiones y condiciones. Detallar por separado cualquier cargo adicional.',
      '',
      'Saludos cordiales,',
      '{{firma}}',
    ].join('\n'),
  },
  [AGENT_EMAIL_TEMPLATE_KEYS.en]: {
    template_key: AGENT_EMAIL_TEMPLATE_KEYS.en,
    nombre: 'Solicitud de tarifas a agentes (inglés)',
    descripcion:
      'Versión en inglés de la solicitud de tarifas LCL/FCL a agentes. Se genera desde el comparativo de Pricing; el alcance y las direcciones dependen del Incoterm y de la operación.',
    asunto: 'Rate request {{modalidad}} | {{origen}} → {{destino}} | Ref. {{referencia}}',
    cuerpo: [
      'Dear partner,',
      '',
      'Please share your best rates for the following shipment:',
      '',
      'Reference: {{referencia}}',
      'Mode: {{modalidad}}',
      'Operation: {{operacion}}',
      'Incoterm: {{incoterm}}',
      'Origin: {{origen}}',
      'Port of loading (POL): {{puerto_origen}}',
      'Destination: {{destino}}',
      'Port of discharge (POD): {{puerto_destino}}',
      'Pickup address: {{direccion_recoleccion}}',
      'Delivery address: {{direccion_entrega}}',
      'Preferred carrier: {{naviera_preferida}}',
      '',
      'CARGO DETAILS',
      'Commodity: {{mercancia}}',
      '{{detalle_carga}}',
      'Total gross weight: {{peso_total}}',
      'Total volume: {{volumen_total}}',
      'Packing details: {{detalle_empaque}}',
      'Dangerous goods (IMO/UN): {{carga_peligrosa}}',
      'Stackable: {{apilable}}',
      'Cargo ready date: {{fecha_carga_lista}}',
      '',
      'SCOPE TO QUOTE',
      '{{alcance}}',
      '',
      'Please indicate currency and rate basis, carrier, routing and transshipment, transit time, next ETD, rate validity, free days at destination, exclusions and conditions. Please itemize any additional charges separately.',
      '',
      'Best regards,',
      '{{firma}}',
    ].join('\n'),
  },
}

// Variables disponibles por plantilla, para mostrarlas en el editor.
// Las plantillas creadas desde Settings sin entrada aquí usan el catálogo
// de cotización (getTemplateVariables), porque hoy todas se generan desde
// el detalle de la cotización con ese mismo mapa de datos.
export const EMAIL_TEMPLATE_VARIABLES: Record<
  string,
  Array<{ name: string; description: string }>
> = {
  cotizacion_cliente: [
    { name: 'cliente', description: 'Nombre del cliente' },
    { name: 'numero_cotizacion', description: 'Número de la cotización' },
    { name: 'servicio', description: 'Producto/servicio cotizado' },
    { name: 'incoterm', description: 'Incoterm' },
    { name: 'origen', description: 'Puerto/ciudad de origen' },
    { name: 'destino', description: 'Puerto/ciudad de destino' },
    { name: 'commodity', description: 'Descripción de la carga' },
    { name: 'contenedores', description: 'Resumen de contenedores (vacío si no aplica)' },
    { name: 'titulo_tarifa', description: 'Encabezado del bloque de tarifa (vacío si no hay tarifa)' },
    { name: 'etiqueta_carrier', description: 'Carrier / Transportista / Aerolínea según transporte' },
    { name: 'carrier', description: 'Naviera o transportista de la tarifa seleccionada' },
    { name: 'transito', description: 'Días de tránsito' },
    { name: 'etd', description: 'ETD estimado' },
    { name: 'dias_libres', description: 'Días libres en destino' },
    { name: 'tarifa_comercial', description: 'Total comercial de la cotización' },
    { name: 'valida_hasta', description: 'Vigencia de la tarifa' },
    { name: 'cierre', description: 'Texto de cierre (Config. Empresa > Plantilla de correo)' },
  ],
  seguimiento_cotizacion: [
    { name: 'cliente', description: 'Nombre del cliente o contacto' },
    { name: 'numero_cotizacion', description: 'Número de la cotización (referencia)' },
    { name: 'servicio', description: 'Producto/servicio cotizado' },
    { name: 'origen', description: 'Puerto/ciudad de origen' },
    { name: 'destino', description: 'Puerto/ciudad de destino' },
    { name: 'valida_hasta', description: 'Vigencia de la tarifa' },
    { name: 'cierre', description: 'Texto de cierre (Config. Empresa > Plantilla de correo)' },
  ],
}

const AGENT_RATE_REQUEST_VARIABLES = [
  { name: 'referencia', description: 'Número de la cotización' },
  { name: 'modalidad', description: 'LCL o FCL' },
  { name: 'operacion', description: 'Importación / Exportación' },
  { name: 'incoterm', description: 'Incoterm de la cotización' },
  { name: 'origen', description: 'Ciudad/país de origen' },
  { name: 'puerto_origen', description: 'Puerto de carga (POL)' },
  { name: 'destino', description: 'Ciudad/país de destino' },
  { name: 'puerto_destino', description: 'Puerto de descarga (POD)' },
  { name: 'direccion_recoleccion', description: 'Solo en importaciones EXW/FCA; vacío en los demás casos' },
  { name: 'direccion_entrega', description: 'Solo en exportaciones DAP/DDP; vacío en los demás casos' },
  { name: 'naviera_preferida', description: 'Naviera preferida (vacío si no hay)' },
  { name: 'mercancia', description: 'Commodity' },
  { name: 'detalle_carga', description: 'Contenedores (FCL) o bultos con medidas, peso y volumen (LCL)' },
  { name: 'peso_total', description: 'Peso bruto total en kg' },
  { name: 'volumen_total', description: 'Volumen total en m³ (solo LCL)' },
  { name: 'detalle_empaque', description: 'Detalle de empaque (vacío si no hay)' },
  { name: 'carga_peligrosa', description: 'No / Sí con número UN, clase IMO y grupo de embalaje; "Por confirmar" si Ventas no lo indicó' },
  { name: 'apilable', description: 'Resumen por línea en LCL ("Sí", "No: línea(s) 2"); vacío en FCL' },
  { name: 'fecha_carga_lista', description: 'Fecha de carga lista (DD/MM/YYYY) o "Por confirmar"' },
  { name: 'alcance', description: 'Lista de servicios a cotizar según Incoterm y operación (incluye aviso IMO si es carga peligrosa)' },
  { name: 'firma', description: 'Nombre del usuario y nombre comercial de la empresa' },
]
EMAIL_TEMPLATE_VARIABLES[AGENT_EMAIL_TEMPLATE_KEYS.es] = AGENT_RATE_REQUEST_VARIABLES
EMAIL_TEMPLATE_VARIABLES[AGENT_EMAIL_TEMPLATE_KEYS.en] = AGENT_RATE_REQUEST_VARIABLES

export function getTemplateVariables(templateKey: string) {
  return (
    EMAIL_TEMPLATE_VARIABLES[templateKey] ||
    EMAIL_TEMPLATE_VARIABLES.cotizacion_cliente
  )
}

// Reemplaza {{variable}} por su valor. Las líneas que contienen placeholders
// y donde TODOS resuelven vacío se eliminan (así los bloques condicionales,
// como la tarifa seleccionada, desaparecen sin dejar huecos). Los saltos de
// línea múltiples que queden se colapsan a uno.
export function renderEmailTemplate(
  template: string,
  vars: Record<string, string | null | undefined>
) {
  const rendered = template
    .split('\n')
    .map((line) => {
      let hasPlaceholder = false
      let allEmpty = true

      const newLine = line.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) => {
        hasPlaceholder = true
        const value = vars[name]
        const text = value === null || value === undefined ? '' : String(value)
        if (text.trim() !== '') allEmpty = false
        return text
      })

      return hasPlaceholder && allEmpty ? null : newLine
    })
    .filter((line): line is string => line !== null)
    .join('\n')

  return rendered.replace(/\n{3,}/g, '\n\n').trim()
}

// Versión "esqueleto" para usar la plantilla fuera de una cotización (por
// ejemplo desde Acciones Rápidas): en lugar de resolver los {{placeholders}}
// con datos, los convierte en campos visibles a llenar ([CLIENTE],
// [NUMERO_COTIZACION]) y conserva todas las líneas.
export function renderEmailTemplateSkeleton(template: string) {
  return template
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) => `[${name.toUpperCase()}]`)
    .trim()
}

// Carga la plantilla desde la base; si no existe o está inactiva, usa el
// respaldo local para que el flujo de correo nunca quede vacío.
export async function fetchEmailTemplate(
  supabase: SupabaseClient,
  templateKey: string
): Promise<EmailTemplate> {
  const { data } = await supabase
    .from('email_templates')
    .select('template_key, nombre, descripcion, asunto, cuerpo')
    .eq('template_key', templateKey)
    .eq('is_active', true)
    .maybeSingle()

  return (data as EmailTemplate | null) || DEFAULT_EMAIL_TEMPLATES[templateKey]
}

// Carga las plantillas activas dirigidas al cliente para el selector del
// modal de correo (las de agentes se excluyen). Completa con los respaldos
// locales las semillas que falten en la base y deja 'cotizacion_cliente' de
// primera.
export async function fetchActiveEmailTemplates(
  supabase: SupabaseClient
): Promise<EmailTemplate[]> {
  const { data } = await supabase
    .from('email_templates')
    .select('template_key, nombre, descripcion, asunto, cuerpo')
    .eq('is_active', true)
    .order('nombre', { ascending: true })

  const rows = ((data || []) as EmailTemplate[]).filter(
    (row) => !isAgentEmailTemplate(row.template_key)
  )
  const presentKeys = new Set(rows.map((row) => row.template_key))

  for (const fallback of Object.values(DEFAULT_EMAIL_TEMPLATES)) {
    if (isAgentEmailTemplate(fallback.template_key)) continue
    if (!presentKeys.has(fallback.template_key)) rows.push(fallback)
  }

  return rows.sort((a, b) => {
    if (a.template_key === 'cotizacion_cliente') return -1
    if (b.template_key === 'cotizacion_cliente') return 1
    return a.nombre.localeCompare(b.nombre, 'es')
  })
}
