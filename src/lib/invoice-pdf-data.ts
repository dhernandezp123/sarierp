import type { IssuerSnapshot } from '@/src/lib/fiscal-offices'
import type { InvoicePdfData } from '@/src/components/pdf/invoice-pdf'
import { getCompanyDisplayName, normalizeCompanyBranding } from '@/src/lib/company-branding'

export type InvoiceDocument = {
  correction_reference?: InvoicePdfData['correction_reference']
  cancellation_reason?: string | null
  cancelled_at?: string | null
  discount_amount?: number
  parent_fiscal_snapshot?: InvoicePdfData['parent_fiscal_snapshot']
  issuer_snapshot?: IssuerSnapshot | null
  converted_invoice_id?: string | null
  source_proforma_id?: string | null
  reference_equivalence?: InvoicePdfData['reference_equivalence']
  fiscal_mode?: 'Gravada' | 'Mixta' | 'Exenta' | 'Exonerada'
  exoneration_documents?: {name:string;path:string}[]
  id: string
  invoice_number: string | null
  invoice_type: 'Proforma' | 'Factura' | 'Nota de Crédito' | 'Nota de Débito'
  status: string
  quotation_id: string | null
  cliente_id: string | null
  cliente_nombre: string | null
  cliente_rtn: string | null
  cliente_direccion: string | null
  cliente_email: string | null
  issue_date: string | null
  due_date: string | null
  payment_condition: 'Contado' | 'Credito' | null
  credit_days: number | null
  paid_date: string | null
  subtotal: number
  tax_rate: number
  tax_amount: number
  total: number
  currency: string
  exchange_rate: number
  total_lps: number | null
  payment_method: string | null
  payment_reference: string | null
  notes: string | null
  // SAR fields
  cai: string | null
  rango_desde: string | null
  rango_hasta: string | null
  fecha_limite_emision: string | null
  lugar_emision: string | null
  point_of_sale: string | null
  es_exonerado: boolean
  orden_compra_exenta: string | null
  no_constancia_exonerado: string | null
  no_registro_sag: string | null
  isv_18_amount: number
  importe_exento: number
  importe_exonerado: number
  // NC/ND fields
  parent_invoice_id: string | null
  motivo: string | null
  parent_invoice?: { invoice_number: string | null; cai?:string|null; issue_date?:string|null } | null
}

export type InvoiceCompanySettings = {
  legal_name: string | null
  trade_name: string | null
  rtn: string | null
  address: string | null
  phone: string | null
  email: string | null
  city: string | null
  lugar_emision_defecto: string | null
  invoice_footer_note: string | null
}

export type InvoiceDocumentItem = {
  discount_amount?: number
  id: string
  description: string
  quantity: number
  unit_price: number
  amount: number
  sort_order: number
  isv_rate: number
  tax_treatment?: 'Gravada' | 'Exenta' | 'Exonerada'
}

export function buildInvoicePdfData(invoice: InvoiceDocument, items: InvoiceDocumentItem[], companySetting: InvoiceCompanySettings | null): InvoicePdfData {
  const isv15 = invoice.tax_amount - invoice.isv_18_amount
  const gravado15 = isv15 > 0 ? isv15 / 0.15 : (invoice.subtotal - invoice.importe_exento - invoice.importe_exonerado)
  const companyBranding = normalizeCompanyBranding(companySetting)
  const companyDisplayName = getCompanyDisplayName(companyBranding)

  return {
    correction_reference: invoice.correction_reference,
    invoice_number: invoice.invoice_number || '',
    invoice_type: invoice.invoice_type as 'Factura' | 'Proforma' | 'Nota de Crédito' | 'Nota de Débito',
    status: invoice.status,
    cancellation_reason: invoice.cancellation_reason,
    cancelled_at: invoice.cancelled_at,
    issue_date: invoice.issue_date || '',
    due_date: invoice.due_date,
    payment_condition: invoice.payment_condition === 'Credito' ? 'Crédito' : invoice.payment_condition,
    credit_days: invoice.credit_days,
    currency: invoice.currency,
    exchange_rate: invoice.exchange_rate,
    notes: invoice.notes,
    discount_amount: Number(invoice.discount_amount||0),
    parent_fiscal_snapshot: invoice.parent_fiscal_snapshot || invoice.parent_invoice,
    reference_equivalence: invoice.reference_equivalence,
    payment_method: invoice.payment_method,
    cliente_nombre: invoice.cliente_nombre,
    cliente_rtn: invoice.cliente_rtn,
    cliente_direccion: invoice.cliente_direccion,
    cliente_email: invoice.cliente_email,
    items: items.map((it) => ({
      description: it.description,
      quantity: it.quantity,
      unit_price: it.unit_price,
      discount_amount: Number(it.discount_amount||0),
      amount: it.amount,
      isv_rate: Number(it.isv_rate || 0) as 0 | 15 | 18,
      tax_treatment: it.tax_treatment,
    })),
    subtotal: invoice.subtotal,
    tax_amount: invoice.tax_amount,
    total: invoice.total,
    total_lps: invoice.total_lps,
    importe_exento: invoice.importe_exento || 0,
    importe_exonerado: invoice.importe_exonerado || 0,
    isv_15_amount: isv15,
    isv_18_amount: invoice.isv_18_amount || 0,
    gravado_15: gravado15,
    gravado_18: invoice.isv_18_amount > 0 ? invoice.isv_18_amount / 0.18 : 0,
    es_exonerado: invoice.es_exonerado || false,
    orden_compra_exenta: invoice.orden_compra_exenta,
    no_constancia_exonerado: invoice.no_constancia_exonerado,
    no_registro_sag: invoice.no_registro_sag,
    parent_invoice_number: invoice.parent_invoice?.invoice_number ?? null,
    motivo: invoice.motivo ?? null,
    cai: invoice.cai,
    rango_desde: invoice.rango_desde,
    rango_hasta: invoice.rango_hasta,
    fecha_limite_emision: invoice.fecha_limite_emision,
    lugar_emision: invoice.lugar_emision,
    point_of_sale: invoice.point_of_sale,
    company_legal_name: invoice.issuer_snapshot?.legal_name ?? companyDisplayName,
    company_fiscal_address: invoice.issuer_snapshot?.fiscal_address ?? null,
    company_trade_name: invoice.issuer_snapshot ? invoice.issuer_snapshot.trade_name : companySetting?.trade_name || null,
    company_rtn: invoice.issuer_snapshot ? invoice.issuer_snapshot.rtn : companySetting?.rtn || null,
    company_address: invoice.issuer_snapshot ? invoice.issuer_snapshot.address : companySetting?.address || null,
    company_phone: invoice.issuer_snapshot ? invoice.issuer_snapshot.phone : companySetting?.phone || null,
    company_email: invoice.issuer_snapshot ? invoice.issuer_snapshot.email : companySetting?.email || null,
    company_invoice_footer: invoice.issuer_snapshot ? invoice.issuer_snapshot.invoice_footer_note : companySetting?.invoice_footer_note || null,
  }
}
