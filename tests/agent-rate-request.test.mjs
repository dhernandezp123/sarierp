import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import loadTs from './load-ts.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const lib = loadTs('src/lib/agent-rate-request.ts')
const templates = loadTs('src/lib/email-templates.ts')
const { DEFAULT_EMAIL_TEMPLATES: D, AGENT_EMAIL_TEMPLATE_KEYS: K } = templates
const build = (quote, containers, cargo, language = 'es', signature) =>
  lib.buildAgentRateRequest(D[K[language]], quote, containers, cargo, language, signature)

const secrets = { pricing_notes: 'SECRET INTERNAL', client_notes: 'SECRET COMMERCIAL', target_rate: 'SECRET PRICE', cliente_id: 'SECRET CLIENT', container_type: 'LEGACY', container_qty: 99 }
const fcl = { ...secrets, quote_type: 'FCL', trade_direction: 'import', quotation_number: 'Q-123', origen: 'Shanghai', destino: 'Puerto Cortés', puerto_origen: 'Shanghai', puerto_destino: 'Puerto Cortés', commodity: 'Machinery', incoterm: 'FOB', peso_kg: 18000 }
const containers = [{ quantity: 2, container_type_name: '40HC' }, { quantity: 1, container_type_name: '20GP' }]

test('FCL usa contenedores canónicos, plantilla del ERP y excluye datos internos y comerciales', () => {
  for (const language of ['es', 'en']) {
    const result = build(fcl, containers, [], language)
    assert.match(result.body, /2 x 40HC; 1 x 20GP/)
    assert.match(result.subject, /FCL \| Shanghai → Puerto Cortés \| Ref\. Q-123/)
    assert.doesNotMatch(JSON.stringify(result), /SECRET|LEGACY|99|\{\{/)
    assert.match(result.body, /18,000 kg/)
  }
})

test('importación EXW exige la dirección de recolección y nunca envía la dirección del cliente', () => {
  const quote = { ...fcl, incoterm: 'EXW', pickup_address: '', delivery_address: 'Bodega del cliente, SPS' }
  const result = build(quote, containers, [])
  assert.match(result.body, /Dirección de recolección: \[Por confirmar\]/)
  assert.doesNotMatch(result.body, /Bodega del cliente|Dirección de entrega/)
  assert.match(result.body, /Recolección en la dirección del proveedor/)
  assert.match(result.body, /Despacho de exportación en origen/)
  const withPickup = build({ ...quote, pickup_address: 'Factory 8, Ningbo' }, containers, [], 'en')
  assert.match(withPickup.body, /Pickup address: Factory 8, Ningbo/)
})

test('el alcance cambia con el Incoterm y la operación', () => {
  const fob = build(fcl, containers, []).body
  assert.match(fob, /- Flete marítimo internacional puerto a puerto/)
  assert.doesNotMatch(fob, /Recolección|Dirección de recolección|Despacho/)
  const cif = build({ ...fcl, incoterm: 'CIF', pickup_address: 'Factory 8' }, containers, []).body
  assert.match(cif, /prepagado por el embarcador/)
  assert.doesNotMatch(cif, /Factory 8/)
  const ddp = build({ ...fcl, trade_direction: 'export', incoterm: 'DDP', delivery_address: '500 Main St, Miami', pickup_address: 'Planta del cliente, SPS' }, containers, [], 'en').body
  assert.match(ddp, /Delivery address: 500 Main St, Miami/)
  assert.match(ddp, /Import customs clearance at destination/)
  assert.match(ddp, /Import duties and taxes/)
  assert.doesNotMatch(ddp, /Planta del cliente/)
  const dapMissing = build({ ...fcl, trade_direction: 'export', incoterm: 'DAP' }, containers, []).body
  assert.match(dapMissing, /Dirección de entrega: \[Por confirmar\]/)
  assert.match(dapMissing, /sin despacho de importación/)
  const noIncoterm = build({ ...fcl, incoterm: '', pickup_address: 'Factory 8' }, containers, []).body
  assert.match(noIncoterm, /Incoterm: \[Por confirmar\]/)
  assert.doesNotMatch(noIncoterm, /Factory 8/)
})

test('LCL convierte a kg, formatea números y totaliza sin ruido de punto flotante', () => {
  const result = build({ ...fcl, quote_type: 'LCL', peso_kg: null, volumen_cbm: 0.30000000000000004 }, [], [
    { quantity: 2, package_type: 'Caja', length: 50, width: 50, height: 60, dimension_unit: 'cm', weight_lbs: 12 * 2.20462, cbm: 0.30000000000000004 },
    { quantity: 1, package_type: 'Pallet', length: 0, width: 0, height: 0, dimension_unit: 'cm', weight_lbs: 0, cbm: 1.25 },
  ], 'en')
  assert.match(result.body, /- 2 x Caja · 50 x 50 x 60 cm · 12\.00 kg each · 0\.30 m³/)
  assert.match(result.body, /- 1 x Pallet · 1\.25 m³/)
  assert.match(result.body, /Total gross weight: 24 kg/)
  assert.match(result.body, /Total volume: 0\.30 m³/)
  assert.match(result.body, /Stackable: \[To be confirmed\]/)
  assert.doesNotMatch(result.body, /0000000|lb\b|Containers:/)
})

test('los vacíos guardados como 0 quedan por confirmar y los datos que el ERP no registra también', () => {
  const body = build({ quote_type: 'FCL', peso_kg: 0, gross_weight: 0 }, [], []).body
  assert.match(body, /Contenedores: \[Por confirmar\]/)
  assert.match(body, /Peso bruto total: \[Por confirmar\]/)
  assert.match(body, /Carga peligrosa \(IMO\/UN\): \[Por confirmar\]/)
  assert.match(body, /Fecha de carga lista: \[Por confirmar\]/)
  assert.match(body, /Operación: \[Por confirmar\]/)
  assert.doesNotMatch(body, /: 0\b|Apilable|Volumen total|Naviera preferida/)
  assert.match(build({ quote_type: 'LCL', cantidad_bultos: 0 }, [], [], 'es').body, /Bultos: \[Por confirmar\]/)
  assert.throws(() => build({ quote_type: 'FTL' }, [], []), /LCL o FCL/)
})

test('usa las condiciones registradas: fecha DD/MM/YYYY, carga peligrosa y apilable por línea', () => {
  const lcl = { ...fcl, quote_type: 'LCL', cargo_ready_date: '2026-12-20', dangerous_goods: true, dg_un_numbers: 'UN1866', dg_imo_class: '3', dg_packing_group: 'III' }
  const cargo = [
    { quantity: 2, package_type: 'Pallet', length: 1, width: 1, height: 1, dimension_unit: 'm', weight_lbs: 0, cbm: 2, stackable: false },
    { quantity: 1, package_type: 'Caja', length: 0, width: 0, height: 0, dimension_unit: 'm', weight_lbs: 0, cbm: 0.5, stackable: null },
  ]
  const es = build(lcl, [], cargo).body
  assert.match(es, /Fecha de carga lista: 20\/12\/2026/)
  assert.match(es, /Carga peligrosa \(IMO\/UN\): Sí: UN1866, clase 3, grupo de embalaje III/)
  assert.match(es, /- 2 x Pallet · 1 x 1 x 1 m · 2\.00 m³ · No apilable/)
  assert.match(es, /Apilable: No: línea\(s\) 1; \[Por confirmar\]: línea\(s\) 2/)
  assert.match(es, /- Carga peligrosa: confirmar aceptación de la naviera y recargos IMO\/DG/)
  const en = build({ ...lcl, dangerous_goods: false }, [], cargo.map(line => ({ ...line, stackable: true })), 'en').body
  assert.match(en, /Dangerous goods \(IMO\/UN\): No/)
  assert.match(en, /Stackable: Yes/)
  assert.doesNotMatch(en, /IMO\/DG surcharges|Non-stackable/)
  assert.match(build({ ...lcl, dangerous_goods: true, dg_un_numbers: null, dg_imo_class: null, dg_packing_group: null }, [], cargo, 'en').body,
    /Dangerous goods \(IMO\/UN\): Yes: \[To be confirmed\], class \[To be confirmed\]\n/)
  assert.match(build({ ...lcl }, [], cargo.map(line => ({ ...line, stackable: undefined }))).body, /Apilable: \[Por confirmar\]/)
})

test('firma con usuario y empresa; sin datos la línea desaparece', () => {
  assert.match(build(fcl, containers, [], 'es', { userName: 'Ana Pérez', companyName: 'Sari Express' }).body, /Saludos cordiales,\nAna Pérez\nSari Express$/)
  assert.match(build(fcl, containers, [], 'en').body, /Best regards,$/)
})

test('una plantilla editada por Admin se respeta', () => {
  const edited = { asunto: 'Cotizar {{modalidad}}', cuerpo: 'Hola\n{{alcance}}\nNo usada: {{inexistente}}' }
  const result = lib.buildAgentRateRequest(edited, fcl, containers, [], 'es')
  assert.equal(result.subject, 'Cotizar FCL')
  assert.equal(result.body, 'Hola\n- Flete marítimo internacional puerto a puerto')
})

test('Miami y Aduanas no se cotizan con agentes', () => {
  assert.equal(lib.canRequestAgentRates({ quote_type: 'LCL', service_product: 'other_origin_lcl' }), true)
  assert.equal(lib.canRequestAgentRates({ quote_type: 'fcl', service_product: null }), true)
  assert.equal(lib.canRequestAgentRates({ quote_type: 'LCL', service_product: 'miami_lcl' }), false)
  assert.equal(lib.canRequestAgentRates({ quote_type: 'FTL', service_product: 'usa_ltl_ftl' }), false)
})

test('mailto: un agente en Para; varios en CCO con el usuario en Para', () => {
  const one = lib.buildAgentRateRequestMailto(['a@x.com'], 'yo@sari.com', 'S', 'B')
  assert.equal(one, 'mailto:a@x.com?subject=S&body=B')
  const many = lib.buildAgentRateRequestMailto(['a@x.com', 'b@y.com', 'a@x.com'], 'yo@sari.com', 'S', 'B')
  assert.equal(many, 'mailto:yo@sari.com?bcc=a%40x.com%2Cb%40y.com&subject=S&body=B')
  assert.equal(lib.buildAgentRateRequestMailto([], null, 'S', 'B'), 'mailto:?subject=S&body=B')
})

test('las plantillas de agente no aparecen en los correos al cliente', async () => {
  const rows = [
    { template_key: K.es, nombre: 'Agente', asunto: 'a', cuerpo: 'a' },
    { template_key: 'cotizacion_cliente', nombre: 'Cliente', asunto: 'c', cuerpo: 'c' },
  ]
  const chain = { select: () => chain, eq: () => chain, order: async () => ({ data: rows }) }
  const result = await templates.fetchActiveEmailTemplates({ from: () => chain })
  assert.deepEqual(result.map(r => r.template_key), ['cotizacion_cliente', 'seguimiento_cotizacion'])
})

test('la semilla SQL coincide con el respaldo del código', () => {
  // Git en Windows puede entregar el archivo con CRLF; el repositorio guarda LF.
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207130000_agent_rate_request_email_templates.sql'), 'utf8')
    .replace(/\r\n/g, '\n')
  const quoted = [...sql.matchAll(/\$tpl\$([\s\S]*?)\$tpl\$/g)].map(m => m[1])
  const expected = [K.es, K.en].flatMap(key => {
    const t = D[key]
    return [t.template_key, t.nombre, t.descripcion, t.asunto, t.cuerpo]
  })
  assert.deepEqual(quoted, expected)
})
