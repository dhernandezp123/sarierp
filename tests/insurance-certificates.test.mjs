import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'

const { calculateCertificate, certificateTotals, readInsuranceCertificate, allocateInsuranceFreight, activeInsuranceItems, certificateNotes } = loadTs('src/lib/insurance-certificates.ts')
const { insuranceDeclarationHtml } = loadTs('src/lib/insurance-declaration-report.ts')
const certificate = (overrides = {}) => ({ version: 1, invoiceReference: 'INV-2', blReference: 'BL-2', containerCount: 3,
  invoiceValue: 137035.77, freightCost: 25560, freightSale: 26250, costRatePercent: 0.28,
  saleRatePercent: 0.4, taxable: true, taxRatePercent: 15, includeAdditionalExpenses: true,
  includeOperationalExpenses: false, declarationBasis: 'unconfirmed', ...overrides })
const certificates = () => [certificate(), certificate({ invoiceReference: 'INV-3', blReference: 'BL-3', containerCount: 2, invoiceValue: 85420.6, freightCost: 17040, freightSale: 17500 })]
const line = c => {
  const r = calculateCertificate(c)
  return { id: c.invoiceReference, item_type: 'Seguro', quantity: 1, insurance_certificate: c,
    cost_amount: r.costAmount, sale_amount: r.saleAmount, tax_amount: r.taxAmount, total_amount: r.totalAmount }
}

test('3/2 containers reconcile cost, sale, ISV and total with a combined certificate', () => {
  assert.deepEqual(allocateInsuranceFreight(43750, [3, 2]), [26250, 17500])
  assert.deepEqual(allocateInsuranceFreight(42600, [3, 2]), [25560, 17040])
  const [a, b] = certificates().map(calculateCertificate)
  assert.deepEqual([a.costAmount, a.saleAmount, a.taxAmount, a.totalAmount], [500.79, 718.46, 107.77, 826.23])
  assert.deepEqual([b.costAmount, b.saleAmount, b.taxAmount, b.totalAmount], [315.58, 452.85, 67.93, 520.78])
  const total = certificateTotals(certificates())
  assert.deepEqual(total, { cost: 816.37, sale: 1171.31, tax: 175.70, total: 1347.01 })
  const combined = calculateCertificate(certificate({ invoiceValue: 222456.37, freightCost: 42600, freightSale: 43750 }))
  assert.deepEqual(total, { cost: combined.costAmount, sale: combined.saleAmount, tax: combined.taxAmount, total: combined.totalAmount })
  assert.match(certificateNotes(certificates()[0]), /179,614.35/)
  assert.match(certificateNotes(certificates()[0]), /718.46/)
})

test('minimum applies separately to each certificate, and explicit ISV off remains off', () => {
  const low = certificate({ invoiceValue: 1000, freightCost: 0, freightSale: 0, taxable: false })
  assert.deepEqual(certificateTotals([low, { ...low, invoiceReference: 'OTHER' }]), { cost: 150, sale: 150, tax: 0, total: 150 })
  assert.equal(calculateCertificate({ ...low, invoiceValue: 2000 }).saleAmount, 75)
})

test('allocation preserves every cent without invoice-value weighting', () => {
  assert.deepEqual(allocateInsuranceFreight(100, [1, 1, 1]), [33.33, 33.33, 33.34])
  assert.throws(() => allocateInsuranceFreight(100, [3, 0]))
  assert.throws(() => allocateInsuranceFreight(100, [1.5, 2]))
})

test('legacy prose is not parsed into certificate inputs and malformed snapshots are rejected', () => {
  assert.equal(readInsuranceCertificate('Factura: INV-2'), null)
  for (const changes of [{ invoiceValue: -1 }, { costRatePercent: 0 }, { freightCost: Infinity }, { containerCount: 1.5 }, { taxable: 'false' }, { declarationBasis: null }, { invoiceReference: '' }]) {
    assert.equal(readInsuranceCertificate(certificate(changes)), null)
  }
  assert.deepEqual(activeInsuranceItems([{ id: 'one', item_type: 'Seguro' }, { id: 'deleted', item_type: 'Seguro', deleted_at: 'date' }, { id: 'freight', item_type: 'Flete' }]).map(i => i.id), ['one'])
})

test('insurer declaration requires explicit basis and uses each invoice only once', () => {
  const items = certificates().map(line)
  assert.throws(() => insuranceDeclarationHtml('QUOTE', items), /Confirma/)
  assert.throws(() => insuranceDeclarationHtml('QUOTE', [{ id: 'old', notes: 'historic' }], 'cost'), /históricos/)
  const html = insuranceDeclarationHtml('QUOTE', items, 'cost')
  assert.match(html, /178,855.35/)
  assert.match(html, /112,706.66/)
  assert.match(html, /291,562.01/)
  assert.doesNotMatch(html, /718.46|452.85|1,171.31|292,827.01/)
  assert.equal((html.match(/<h2>Factura /g) || []).length, 2)
  const saleHtml = insuranceDeclarationHtml('QUOTE', items, 'sale')
  assert.match(saleHtml, /179,614.35/)
  assert.match(saleHtml, /113,212.66/)
  assert.match(saleHtml, /292,827.01/)
})

test('printing rejects mismatched saved amounts and escapes invoice and quotation references', () => {
  const c = certificate({ invoiceReference: '<script>bad</script>', declarationBasis: 'cost' })
  const item = line(c)
  assert.throws(() => insuranceDeclarationHtml('QUOTE', [{ ...item, sale_amount: 1171.31 }]), /no coincide/)
  const html = insuranceDeclarationHtml('<img onerror="bad">', [item])
  assert.doesNotMatch(html, /<script>|<img/)
  assert.match(html, /&lt;script&gt;/)
})
