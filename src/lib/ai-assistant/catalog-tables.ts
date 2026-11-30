// AI-01: tablas que el asistente de IA puede leer. Solo tablas de negocio con tenant_id y RLS.
// Excluidas a propósito: RRHH (hr_*), perfiles sensibles, plataforma/tenants, credenciales, colas de
// correo, auditoría técnica y tablas del propio asistente. Las columnas se generan con
// scripts/generate-ai-catalog.mjs (sin JSON ni columnas sensibles).
export type AiTableMeta = { area: string; description: string; only?: string[]; exclude?: string[] }

export const AI_TABLES: Record<string, AiTableMeta> = {
  clientes: { area: 'Comercial', description: 'Clientes de la empresa. vendedor_asignado = profiles.id; dias_credito/limite_credito para crédito.' },
  quotations: { area: 'Comercial', description: 'Cotizaciones. status: Borrador, Pendiente de Fijar Precios, Pricing Aprobado, Enviada al Cliente, Ganada, Perdida. cliente_id = clientes.id, created_by = vendedor (profiles.id). total_sale/total_cost/profit_amount/gp_percentage en USD. pricing_notes es nota interna.' },
  quotation_options: { area: 'Comercial', description: 'Opciones comerciales ofrecidas por cotización (carrier, tránsito, totales, ganancia). status propio de la opción.' },
  quotation_containers: { area: 'Comercial', description: 'Contenedores por cotización FCL/FTL (tipo y cantidad).' },
  quotation_cargo_lines: { area: 'Comercial', description: 'Líneas de carga suelta (LCL, LTL, courier, aéreo): bultos, peso y medidas.' },
  quotation_status_history: { area: 'Comercial', description: 'Historial de cambios de estado de cotizaciones.' },
  agent_quotes: { area: 'Pricing', description: 'Tarifas de agentes por cotización. is_selected = tarifa elegida (solo una por cotización).' },
  pricing_items: { area: 'Pricing', description: 'Rubros de costo/venta por cotización.' },
  agents: { area: 'Pricing', description: 'Agentes y navieras con quienes se cotiza.' },
  sales_activities: { area: 'Comercial', description: 'Actividades de ventas (visitas, llamadas, seguimiento) por vendedor (created_by).' },
  solicitudes_cotizacion: { area: 'Comercial', description: 'Solicitudes de cotización recibidas por WhatsApp. estado: Pendiente, En proceso, Cotizada.',
    exclude: ['texto_original', 'whatsapp_message_id'] },
  profiles: { area: 'Usuarios', description: 'Usuarios internos (para nombres de vendedores y responsables). rol: Admin, Ventas, Pricing, Operaciones, Contabilidad, Finanzas, Cliente.',
    only: ['id', 'nombre', 'apellido', 'rol', 'email', 'status', 'is_active', 'created_at'] },
  shipping_instructions: { area: 'Operaciones', description: 'Shipping instructions (routing). client_id = clientes.id, quotation_id = quotations.id. Incluye booking, BL, ETD/ETA y estado operativo.' },
  shipments: { area: 'Operaciones', description: 'Embarques/expedientes operativos. client_id = clientes.id.' },
  bookings: { area: 'Operaciones', description: 'Bookings con naviera: buque, viaje, ETD/ETA reales y estimados, días libres.' },
  bills_of_lading: { area: 'Operaciones', description: 'BL master y house.', exclude: ['draft_file_url', 'draft_file_name'] },
  garantias_navieras: { area: 'Operaciones', description: 'Garantías de contenedor pagadas a navieras y su devolución.' },
  miami_packages: { area: 'Miami', description: 'Paquetes recibidos en la bodega de Miami.', exclude: ['photos'] },
  miami_shipments: { area: 'Miami', description: 'Consolidados/embarques desde Miami.' },
  invoices: { area: 'Facturación', description: 'Facturas y proformas de clientes. status, total (en currency), total_lps, issue_date, due_date, paid_date. cliente_id = clientes.id.' },
  invoice_items: { area: 'Facturación', description: 'Líneas de cada factura (invoice_id = invoices.id).' },
  invoice_payments: { area: 'Facturación', description: 'Pagos aplicados a facturas de clientes.' },
  customer_receipts: { area: 'Facturación', description: 'Recibos de cobro a clientes.' },
  proveedores: { area: 'Compras', description: 'Proveedores.' },
  cuentas_pagar: { area: 'Compras', description: 'Cuentas por pagar a proveedores: monto, moneda, vencimiento y estado.' },
  pagos_proveedor: { area: 'Compras', description: 'Pagos realizados a proveedores (cuenta_pagar_id = cuentas_pagar.id).' },
  purchase_documents: { area: 'Compras', description: 'Documentos de compra (facturas de proveedor registradas).' },
  cost_validations: { area: 'Finanzas', description: 'Validaciones de costo por cotización/embarque.' },
  treasury_accounts: { area: 'Tesorería', description: 'Cuentas de banco y caja.', exclude: ['account_number'] },
  treasury_movements: { area: 'Tesorería', description: 'Movimientos de tesorería (ingresos y egresos).' },
  accounting_accounts: { area: 'Contabilidad', description: 'Catálogo de cuentas contables.' },
  journal_entries: { area: 'Contabilidad', description: 'Partidas contables (encabezado).' },
  journal_lines: { area: 'Contabilidad', description: 'Líneas de partidas contables (debe/haber por cuenta).' },
  withholding_documents: { area: 'Contabilidad', description: 'Documentos de retención.' },
}
