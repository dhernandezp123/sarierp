import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'
const { catalogErrorMessage, parseSortOrder } = loadTs('src/lib/catalog-errors.ts')

test('errores de catálogo se traducen sin exponer textos técnicos', () => {
  assert.equal(catalogErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "x"' }, { duplicate: 'Ya existe MSC.' }), 'Ya existe MSC.')
  assert.equal(catalogErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }), 'No tienes permiso para modificar este catálogo.')
  assert.equal(catalogErrorMessage({ code: '', message: 'permission denied for table ports' }), 'No tienes permiso para modificar este catálogo.')
  assert.match(catalogErrorMessage({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }), /No se encontró/)
  assert.equal(catalogErrorMessage({ code: 'P0001', message: 'Selecciona una naviera marítima activa' }), 'Selecciona una naviera marítima activa')
  assert.equal(catalogErrorMessage({ code: 'XX000', message: 'internal error' }, { fallback: 'No se pudo.' }), 'No se pudo.')
})

test('orden vacío o inválido usa 100 y conserva cero', () => {
  assert.equal(parseSortOrder(''), 100)
  assert.equal(parseSortOrder('  '), 100)
  assert.equal(parseSortOrder('0'), 0)
  assert.equal(parseSortOrder(15), 15)
  assert.equal(parseSortOrder('7.9'), 7)
  assert.equal(parseSortOrder('-3'), 100)
  assert.equal(parseSortOrder('abc'), 100)
})
