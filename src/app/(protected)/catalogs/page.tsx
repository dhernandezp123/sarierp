'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useUser } from '@/src/hooks/useUser'
import { canAccessPath } from '@/src/lib/permissions'
import { supabase } from '@/src/lib/supabase/client'
import { SectionNav } from '@/src/components/ui/SectionNav'
import { CarrierDthcCatalog } from '@/src/components/pricing/CarrierDthcCatalog'
import { CarrierCatalogSection } from '@/src/components/catalogs/CarrierCatalogSection'
import { ContainerTypesSection } from '@/src/components/catalogs/ContainerTypesSection'
import { ServiceProductsSection } from '@/src/components/catalogs/ServiceProductsSection'
import { ClientRateCatalogSection } from '@/src/components/catalogs/ClientRateCatalogSection'
import { CountriesSection } from '@/src/components/catalogs/CountriesSection'
import { PortsSection } from '@/src/components/catalogs/PortsSection'
import type {
  CarrierCatalogRow, ClientRateCatalogRow, ContainerType, Country, Port, ServiceProductRow,
} from '@/src/components/catalogs/types'

const sections: { href: `#${string}`; label: string }[] = [
  { href: '#navieras', label: 'Navieras' },
  { href: '#contenedores', label: 'Contenedores' },
  { href: '#dthc-catalog', label: 'DTHC' },
  { href: '#productos', label: 'Productos' },
  { href: '#cargos-cliente', label: 'Cargos Miami' },
  { href: '#paises', label: 'Países' },
  { href: '#puertos', label: 'Puertos' },
]

/**
 * Catálogos maestros. La página solo carga los datos compartidos entre secciones
 * (DTHC usa navieras, contenedores y puertos; Puertos usa países); cada sección
 * de `src/components/catalogs/` maneja su formulario, edición y visibilidad.
 */
export default function CatalogsPage() {
  const { profile } = useUser()
  const [countries, setCountries] = useState<Country[]>([])
  const [ports, setPorts] = useState<Port[]>([])
  const [containerTypes, setContainerTypes] = useState<ContainerType[]>([])
  const [serviceProducts, setServiceProducts] = useState<ServiceProductRow[]>([])
  const [clientRateCatalog, setClientRateCatalog] = useState<ClientRateCatalogRow[]>([])
  const [carrierCatalog, setCarrierCatalog] = useState<CarrierCatalogRow[]>([])
  const [loading, setLoading] = useState(true)

  /** Solo la primera carga muestra esqueletos; las recargas tras guardar no hacen parpadear las tablas. */
  const fetchCatalogs = useCallback(async () => {
    const [
      countriesResult,
      portsResult,
      containerTypesResult,
      serviceProductsResult,
      clientRateCatalogResult,
      carrierCatalogResult,
    ] = await Promise.all([
      supabase.from('countries').select('id, name, active').order('name', { ascending: true }),
      supabase.from('ports').select('id, name, country_id, type, active, countries(name)').order('name', { ascending: true }),
      supabase.from('container_types').select('id, name, category, active, created_at').order('name', { ascending: true }),
      supabase.from('service_products').select('value, label, applies_client_rates, active, sort_order')
        .order('sort_order', { ascending: true }).order('label', { ascending: true }),
      supabase.from('client_rate_catalog')
        .select('code, label, category, unit, is_destination_rate, is_optional_charge, optional_item_type, taxable, active, sort_order')
        .order('sort_order', { ascending: true }).order('label', { ascending: true }),
      supabase.from('carrier_catalog').select('code, name, type, bg_color, text_color, active, sort_order')
        .order('sort_order', { ascending: true }).order('name', { ascending: true }),
    ])

    const failed = [
      [countriesResult.error, 'países'], [portsResult.error, 'puertos'], [containerTypesResult.error, 'contenedores'],
      [serviceProductsResult.error, 'productos'], [clientRateCatalogResult.error, 'cargos'], [carrierCatalogResult.error, 'navieras'],
    ].filter(([error]) => error).map(([, label]) => label)
    if (failed.length) toast.error(`No se pudieron cargar: ${failed.join(', ')}.`, { description: 'Recarga la página o verifica tu conexión.' })

    setCountries((countriesResult.data || []) as Country[])
    setPorts((portsResult.data || []) as unknown as Port[])
    setContainerTypes((containerTypesResult.data || []) as ContainerType[])
    setServiceProducts((serviceProductsResult.data || []) as ServiceProductRow[])
    setClientRateCatalog((clientRateCatalogResult.data || []) as ClientRateCatalogRow[])
    setCarrierCatalog((carrierCatalogResult.data || []) as CarrierCatalogRow[])
    setLoading(false)
  }, [])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void fetchCatalogs(), 0)
    return () => window.clearTimeout(initialLoad)
  }, [fetchCatalogs])

  const reload = useCallback(() => { void fetchCatalogs() }, [fetchCatalogs])

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Catálogos</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tablas maestras para pricing y cotizaciones de forwarders.
          </p>
        </div>
        {canAccessPath(profile?.rol, '/suppliers/types') && (
          <Link href="/suppliers/types" className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-[#B3282D] hover:bg-slate-50 dark:border-slate-700 dark:text-rose-300 dark:hover:bg-slate-800">
            Tipos de proveedores →
          </Link>
        )}
      </div>

      <SectionNav items={sections} label="Secciones de catálogos" />

      <CarrierCatalogSection rows={carrierCatalog} setRows={setCarrierCatalog} loading={loading} onSaved={reload} />
      <ContainerTypesSection rows={containerTypes} setRows={setContainerTypes} loading={loading} onSaved={reload} />
      <CarrierDthcCatalog carriers={carrierCatalog} containers={containerTypes} ports={ports} />
      <ServiceProductsSection rows={serviceProducts} setRows={setServiceProducts} loading={loading} onSaved={reload} />
      <ClientRateCatalogSection rows={clientRateCatalog} setRows={setClientRateCatalog} loading={loading} onSaved={reload} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <CountriesSection rows={countries} setRows={setCountries} loading={loading} onSaved={reload} />
        <PortsSection rows={ports} setRows={setPorts} loading={loading} onSaved={reload} countries={countries} />
      </div>
    </div>
  )
}
