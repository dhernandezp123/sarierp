'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { FormField } from '@/src/components/ui/form-field'
import { InsuranceCalculationDetails } from '@/src/components/pricing/InsuranceCalculationDetails'
import { formatMoney } from '@/src/lib/format'
import { fieldClassSm, primaryButtonClass } from '@/src/lib/ui-classes'
import { calculateCertificate, certificateNotes, insuranceMoney, readInsuranceCertificate, type CertificatePricingItem } from '@/src/lib/insurance-certificates'
import { insuranceDeclarationHtml } from '@/src/lib/insurance-declaration-report'

export function MultiInsuranceCalculationDialog({ open, onOpenChange, items, quotationNumber }: {
  open: boolean; onOpenChange: (open: boolean) => void; items: CertificatePricingItem[]; quotationNumber: string
}) {
  const [selected, setSelected] = useState('all')
  const [basis, setBasis] = useState<'' | 'cost' | 'sale'>('')
  const visible = selected === 'all' ? items : items.filter(item => item.id === selected)
  const print = () => {
    try {
      const html = insuranceDeclarationHtml(quotationNumber, visible, basis || undefined)
      const popup = window.open('', '_blank')
      if (!popup) { toast.error('El navegador bloqueó la impresión.'); return }
      popup.document.open(); popup.document.write(html); popup.document.close()
      popup.focus(); window.setTimeout(() => popup.print(), 250)
    } catch (e) { toast.error((e as Error).message) }
  }
  const sums = visible.reduce((sum, item) => ({ cost: sum.cost + Number(item.cost_amount || 0), sale: sum.sale + Number(item.sale_amount || 0), tax: sum.tax + Number(item.tax_amount || 0), total: sum.total + Number(item.total_amount || 0) }), { cost: 0, sale: 0, tax: 0, total: 0 })
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
    <DialogHeader><DialogTitle>Cálculo para aseguradora · certificados</DialogTitle><DialogDescription>Cada certificado utiliza su factura y sus servicios asignados. El resumen suma los certificados; no aplica un nuevo mínimo al conjunto.</DialogDescription></DialogHeader>
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Certificado"><select className={fieldClassSm} value={selected} onChange={e => setSelected(e.target.value)}><option value="all">Resumen de todos los certificados</option>{items.map(item => <option key={item.id} value={item.id}>{item.description}</option>)}</select></FormField>
      <FormField label="Base para esta impresión" hint="Elegir aquí no cambia precios ni datos guardados. Confirma el criterio con la aseguradora."><select className={fieldClassSm} value={basis} onChange={e => setBasis(e.target.value as typeof basis)}><option value="">Usar criterio guardado por certificado</option><option value="cost">Factura + servicios a costo</option><option value="sale">Factura + servicios a venta</option></select></FormField>
    </div>
    {visible.map(item => {
      const c = readInsuranceCertificate(item.insurance_certificate), r = c ? calculateCertificate(c) : null
      const difference = r && (insuranceMoney(Number(item.cost_amount || 0)) !== r.costAmount || insuranceMoney(Number(item.sale_amount || 0)) !== r.saleAmount || insuranceMoney(Number(item.tax_amount || 0)) !== r.taxAmount)
      return <section key={item.id} className="space-y-2 rounded-lg border p-3">
        <h3 className="font-semibold">{item.description}</h3>
        {c && r ? <>
          <p className="text-sm">Factura {c.invoiceReference} · BL {c.blReference || 'Pendiente'} · {c.containerCount || 'Sin asignar'} contenedores.</p>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Concepto</th><th className="p-2">Costo</th><th className="p-2">Venta</th></tr></thead><tbody>
            {[
              ['Factura / FOB', c.invoiceValue, c.invoiceValue],
              ['Servicios asignados', c.freightCost, c.freightSale],
              ['Subtotal', r.cost.subtotal, r.sale.subtotal],
              ['Adicionales 10%', r.cost.additionalExpenses, r.sale.additionalExpenses],
              ['Operacionales 10%', r.cost.operationalExpenses, r.sale.operationalExpenses],
              ['Valor asegurado', r.cost.insuredValue, r.sale.insuredValue],
              ['Prima final', r.costAmount, r.saleAmount],
            ].map(([label, cost, sale]) => <tr key={label} className="border-b"><td className="p-2">{label}</td><td className="p-2">{formatMoney(Number(cost))}</td><td className="p-2">{formatMoney(Number(sale))}</td></tr>)}
          </tbody></table></div>
          <p className="text-sm">Tasa costo {c.costRatePercent}%; tasa venta {c.saleRatePercent}%. ISV {formatMoney(r.taxAmount)}; total cliente {formatMoney(r.totalAmount)}.</p>
          {difference && <p role="alert" className="text-sm text-amber-700">Los importes guardados de este certificado difieren del cálculo. Revisa sus datos en Pricing antes de imprimir.</p>}
          <InsuranceCalculationDetails notes={certificateNotes(c)} />
        </> : <>
          <p className="text-sm text-amber-700">Este seguro histórico conserva sus importes. Completa sus datos por certificado en Pricing antes de generar una declaración; no se utiliza el FOB completo para cada línea.</p>
          <InsuranceCalculationDetails notes={item.notes} />
        </>}
        <p className="text-sm">Guardado: costo {formatMoney(Number(item.cost_amount || 0))}; venta {formatMoney(Number(item.sale_amount || 0))}; ISV {formatMoney(Number(item.tax_amount || 0))}; total {formatMoney(Number(item.total_amount || 0))}.</p>
      </section>
    })}
    <p className="text-sm font-semibold">Total seleccionado: costo {formatMoney(sums.cost)}; venta {formatMoney(sums.sale)}; ISV {formatMoney(sums.tax)}; total cliente {formatMoney(sums.total)}.</p>
    <div className="flex justify-end gap-2"><button type="button" className={fieldClassSm} onClick={() => onOpenChange(false)}>Cerrar</button><button type="button" className={primaryButtonClass} onClick={print}>Imprimir declaración / Guardar PDF</button></div>
  </DialogContent></Dialog>
}
