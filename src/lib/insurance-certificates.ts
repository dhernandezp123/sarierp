import { calculateInsuranceDeclaration } from './insurance-calculator'
import { isInsurancePricingItem } from './insurance-coverage'

/** Immutable calculation inputs saved with each pricing line. Never infer them from prose. */
export type InsuranceCertificate = {
  version: 1
  invoiceReference: string
  blReference: string
  containerCount: number
  invoiceValue: number
  freightCost: number
  freightSale: number
  costRatePercent: number
  saleRatePercent: number
  taxable: boolean
  taxRatePercent: number
  includeAdditionalExpenses: boolean
  includeOperationalExpenses: boolean
  declarationBasis: 'unconfirmed' | 'cost' | 'sale'
}

export const insuranceMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100

export function readInsuranceCertificate(value: unknown): InsuranceCertificate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const c = value as InsuranceCertificate
  if (c.version !== 1 || typeof c.invoiceReference !== 'string' || !c.invoiceReference.trim()
    || typeof c.blReference !== 'string' || !['cost', 'sale', 'unconfirmed'].includes(c.declarationBasis)
    || !['taxable', 'includeAdditionalExpenses', 'includeOperationalExpenses'].every(key => typeof (c as unknown as Record<string, unknown>)[key] === 'boolean')
    || ![c.invoiceValue, c.freightCost, c.freightSale, c.costRatePercent, c.saleRatePercent, c.taxRatePercent, c.containerCount].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    || c.invoiceValue <= 0 || c.costRatePercent <= 0 || c.costRatePercent > 5 || c.saleRatePercent <= 0 || c.saleRatePercent > 100 || c.taxRatePercent > 100
    || !Number.isInteger(c.containerCount)) return null
  return c
}

export function calculateCertificate(c: InsuranceCertificate) {
  if (!readInsuranceCertificate(c)) throw new Error('Completa los datos válidos de cada certificado.')
  const input = { invoiceValue: c.invoiceValue, saleRatePercent: c.saleRatePercent,
    costRatePercent: c.costRatePercent, includeAdditionalExpenses: c.includeAdditionalExpenses,
    includeOperationalExpenses: c.includeOperationalExpenses }
  const cost = calculateInsuranceDeclaration({ ...input, freightValue: c.freightCost })
  const sale = calculateInsuranceDeclaration({ ...input, freightValue: c.freightSale })
  const costAmount = insuranceMoney(cost.insuranceCost)
  const saleAmount = insuranceMoney(sale.insuranceSale)
  const taxAmount = c.taxable ? insuranceMoney(saleAmount * c.taxRatePercent / 100) : 0
  return { cost, sale, costAmount, saleAmount, taxAmount, totalAmount: insuranceMoney(saleAmount + taxAmount) }
}

export function certificateNotes(c: InsuranceCertificate) {
  const r = calculateCertificate(c)
  const usd = (n: number) => `USD ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return [
    `Factura comercial: ${c.invoiceReference}`,
    `BL: ${c.blReference || 'Pendiente de asignar'}; contenedores: ${c.containerCount || 'Asignación manual'}`,
    `Valor factura / FOB: ${usd(c.invoiceValue)}`,
    `Servicios cubiertos asignados al certificado - costo: ${usd(c.freightCost)}; venta: ${usd(c.freightSale)}`,
    `Base costo: ${usd(c.invoiceValue)} + ${usd(c.freightCost)} = ${usd(r.cost.subtotal)}`,
    `Adicionales costo: ${usd(r.cost.additionalExpenses)}; operacionales costo: ${usd(r.cost.operationalExpenses)}`,
    `Valor asegurado costo: ${usd(r.cost.insuredValue)} × ${c.costRatePercent}% = ${usd(r.cost.calculatedInsuranceCost)}`,
    `Costo final: ${usd(r.costAmount)}${r.cost.insuranceCostMinimumApplied ? ' (mínimo por certificado aplicado)' : ''}`,
    `Base venta: ${usd(c.invoiceValue)} + ${usd(c.freightSale)} = ${usd(r.sale.subtotal)}`,
    `Adicionales venta: ${usd(r.sale.additionalExpenses)}; operacionales venta: ${usd(r.sale.operationalExpenses)}`,
    `Valor asegurado venta: ${usd(r.sale.insuredValue)} × ${c.saleRatePercent}% = ${usd(r.sale.calculatedInsuranceSale)}`,
    `Venta final: ${usd(r.saleAmount)}${r.sale.insuranceSaleMinimumApplied ? ' (mínimo por certificado aplicado)' : ''}`,
    `ISV: ${c.taxable ? c.taxRatePercent : 0}% = ${usd(r.taxAmount)}`,
    `Total cliente: ${usd(r.totalAmount)}`,
    `Base para declaración a aseguradora: ${c.declarationBasis === 'unconfirmed' ? 'Pendiente de confirmar; impresión de solicitud bloqueada' : c.declarationBasis === 'cost' ? 'Costo' : 'Venta'}`,
  ].join('\n')
}

/** Allocate cents once, assigning the residual to the last certificate. */
export function allocateInsuranceFreight(total: number, counts: number[]) {
  if (!Number.isFinite(total) || total < 0 || !counts.length || counts.some(n => !Number.isInteger(n) || n <= 0)) throw new Error('Ingresa contenedores enteros mayores a cero para distribuir el flete.')
  const units = counts.reduce((sum, n) => sum + n, 0)
  let remaining = insuranceMoney(total)
  return counts.map((n, i) => {
    const amount = i === counts.length - 1 ? remaining : insuranceMoney(total * n / units)
    remaining = insuranceMoney(remaining - amount)
    return amount
  })
}

export type CertificatePricingItem = {
  id: string; item_type?: string | null; description?: string | null; deleted_at?: string | null
  insurance_certificate?: unknown; notes?: string | null; quantity?: number | string | null
  cost_amount?: number | string | null; sale_amount?: number | string | null
  tax_amount?: number | string | null; total_amount?: number | string | null
  taxable?: boolean | null; tax_rate?: number | string | null
  rate_code?: string | null; insurance_coverage_override?: boolean | null
}

export function activeInsuranceItems<T extends CertificatePricingItem>(items: T[]) {
  return items.filter(item => !item.deleted_at && isInsurancePricingItem(item))
}

export function certificateTotals(certificates: InsuranceCertificate[]) {
  return certificates.reduce((sum, c) => {
    const r = calculateCertificate(c)
    return { cost: insuranceMoney(sum.cost + r.costAmount), sale: insuranceMoney(sum.sale + r.saleAmount),
      tax: insuranceMoney(sum.tax + r.taxAmount), total: insuranceMoney(sum.total + r.totalAmount) }
  }, { cost: 0, sale: 0, tax: 0, total: 0 })
}
