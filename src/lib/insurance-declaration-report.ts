import { calculateCertificate, insuranceMoney, readInsuranceCertificate, type CertificatePricingItem } from './insurance-certificates'

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const money = (value: number) => `USD ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Insurer-only output. Commercial premium and margin are deliberately kept out. */
export function insuranceDeclarationHtml(quotationNumber: string, items: CertificatePricingItem[], overrideBasis?: 'cost' | 'sale') {
  if (!items.length) throw new Error('Selecciona al menos un certificado.')
  const reports = items.map(item => {
    const c = readInsuranceCertificate(item.insurance_certificate)
    if (!c) throw new Error('Completa los datos históricos de cada certificado en Pricing antes de imprimir.')
    const basis = overrideBasis || c.declarationBasis
    if (basis === 'unconfirmed') throw new Error('Confirma si la aseguradora requiere servicios a costo o a venta antes de imprimir.')
    const r = calculateCertificate(c)
    if (Number(item.quantity || 1) !== 1 || insuranceMoney(Number(item.cost_amount || 0)) !== r.costAmount
      || insuranceMoney(Number(item.sale_amount || 0)) !== r.saleAmount
      || insuranceMoney(Number(item.tax_amount || 0)) !== r.taxAmount
      || insuranceMoney(Number(item.total_amount || 0)) !== r.totalAmount) throw new Error('El certificado no coincide con sus importes guardados. Revisa Pricing antes de imprimir.')
    return { c, basis, declaration: basis === 'cost' ? r.cost : r.sale, freight: basis === 'cost' ? c.freightCost : c.freightSale }
  })
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Declaración de seguros</title><style>body{font:14px Arial,sans-serif;margin:32px;color:#172033}section{break-inside:avoid;border:1px solid #ccd3dd;padding:16px;margin:16px 0}table{width:100%;border-collapse:collapse}td{padding:7px;border-bottom:1px solid #ddd}td:last-child{text-align:right}h1{font-size:22px}h2{font-size:17px}</style></head><body><h1>Datos para aseguradora</h1><p>Cotización ${escapeHtml(quotationNumber)}</p>${reports.map(({ c, basis, declaration: d, freight }) => `<section><h2>Factura ${escapeHtml(c.invoiceReference)}</h2><p>BL: ${escapeHtml(c.blReference || 'Pendiente de asignar')} · Contenedores: ${c.containerCount || 'Sin asignar'}</p><p>Servicios declarados a ${basis === 'cost' ? 'costo' : 'venta'}.</p><table>${[
    ['Valor factura / FOB', c.invoiceValue], ['Servicios cubiertos asignados', freight], ['Subtotal', d.subtotal],
    ['Gastos adicionales (10%)', d.additionalExpenses], ['Gastos operacionales (10%)', d.operationalExpenses], ['VALOR TOTAL ASEGURADO', d.insuredValue],
  ].map(([label, amount]) => `<tr><td>${label}</td><td>${money(Number(amount))}</td></tr>`).join('')}</table></section>`).join('')}<p><strong>Suma de valores asegurados: ${money(reports.reduce((sum, r) => sum + r.declaration.insuredValue, 0))}</strong></p><p>El seguro y el ISV no forman parte de la base. Verificar las referencias y el criterio de declaración antes de solicitar la emisión de certificados. Este documento no constituye una póliza emitida.</p></body></html>`
}
