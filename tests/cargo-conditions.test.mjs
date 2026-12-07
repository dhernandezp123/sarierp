import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'

const c = loadTs('src/lib/cargo-conditions.ts')
const { getCargoSignature } = loadTs('src/lib/quotation-edit.ts')
const { createEmptyCargoLine } = loadTs('src/lib/quotation-cargo.ts')

test('los números UN se normalizan, deduplican y validan', () => {
  assert.deepEqual(c.normalizeUnNumbers('un1263, UN 1993 1263'), { value: 'UN1263; UN1993', error: null })
  assert.deepEqual(c.normalizeUnNumbers('1866'), { value: 'UN1866', error: null })
  assert.deepEqual(c.normalizeUnNumbers('  '), { value: null, error: null })
  assert.match(c.normalizeUnNumbers('UN12').error, /UN12/)
  assert.match(c.normalizeUnNumbers('UN1263; abc').error, /ABC/)
})

test('"Por confirmar" no equivale a "No"', () => {
  assert.equal(c.fromTriState(''), null)
  assert.equal(c.fromTriState('no'), false)
  assert.equal(c.fromTriState('yes'), true)
  assert.equal(c.toTriState(null), '')
  assert.equal(c.toTriState(false), 'no')
})

test('el payload solo envía detalles IMO si la carga es peligrosa y la fecha vacía como null', () => {
  const form = { cargo_ready_date: '', dangerous_goods: 'no', dg_un_numbers: 'UN1866', dg_imo_class: '3', dg_packing_group: 'II' }
  assert.deepEqual(c.cargoConditionsPayload(form), {
    cargo_ready_date: null, dangerous_goods: false, dg_un_numbers: null, dg_imo_class: null, dg_packing_group: null,
  })
  assert.deepEqual(c.cargoConditionsPayload({ ...form, cargo_ready_date: '2026-12-20', dangerous_goods: 'yes', dg_un_numbers: 'un1866', dg_packing_group: '' }), {
    cargo_ready_date: '2026-12-20', dangerous_goods: true, dg_un_numbers: 'UN1866', dg_imo_class: '3', dg_packing_group: null,
  })
})

test('al duplicar se copia la mercancía peligrosa pero no la fecha de carga lista', () => {
  const record = { cargo_ready_date: '2026-12-20', dangerous_goods: true, dg_un_numbers: 'UN1866', dg_imo_class: '3', dg_packing_group: null }
  assert.equal(c.cargoConditionsFromRecord(record).cargo_ready_date, '2026-12-20')
  const copy = c.cargoConditionsFromRecord(record, { includeReadyDate: false })
  assert.equal(copy.cargo_ready_date, '')
  assert.equal(copy.dangerous_goods, 'yes')
  assert.equal(copy.dg_un_numbers, 'UN1866')
})

test('descripciones para pantallas internas', () => {
  assert.equal(c.describeDangerousGoods({}), 'Por confirmar')
  assert.equal(c.describeDangerousGoods({ dangerous_goods: false }), 'No')
  assert.equal(c.describeDangerousGoods({ dangerous_goods: true, dg_un_numbers: 'UN1866', dg_imo_class: '3', dg_packing_group: 'III' }), 'Sí · UN1866 · Clase 3 · Grupo III')
  assert.equal(c.describeDangerousGoods({ dangerous_goods: true }), 'Sí · UN por confirmar · Clase por confirmar')
  assert.equal(c.describeTriState(false, 'No apilable'), 'No apilable')
  assert.equal(c.describeTriState(undefined), 'Por confirmar')
})

test('cambiar solo "apilable" cuenta como cambio de carga en la edición', () => {
  const line = { ...createEmptyCargoLine(), id: 'l1' }
  assert.equal(line.stackable, null)
  assert.notEqual(getCargoSignature('LCL', [], [line]), getCargoSignature('LCL', [], [{ ...line, stackable: false }]))
})
