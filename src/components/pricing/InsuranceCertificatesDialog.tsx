'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/src/lib/supabase/client'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { fieldClassSm, primaryButtonClass } from '@/src/lib/ui-classes'
import { formatMoney } from '@/src/lib/format'
import { activeInsuranceItems, allocateInsuranceFreight, calculateCertificate, certificateTotals, insuranceMoney, readInsuranceCertificate, type InsuranceCertificate, type CertificatePricingItem } from '@/src/lib/insurance-certificates'

type Draft = { id: string | null; description: string; certificate: InsuranceCertificate }
type Props = {
  open: boolean; onOpenChange: (open: boolean) => void
  quotationId: string; invoiceTotal: number; costRate: number; saleRate: number; taxRate: number; defaultTaxable: boolean
  pricingItems: CertificatePricingItem[]; coveredItemIds: string[]; freightCost: number; freightSale: number
  onSaved: () => Promise<void>
}

export function InsuranceCertificatesDialog(props: Props) {
  const { open, quotationId, pricingItems, freightCost, freightSale, invoiceTotal } = props
  const [saving, setSaving] = useState(false)
  const [expectedItems] = useState(pricingItems)
  const [error, setError] = useState('')
  const blank = (): InsuranceCertificate => ({ version: 1, invoiceReference: '', blReference: '', containerCount: 0,
    invoiceValue: 0, freightCost: 0, freightSale: 0, costRatePercent: props.costRate, saleRatePercent: props.saleRate,
    taxable: props.defaultTaxable, taxRatePercent: props.taxRate, includeAdditionalExpenses: true, includeOperationalExpenses: false, declarationBasis: 'unconfirmed' })
  const [drafts, setDrafts] = useState<Draft[]>(() => {
    const items = activeInsuranceItems(pricingItems)
    return items.length ? items.map(item => ({ id: item.id, description: item.description || 'Seguro de Carga',
      certificate: readInsuranceCertificate(item.insurance_certificate) || { ...blank(),
        ...(items.length === 1 ? { invoiceValue: invoiceTotal, freightCost, freightSale } : {}),
        // Preserve historical tax choice; never infer it from the company default.
        taxable: Boolean((item as CertificatePricingItem & { taxable?: boolean }).taxable),
        taxRatePercent: Number((item as CertificatePricingItem & { tax_rate?: number }).tax_rate ?? props.taxRate),
      } })) : [{ id: null, description: 'Seguro de Carga', certificate: { ...blank(), invoiceValue: invoiceTotal, freightCost, freightSale } }]
  })

  const patch = (index: number, changes: Partial<InsuranceCertificate>) => setDrafts(rows => rows.map((r, i) => i === index ? { ...r, certificate: { ...r.certificate, ...changes } } : r))
  const valid = drafts.length > 0 && drafts.every(d => readInsuranceCertificate(d.certificate) && d.description.trim())
  const totals = valid ? certificateTotals(drafts.map(d => d.certificate)) : null
  const sum = (key: 'invoiceValue' | 'freightCost' | 'freightSale') => insuranceMoney(drafts.reduce((n, d) => n + d.certificate[key], 0))
  const reconciled = sum('invoiceValue') === insuranceMoney(invoiceTotal) && sum('freightCost') === insuranceMoney(freightCost) && sum('freightSale') === insuranceMoney(freightSale)
  const distribute = () => {
    try {
      const counts = drafts.map(d => d.certificate.containerCount)
      const costs = allocateInsuranceFreight(freightCost, counts), sales = allocateInsuranceFreight(freightSale, counts)
      setDrafts(rows => rows.map((d, i) => ({ ...d, certificate: { ...d.certificate, freightCost: costs[i], freightSale: sales[i] } })))
      setError('')
    } catch (e) { setError((e as Error).message) }
  }
  const save = async () => {
    if (saving || !valid || !reconciled) return
    if (new Set(drafts.map(d => d.certificate.invoiceReference.trim().toLowerCase())).size !== drafts.length) { setError('Las referencias de factura deben ser distintas.'); return }
    setSaving(true); setError('')
    try {
      const { error: rpcError } = await supabase.rpc('save_insurance_certificates', {
        p_quotation_id: quotationId, p_certificates: drafts, p_expected_items: expectedItems,
        p_covered_item_ids: props.coveredItemIds,
      })
      if (rpcError) throw new Error(rpcError.message)
      await props.onSaved()
      toast.success('Certificados guardados y conciliados')
      props.onOpenChange(false)
    } catch (e) { setError((e as Error).message) } finally { setSaving(false) }
  }
  const numericFields = [ ['invoiceValue', 'Valor factura / FOB'], ['containerCount', 'Contenedores'], ['freightCost', 'Servicios cubiertos · costo'], ['freightSale', 'Servicios cubiertos · venta'], ['costRatePercent', 'Tasa costo %'], ['saleRatePercent', 'Tasa venta %'], ['taxRatePercent', 'ISV %'] ] as const
  return <Dialog open={open} onOpenChange={value => { if (!saving) props.onOpenChange(value) }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>Seguros por certificado</DialogTitle><DialogDescription>Revisa factura, BL y servicios asignados a cada seguro. Guardar recalcula únicamente estas líneas. Para seguros históricos completa los datos faltantes; no se deducen de las notas.</DialogDescription></DialogHeader>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving || drafts.length >= 30} className={fieldClassSm} onClick={() => setDrafts(rows => [...rows, { id: null, description: 'Seguro de Carga', certificate: blank() }])}>Agregar certificado</button>
        <button type="button" disabled={saving} className={fieldClassSm} onClick={distribute}>Distribuir flete por contenedores</button>
      </div>
      <p className="text-sm">Totales a distribuir: facturas {formatMoney(invoiceTotal)}; servicios cubiertos costo {formatMoney(freightCost)}; venta {formatMoney(freightSale)}.</p>
      {drafts.map((draft, index) => {
        const c = draft.certificate, result = readInsuranceCertificate(c) ? calculateCertificate(c) : null
        return <fieldset key={draft.id || `new-${index}`} aria-label={`Certificado ${index + 1}`} disabled={saving} className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Certificado {index + 1}</h3><button type="button" disabled={drafts.length <= 1} onClick={() => setDrafts(rows => rows.filter((_, i) => i !== index))}>Quitar certificado</button></div>
          <p className="text-xs text-slate-500">Quitar se aplica al guardar. Cada certificado utiliza su propio mínimo de USD 75.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Descripción de la línea"><input className={fieldClassSm} value={draft.description} onChange={e => setDrafts(rows => rows.map((r, i) => i === index ? { ...r, description: e.target.value } : r))} /></FormField>
            <FormField label="Factura comercial" required><input className={fieldClassSm} value={c.invoiceReference} onChange={e => patch(index, { invoiceReference: e.target.value })} /></FormField>
            <FormField label="Referencia del BL"><input className={fieldClassSm} value={c.blReference} onChange={e => patch(index, { blReference: e.target.value })} /></FormField>
            <FormField label="Base de declaración para aseguradora"><select className={fieldClassSm} value={c.declarationBasis} onChange={e => patch(index, { declarationBasis: e.target.value as InsuranceCertificate['declarationBasis'] })}><option value="unconfirmed">Pendiente de confirmar</option><option value="cost">Factura + servicios a costo</option><option value="sale">Factura + servicios a venta</option></select></FormField>
          </div>
          <div className="flex flex-wrap gap-3">{numericFields.map(([key, label]) => <FormField key={key} label={label} className={key === 'containerCount' || key.endsWith('Percent') ? 'w-28' : 'w-40'}><NumberInput type="number" className={fieldClassSm} min={0} step={key === 'containerCount' ? 1 : '0.01'} value={c[key]} onChange={e => patch(index, { [key]: Number(e.target.value) })} /></FormField>)}</div>
          <div className="flex flex-wrap gap-4">{([['taxable', 'Aplicar ISV'], ['includeAdditionalExpenses', 'Adicionales 10%'], ['includeOperationalExpenses', 'Operacionales 10%']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c[key]} onChange={e => patch(index, { [key]: e.target.checked })} />{label}</label>)}</div>
          {result && <p className="text-sm">Base costo {formatMoney(result.cost.insuredValue)} → prima {formatMoney(result.costAmount)}. Base venta {formatMoney(result.sale.insuredValue)} → seguro {formatMoney(result.saleAmount)} + ISV {formatMoney(result.taxAmount)} = <strong>{formatMoney(result.totalAmount)}</strong>.</p>}
        </fieldset>
      })}
      {!reconciled && <p role="status" className="text-sm text-amber-700">Falta conciliar: facturas {formatMoney(sum('invoiceValue'))}; servicios costo {formatMoney(sum('freightCost'))}; venta {formatMoney(sum('freightSale'))}. Deben coincidir con los totales a distribuir.</p>}
      {totals && <p className="text-sm font-semibold">Total seguros: costo {formatMoney(totals.cost)}; venta {formatMoney(totals.sale)}; ISV {formatMoney(totals.tax)}; total cliente {formatMoney(totals.total)}.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" disabled={saving} className={fieldClassSm} onClick={() => props.onOpenChange(false)}>Cancelar</button><button type="button" className={primaryButtonClass} disabled={saving || !valid || !reconciled} onClick={save}>{saving ? 'Guardando…' : 'Recalcular y guardar certificados'}</button></div>
    </DialogContent>
  </Dialog>
}
