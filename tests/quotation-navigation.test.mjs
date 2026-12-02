import test from 'node:test'
import assert from 'node:assert/strict'
import loadTs from './load-ts.mjs'
import { mountPage } from './page-harness.mjs'

const { isSidebarItemActive, sidebarGroupOrder } = loadTs('src/lib/sidebar-navigation.ts')
const { quotationListHref, quotationNavigation, quotationTransitionHint } = loadTs('src/lib/quotation-detail-ux.ts')
const { canAccessPath } = loadTs('src/lib/permissions.ts')

test('quotation details and editing select the list without also selecting activity or creation', () => {
  const links = ['/historico', '/historico/activity', '/quotations/new']
  for (const pathname of ['/historico', '/quotations/quote-1', '/quotations/quote-1/edit']) {
    assert.deepEqual(links.filter((href) => isSidebarItemActive(pathname, href)), ['/historico'])
  }
  assert.deepEqual(links.filter((href) => isSidebarItemActive('/historico/activity', href)), ['/historico/activity'])
  assert.deepEqual(links.filter((href) => isSidebarItemActive('/quotations/new', href)), ['/quotations/new'])
  assert.equal(isSidebarItemActive('/miami/inventario', '/miami', true), false)
  assert.equal(isSidebarItemActive('/reportstuff', '/reports'), false)
})

test('role ordering preserves all groups and does not expand route permissions', () => {
  for (const [role, first] of [['Admin', 'commercial'], ['Ventas', 'commercial'], ['Pricing', 'pricing'], ['Operaciones', 'operations'], ['Finanzas', 'finance'], ['Contabilidad', 'finance']]) {
    const groups = sidebarGroupOrder(role)
    assert.equal(groups[0], first)
    assert.equal(new Set(groups).size, 7)
    assert.ok(groups.includes('hr'))
  }
  assert.equal(canAccessPath('Finanzas', '/quotations/new'), false)
  assert.equal(canAccessPath('Ventas', '/pricing-comparison'), false)
  assert.equal(canAccessPath('Pricing', '/quotations/quote-1'), false)
  assert.equal(canAccessPath('Ventas', '/agents/agent-1'), true)
  assert.equal(canAccessPath('Operaciones', '/agents/agent-1'), true)
  assert.equal(canAccessPath('Contabilidad', '/agents'), false)
})

test('return to list preserves filters and rejects external or unrelated paths', () => {
  const valid = '/historico?status=Ganada&search=ACME+%26+Co&page=3&pageSize=50&from=2026-09-01&to=2026-09-14'
  const result = new URL(quotationListHref(valid), 'https://forwarders.app')
  assert.equal(result.searchParams.get('search'), 'ACME & Co')
  assert.equal(result.searchParams.get('page'), '3')
  assert.equal(result.searchParams.get('from'), '2026-09-01')
  assert.equal(
    quotationListHref('/ventas?work=urgent&workSearch=ACME&next=/admin'),
    '/ventas?work=urgent&workSearch=ACME'
  )
  for (const value of ['https://evil.example/historico', '//evil.example', '/historico/../admin', '/historico/activity', '/historico#bad', 'javascript:alert(1)', null]) assert.equal(quotationListHref(value), '/historico')
  assert.equal(quotationListHref('/historico?next=https://evil.example'), '/historico')
})

test('option prerequisites explain existing blocked transitions while legacy quotes remain usable', () => {
  assert.equal(quotationTransitionHint('Ganada', []), null)
  assert.equal(quotationTransitionHint('Enviada al Cliente', []), null)
  assert.match(quotationTransitionHint('Enviada al Cliente', [{ status: 'Borrador' }]), /Pricing/)
  assert.match(quotationTransitionHint('Ganada', [{ status: 'Ofrecida' }]), /elección/)
  assert.equal(quotationTransitionHint('Ganada', [{ status: 'Aceptada' }, { status: 'No seleccionada' }]), null)
  assert.equal(quotationTransitionHint('Perdida', [{ status: 'Ofrecida' }]), null)
})

test('editar y volver al detalle conserva el listado y sus filtros sin anidar returnTo', () => {
  const site = 'https://forwarders.app'
  for (const source of [
    '/historico?status=Ganada&from=2026-09-01&to=2026-09-14&search=ACME+%26+Co&page=3&pageSize=50',
    '/ventas?work=urgent&workSearch=Caf%C3%A9+%2B+mar',
  ]) {
    const detail = quotationNavigation('quote-7', source)
    const editUrl = new URL(detail.editHref, site)
    assert.equal(editUrl.pathname, '/quotations/quote-7/edit')
    const edit = quotationNavigation('quote-7', editUrl.searchParams.get('returnTo'))
    const detailUrl = new URL(edit.detailHref, site)
    assert.equal(detailUrl.pathname, '/quotations/quote-7')
    assert.equal(detailUrl.searchParams.get('returnTo'), source)
    assert.equal(quotationNavigation('quote-7', detailUrl.searchParams.get('returnTo')).listHref, source)
  }
  for (const source of [null, 'https://example.org', '/dashboard']) {
    assert.deepEqual(quotationNavigation('quote-7', source), {
      listHref: '/historico', detailHref: '/quotations/quote-7', editHref: '/quotations/quote-7/edit',
    })
  }
})

test('Histórico muestra la última página disponible si al guardar desapareció la página de origen', async () => {
  const rows = Array.from({length: 26}, (_, i) => ({
    id: 'acme-' + i, quotation_number: 'ACME-' + i, status: 'Borrador', quote_type: 'FCL',
  }))
  const query = new URLSearchParams({ search: 'ACME', status: 'Borrador', page: '3', pageSize: '25' })
  const app = mountPage('src/app/(protected)/historico/page.tsx', {
    '../../../lib/supabase/client': { supabase: {} },
    '@/src/lib/history-quotations': { loadHistoricalQuotations: async () => rows },
    'next/navigation': { useRouter: () => ({ push() {} }), useSearchParams: () => query },
  })
  try {
    await app.ready()
    assert.equal(app.find(node => node.type === 'Pagination').props.page, 2)
    const link = app.find(node => node.type === 'a' && node.props.href?.startsWith('/quotations/acme-25?'))
    assert.ok(link)
    const source = new URL(link.props.href, 'https://forwarders.app').searchParams.get('returnTo')
    const result = new URL(source, 'https://forwarders.app')
    assert.equal(result.searchParams.get('page'), '2')
    assert.equal(result.searchParams.get('search'), 'ACME')
  } finally { app.cleanup() }
})
