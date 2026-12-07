import test from 'node:test'
import assert from 'node:assert/strict'
import { mountPage } from './page-harness.mjs'

async function openDraft({ rejectSave = false, role = 'Ventas', customs = false } = {}) {
  const writes = [], destinations = []
  const quote = {
    id: 'quote', quotation_number: 'Q-1', status: 'Borrador', status_revision: 4,
    cliente_id: 'client', commodity: 'Repuestos', service_product: 'other_origin_fcl',
    tipo_transporte: 'Marítima', quote_type: 'FCL', dangerous_goods: false,
    ...(customs && { service_product: 'customs_only', tipo_transporte: 'Aduanas', quote_type: 'Aduanas',
      puerto_destino: 'Aduana de prueba', valid_until: '2099-12-31' }),
  }
  const data = {
    quotations: [quote], clientes: [{ id: 'client', nombre: 'Cliente de prueba' }],
    quotation_containers: [{ container_type_id: 't', container_type_name: '40HC', quantity: 1 }],
    pricing_items: customs ? [{ rate_code: 'customs_service', description: 'Honorarios', cost_amount: 10, sale_amount: 100 }] : [],
  }
  function from(table) {
    let single = false
    const query = new Proxy({}, {
      get(_, key) {
        if (key === 'then') return (resolve, reject) => {
          const rows = data[table] || []
          return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject)
        }
        return () => { if (key === 'single' || key === 'maybeSingle') single = true; return query }
      },
    })
    return query
  }
  const supabase = { from, rpc: async (name, args) => {
    assert.equal(name, 'save_quotation_edit')
    writes.push(args)
    return { error: rejectSave ? { message: 'Error de prueba' } : null }
  } }
  const page = mountPage('src/app/(protected)/quotations/[id]/edit/page.tsx', {
    'next/navigation': {
      useRouter: () => ({ push: href => destinations.push(href) }),
      useParams: () => ({ id: 'quote' }),
      useSearchParams: () => new URLSearchParams({ returnTo: '/historico?search=ACME&page=2' }),
    },
    '../../../../../lib/supabase/client': { supabase },
    '../../../../../hooks/useUser': { useUser: () => ({ profile: { id: 'user', rol: role }, loading: false }) },
    '@/src/hooks/useMiamiQuotation': { useMiamiQuotation: () => ({ isMiamiFlow: false }) },
    '@/src/components/clientes/ClientProfilePreview': { ClientProfilePreview: 'ClientProfilePreview' },
    '@/src/components/clientes/NewClientDialog': { __esModule: true, default: 'NewClientDialog' },
    '@/src/components/quotations/MiamiQuotationSection': { MiamiQuotationSection: 'MiamiQuotationSection' },
    '@/src/lib/activity-logger': { createActivityLog: async () => ({ ok: true }) },
    '@/src/lib/notifications': { createNotification: async () => ({ error: null }) },
    '@/src/components/ui/UnsavedChangesGuard': { UnsavedChangesGuard: 'Guard', markFormSaved() {} },
  })
  await page.ready()
  return { page, writes, destinations }
}

for (const [label, advance] of [['Guardar borrador', false], ['Guardar y enviar a Pricing', true]]) {
  test(label + ' persiste una sola vez con la acción elegida y regresa al detalle con contexto', async () => {
    const { page, writes, destinations } = await openDraft()
    try {
      page.button(label).props.onClick()
      await page.tick()
      page.render()
      assert.equal(writes.length, 1)
      assert.equal(writes[0].p_send_to_pricing, advance)
      assert.equal(writes[0].p_expected_revision, 4)
      assert.equal(destinations.length, 1)
      const destination = new URL(destinations[0], 'https://example.test')
      assert.equal(destination.pathname, '/quotations/quote')
      const list = new URL(destination.searchParams.get('returnTo'), destination)
      assert.equal(list.pathname, '/historico')
      assert.equal(list.searchParams.get('page'), '2')
      assert.equal(list.searchParams.get('search'), 'ACME')
    } finally { page.cleanup() }
  })
}

test('un guardado rechazado conserva el borrador abierto y permite reintentar', async () => {
  const { page, writes, destinations } = await openDraft({ rejectSave: true })
  try {
    page.button('Guardar borrador').props.onClick()
    await page.tick()
    page.render()
    assert.equal(writes.length, 1)
    assert.deepEqual(destinations, [])
    assert.equal(page.button('Guardar borrador').props.disabled, false)
  } finally { page.cleanup() }
})

test('la aprobación de Aduanas envía los honorarios y el producto en una sola operación', async () => {
  const { page, writes, destinations } = await openDraft({ customs: true })
  try {
    assert.equal(page.button('Guardar y enviar a Pricing'), undefined)
    page.button('Aprobar cotización de aduanas').props.onClick()
    await page.tick()
    assert.equal(writes.length, 1)
    assert.equal(writes[0].p_quotation_data.service_product, 'customs_only')
    assert.equal(writes[0].p_pricing_items[0].rate_code, 'customs_service')
    assert.equal(writes[0].p_send_to_pricing, true)
    assert.equal(destinations.length, 1)
  } finally { page.cleanup() }
})

test('Operaciones puede guardar el borrador sin ordenar el envío a Pricing', async () => {
  const { page } = await openDraft({ role: 'Operaciones' })
  try {
    assert.ok(page.button('Guardar borrador'))
    assert.equal(page.button('Guardar y enviar a Pricing'), undefined)
  } finally { page.cleanup() }
})
