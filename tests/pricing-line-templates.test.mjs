import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import loadTs from './load-ts.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const t = loadTs('src/lib/pricing-line-templates.ts')

const line = (overrides = {}) => ({
  item_type: 'Destino', description: 'Redestino (por BL)', supplier: 'Arteaga', cost_amount: 195, sale_amount: 200,
  taxable: false, quantity_mode: 'fixed', quantity: 1, notes: null, ...overrides,
})
const friopartes = {
  id: 't1', cliente_id: 'c1', name: 'FCL Friopartes', quote_type: 'FCL', currency: 'USD', is_active: true,
  lines: [
    line(),
    line({ description: 'Marchamo adicional', cost_amount: 23, sale_amount: 35, quantity_mode: 'per_container' }),
    line({ description: 'Entrega local chasis 2 ejes', supplier: 'K. Lopez', cost_amount: 500, sale_amount: 550, taxable: true, quantity_mode: 'per_container' }),
  ],
}

test('solo muestra plantillas del cliente o generales de la misma modalidad, las del cliente primero', () => {
  const templates = [
    { ...friopartes, id: 'general', cliente_id: null, name: 'A general', quote_type: null },
    friopartes,
    { ...friopartes, id: 'otro', cliente_id: 'c2' },
    { ...friopartes, id: 'lcl', quote_type: 'LCL' },
    { ...friopartes, id: 'inactiva', is_active: false },
  ]
  assert.deepEqual(t.templatesForQuotation(templates, { cliente_id: 'c1', quote_type: 'fcl' }).map(x => x.id), ['t1', 'general'])
  assert.deepEqual(t.templatesForQuotation(templates, { cliente_id: null, quote_type: 'FCL' }).map(x => x.id), ['general'])
})

test('la cantidad por contenedor sale de los contenedores y las líneas existentes se desmarcan', () => {
  const preview = t.buildTemplatePreview(friopartes, {
    containers: [{ quantity: 2 }, { quantity: 1 }],
    existingItems: [{ description: '  REDESTINO  (por bl) ' }],
  })
  assert.equal(preview.units, 3)
  assert.equal(preview.missingContainers, false)
  assert.deepEqual(preview.lines.map(l => [l.quantity, l.selected, l.duplicate]), [['1', false, true], ['3', true, false], ['3', true, false]])
  const empty = t.buildTemplatePreview(friopartes, { containers: [] })
  assert.equal(empty.missingContainers, true)
  assert.equal(empty.lines[1].quantity, '1')
})

test('las filas calculan ISV sobre venta x cantidad y respetan las líneas sin ISV', () => {
  const { lines } = t.buildTemplatePreview(friopartes, { containers: [{ quantity: 2 }] })
  const rows = t.buildPricingItemRows(lines, { quotationId: 'q1', currency: 'usd', taxRate: 15, createdBy: 'u1' })
  assert.equal(rows.length, 3)
  const [redestino, marchamo, entrega] = rows
  assert.deepEqual([redestino.taxable, redestino.tax_rate, redestino.tax_amount, redestino.total_amount], [false, 0, 0, 200])
  assert.deepEqual([marchamo.quantity, marchamo.total_amount, marchamo.cost_amount], [2, 70, 23])
  assert.deepEqual([entrega.tax_rate, entrega.tax_amount, entrega.total_amount, entrega.currency], [15, 165, 1265, 'USD'])
  assert.equal(entrega.supplier, 'K. Lopez')
  assert.equal(redestino.notes, null)
})

test('la vista previa exige una línea, la misma moneda y montos válidos', () => {
  const { lines } = t.buildTemplatePreview(friopartes, {})
  assert.match(t.validatePreview(lines.map(l => ({ ...l, selected: false })), { currency: 'USD' }), /al menos una/)
  assert.match(t.validatePreview(lines, { currency: 'USD', existingItems: [{ currency: 'HNL', description: 'x' }] }), /HNL.*USD/)
  assert.match(t.validatePreview([{ ...lines[0], quantity: '0' }], { currency: 'USD' }), /cantidad/)
  assert.match(t.validatePreview([{ ...lines[0], sale_amount: '' }], { currency: 'USD' }), /venta/)
  assert.equal(t.validatePreview(lines, { currency: 'USD', existingItems: [{ currency: 'usd', description: 'x' }] }), null)
})

test('al guardar desde una cotización se omiten flete, seguro y DTHC', () => {
  const drafts = t.draftsFromPricingItems([
    { item_type: 'Flete', description: 'Ocean Freight Contenedor 40HC', cost_amount: 6815, sale_amount: 6815, quantity: 1 },
    { item_type: 'Destino', description: 'DTHC Contenedor 40HC', supplier: 'HPL', cost_amount: 535, sale_amount: 535, quantity: 1 },
    { item_type: 'Seguro', description: 'Seguro de carga', cost_amount: 100, sale_amount: 144, quantity: 1, taxable: true },
    { item_type: 'Destino', description: 'Marchamo adicional', supplier: 'Arteaga', cost_amount: 23, sale_amount: 35, quantity: 2 },
    { item_type: 'Raro', description: 'Otro cargo', cost_amount: null, sale_amount: '10', quantity: 0 },
  ])
  assert.deepEqual(drafts.map(d => d.selected), [false, false, false, true, true])
  assert.deepEqual([drafts[3].quantity, drafts[3].cost_amount, drafts[3].supplier], ['2', '23', 'Arteaga'])
  assert.deepEqual([drafts[4].item_type, drafts[4].quantity, drafts[4].cost_amount], ['Otro', '1', '0'])
})

test('la plantilla valida nombre, líneas y descripciones repetidas', () => {
  const lines = friopartes.lines.map(t.lineToDraft)
  const draft = { name: 'FCL Friopartes', forClient: true, quoteType: 'FCL', currency: 'USD', lines }
  assert.equal(t.validateTemplateDraft(draft), null)
  assert.match(t.validateTemplateDraft({ ...draft, name: ' ' }), /nombre/)
  assert.match(t.validateTemplateDraft({ ...draft, lines: [] }), /al menos una/)
  assert.match(t.validateTemplateDraft({ ...draft, lines: [...lines, { ...lines[0], key: 'x', description: 'redestino (POR BL)' }] }), /repetida/)
  assert.match(t.validateTemplateDraft({ ...draft, lines: [{ ...lines[0], cost_amount: '-1' }] }), /costo/)
  assert.deepEqual(t.templateLinesFromDrafts(lines), friopartes.lines)
})

test('la lista de tipos coincide con la validación SQL', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261208120000_pricing_line_templates.sql'), 'utf8')
  const list = sql.match(/line->>'item_type' in \(([^)]*)\)/)[1]
  assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map(m => m[1]), [...t.PRICING_ITEM_TYPES])
})
