import type { CarrierType } from '@/src/lib/constants/carriers'

export type Country = { id: string; name: string; active: boolean | null }

export type Port = {
  id: string
  name: string
  country_id: string | null
  type: string | null
  active: boolean | null
  countries: { name: string } | null
}

export type ContainerType = {
  id: string
  name: string
  category: string | null
  active: boolean | null
  created_at: string | null
}

export type ServiceProductRow = {
  value: string
  label: string
  applies_client_rates: boolean
  active: boolean
  sort_order: number
}

export type ClientRateCatalogRow = {
  code: string
  label: string
  category: string
  unit: string | null
  is_destination_rate: boolean
  is_optional_charge: boolean
  optional_item_type: string | null
  taxable: boolean
  active: boolean
  sort_order: number
}

export type CarrierCatalogRow = {
  code: string
  name: string
  type: CarrierType
  bg_color: string
  text_color: string
  active: boolean
  sort_order: number
}

/** Props comunes: filas del catálogo, carga inicial y recarga tras guardar. */
export type CatalogSectionProps<Row> = {
  rows: Row[]
  setRows: React.Dispatch<React.SetStateAction<Row[]>>
  loading: boolean
  onSaved: () => void
}
