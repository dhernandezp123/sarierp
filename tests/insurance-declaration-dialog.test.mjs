import test from 'node:test'
import assert from 'node:assert/strict'
import { mountPage } from './page-harness.mjs'

test('legacy single insurance prints the explicitly selected cost or sale declaration base', async () => {
  const errors = [], elements = new Map()
  const element = () => ({ textContent: '', style: {}, appendChild() {} })
  const oldWindow = globalThis.window
  let opened = 0
  globalThis.window = { open() { opened++; return { document: { open() {}, write() {}, close() {}, createElement: element, getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id) } }, focus() {}, print() {} } }, setTimeout(fn) { fn() } }
  const page = mountPage('src/components/quotations/InsuranceCalculationDialog.tsx', {
    sonner: { toast: { error: message => errors.push(message) } },
  }, { exported: 'InsuranceCalculationDialog', expand: type => type.name === 'SingleInsuranceCalculationDialog', props: {
    open: true, onOpenChange() {}, quotation: { id: 'quote', commercial_value: 100000, clientes: { seguro_porcentaje: 0.4 } },
    pricingItems: [{ id: 'freight', description: 'Ocean Freight', item_type: 'Flete', quantity: 1, cost_amount: 1000, sale_amount: 2000 }],
  } })
  try {
    await page.ready()
    page.button('Imprimir / Guardar PDF').props.onClick()
    assert.equal(opened, 0)
    assert.match(errors[0], /Confirma/)
    page.find(node => node.type === 'select').props.onChange({ target: { value: 'cost' } }); page.render()
    page.button('Imprimir / Guardar PDF').props.onClick()
    assert.equal(elements.get('insured').textContent, 'USD 111,100.00')
    assert.equal(elements.get('freight').textContent, 'USD 1,000.00')
    page.find(node => node.type === 'select').props.onChange({ target: { value: 'sale' } }); page.render()
    page.button('Imprimir / Guardar PDF').props.onClick()
    assert.equal(elements.get('insured').textContent, 'USD 112,200.00')
    assert.equal(elements.get('freight').textContent, 'USD 2,000.00')
  } finally { page.cleanup(); globalThis.window = oldWindow }
})

test('multiple historical insurances route to the per-certificate report, never the single-line comparator', async () => {
  const page = mountPage('src/components/quotations/InsuranceCalculationDialog.tsx', {
    './MultiInsuranceCalculationDialog': { MultiInsuranceCalculationDialog: 'MultiInsurance' },
  }, { exported: 'InsuranceCalculationDialog', props: {
    open: true, onOpenChange() {}, quotation: { id: 'quote', commercial_value: 222456.37 },
    pricingItems: [{ id: 'one', item_type: 'Seguro', sale_amount: 718.46 }, { id: 'two', item_type: 'Seguro', sale_amount: 452.85 }],
  } })
  try {
    await page.ready()
    assert.equal(page.find(node => node.type === 'MultiInsurance').props.items.length, 2)
    assert.doesNotMatch(page.text(), /no coincide con esta base/)
  } finally { page.cleanup() }
})
