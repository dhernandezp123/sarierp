import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'
const { getPricingCurrencies, validateAgentQuoteDraft, validatePricingCompleteness } = loadTs('src/lib/pricing-validation.ts')
const { findMiamiFreightItem } = loadTs('src/lib/miami-pricing-items.ts')

test('monedas de pricing: sin moneda cuenta como USD y se detecta la mezcla', () => {
  assert.deepEqual(getPricingCurrencies([{ currency: 'USD' }, {}, { currency: 'usd ' }]), ['USD'])
  assert.deepEqual(getPricingCurrencies([{ currency: 'USD' }, { currency: 'HNL' }]), ['HNL', 'USD'])
})

test('aprobación bloquea líneas con monedas mezcladas', () => {
  const base = {
    selectedQuote: { service_product: 'miami_lcl' },
    selectedAgentQuote: null,
  }
  const ok = validatePricingCompleteness({ ...base, pricingItems: [{ sale_amount: 100, cost_amount: 50, quantity: 1, currency: 'USD' }] })
  assert.equal(ok.errors.some((e) => /monedas/.test(e)), false)
  const mixed = validatePricingCompleteness({ ...base, pricingItems: [
    { sale_amount: 100, cost_amount: 50, quantity: 1, currency: 'USD' },
    { sale_amount: 2000, cost_amount: 2000, quantity: 2, currency: 'HNL' },
  ] })
  assert.equal(mixed.isValid, false)
  assert.ok(mixed.errors.some((e) => /HNL, USD/.test(e)))
})

test('borrador de tarifa exige agente y flete mayor a cero por contenedor', () => {
  assert.deepEqual(validateAgentQuoteDraft({ agentId: 'a1', totalFreight: 1500 }), [])
  assert.deepEqual(validateAgentQuoteDraft({ agentName: 'Agente', totalFreight: 1500 }), [])
  assert.match(validateAgentQuoteDraft({ agentName: '  ', totalFreight: 1500 })[0], /agente/)
  assert.match(validateAgentQuoteDraft({ agentId: 'a1', totalFreight: 0 })[0], /mayor a cero/)
  const lines = validateAgentQuoteDraft({ agentId: 'a1', totalFreight: 1000, containerLines: [
    { name: '20GP', cost: '1000' }, { name: '40HC', cost: '' },
  ] })
  assert.deepEqual(lines, ['Ingresa el costo por contenedor de: 40HC.'])
})

test('línea de flete Miami se encuentra por rate_code y por descripción solo si no tiene código', () => {
  const items = [
    { id: 'x', rate_code: 'other', description: 'Flete Miami LCL' },
    { id: 'a', rate_code: 'miami_lcl_freight', description: 'Flete renombrado' },
  ]
  assert.equal(findMiamiFreightItem(items, 'miami_lcl')?.id, 'a')
  assert.equal(findMiamiFreightItem([{ id: 'l', rate_code: null, description: 'Flete Miami LCL' }], 'miami_lcl')?.id, 'l')
  assert.equal(findMiamiFreightItem(items.slice(0, 1), 'miami_lcl'), null)
  assert.equal(findMiamiFreightItem([{ id: 'r', rate_code: 'miami_air_freight' }], 'miami_air')?.id, 'r')
})
