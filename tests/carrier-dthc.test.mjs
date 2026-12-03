import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'
const { dthcRateStatus, validateDthcForm, nextDthcValidity, dthcCoverage } = loadTs('src/lib/carrier-dthc.ts')

const rate = (over = {}) => ({ carrier_code: 'MSC', container_type_id: 'c40', port_id: null, valid_from: '2026-12-01', valid_until: '2027-03-31', active: true, ...over })
const today = '2026-12-03'

test('estado de vigencia distingue inactiva, vencida, próxima, por vencer y vigente', () => {
  assert.equal(dthcRateStatus(rate({ active: false }), today), 'inactiva')
  assert.equal(dthcRateStatus(rate({ valid_until: '2026-12-02' }), today), 'vencida')
  assert.equal(dthcRateStatus(rate({ valid_from: '2026-12-04' }), today), 'proxima')
  assert.equal(dthcRateStatus(rate({ valid_until: '2026-12-18' }), today), 'por_vencer')
  assert.equal(dthcRateStatus(rate({ valid_until: '2026-12-03' }), today), 'por_vencer')
  assert.equal(dthcRateStatus(rate({ valid_until: '2026-12-19' }), today), 'vigente')
})

test('validación devuelve errores por campo y acepta costo cero', () => {
  const ok = { carrier_code: 'MSC', container_type_id: 'c40', port_id: '', cost_amount: '0', currency: 'usd', tax_rate: '15', valid_from: '2026-12-01', valid_until: '2026-12-31', active: true }
  assert.deepEqual(validateDthcForm(ok), {})
  const bad = validateDthcForm({ ...ok, carrier_code: '', cost_amount: '-1', tax_rate: '101', currency: 'US', valid_until: '2026-11-30' })
  assert.deepEqual(Object.keys(bad).sort(), ['carrier_code', 'cost_amount', 'currency', 'tax_rate', 'valid_until'])
  assert.ok(validateDthcForm({ ...ok, cost_amount: ' ' }).cost_amount)
})

test('renovación propone la vigencia siguiente con la misma duración', () => {
  assert.deepEqual(nextDthcValidity('2026-12-01', '2026-12-31'), { valid_from: '2027-01-01', valid_until: '2027-01-31' })
  assert.deepEqual(nextDthcValidity('2027-02-01', '2027-02-28'), { valid_from: '2027-03-01', valid_until: '2027-03-28' })
})

test('cobertura prioriza tarifa general vigente y reconoce parcial por puerto', () => {
  assert.equal(dthcCoverage([], 'MSC', 'c40', today), 'sin_tarifa')
  assert.equal(dthcCoverage([rate()], 'MSC', 'c40', today), 'completa')
  assert.equal(dthcCoverage([rate({ valid_until: '2026-12-10' })], 'MSC', 'c40', today), 'por_vencer')
  assert.equal(dthcCoverage([rate({ valid_until: '2026-12-10' }), rate({ valid_from: '2026-12-02' })], 'MSC', 'c40', today), 'completa')
  assert.equal(dthcCoverage([rate({ port_id: 'hn-pcr' })], 'MSC', 'c40', today), 'parcial')
  assert.equal(dthcCoverage([rate({ active: false }), rate({ valid_from: '2027-01-01' })], 'MSC', 'c40', today), 'sin_tarifa')
  assert.equal(dthcCoverage([rate()], 'MSC', 'c20', today), 'sin_tarifa')
})
