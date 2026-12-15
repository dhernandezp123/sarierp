'use client'
import { normalizeMiamiRateDestination, selectMiamiDestinationRates, hasMiamiFreightRates } from '@/src/lib/miami-rate-destination'

import { calculateMiamiAir } from '@/src/lib/miami-air-calculator'

import { Suspense, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, LayoutGrid, Pencil, Plus, Save, Table2, X } from 'lucide-react'
import { pdf } from '@react-pdf/renderer'
import { toast } from 'sonner'

import { supabase } from '../../../lib/supabase/client'
import { useUser } from '../../../hooks/useUser'
import { loadCurrentCompanySettings } from '@/src/lib/company-settings'
import QuotationPDF from '../../../components/pdf/quotation-pdf'
import { createActivityLog } from '@/src/lib/activity-logger'
import { getAgentMblTotal, getFclMblTotal, getMblQuantity, isValidMblQuantity } from '@/src/lib/agent-mbl-cost'
import { createNotification } from '@/src/lib/notifications'
import { calculateMiamiLcl } from '@/src/lib/miami-lcl-calculator'
import {
  fetchActiveServiceProducts,
  serviceProducts,
} from '@/src/lib/quotation-products'
import {
  buildOptionalClientRateConfig,
  defaultOptionalClientRateConfig,
  fetchActiveClientRateCatalog,
  type OptionalClientRateConfig,
} from '@/src/lib/pricing-catalogs'
import { transitionQuotation } from '@/src/lib/quotation-transition'
import { canTransition, isWonRepricing } from '@/src/lib/quotation-status'
import {
  calculateGrossProfitPercent,
  getPricingCurrencies,
  validateAgentQuoteDraft,
  validatePricingCompleteness,
} from '@/src/lib/pricing-validation'
import { findMiamiFreightItem } from '@/src/lib/miami-pricing-items'
import { PRICING_ITEM_TYPES, type PricingLineTemplate } from '@/src/lib/pricing-line-templates'
import { PricingLineTemplates, type PricingItemInsert } from '@/src/components/pricing/PricingLineTemplates'
import {
  type CompanyBranding,
  getCompanyTradeName,
  normalizeCompanyBranding,
} from '@/src/lib/company-branding'
import {
  DEFAULT_TAX_RATE_PERCENT,
  calculateTaxAmount,
  normalizeTaxRatePercent,
  resolvePersistedTaxAmount,
} from '@/src/lib/tax'
import {
  applyInsuranceMinimumCharge,
  DEFAULT_INSURANCE_COST_RATE_PERCENT,
  INSURANCE_MINIMUM_CHARGE_USD,
} from '@/src/lib/insurance-calculator'
import {
  DEFAULT_INSURANCE_INCLUDED_SERVICE_PATTERNS,
  isInsurancePricingItem,
  normalizeInsuranceCoveragePatterns,
  normalizeInsuranceExclusionPatterns,
  partitionInsuranceCoverage,
} from '@/src/lib/insurance-coverage'
import { CotizacionCombobox } from '@/src/components/ui/CotizacionCombobox'
import { SectionNav } from '@/src/components/ui/SectionNav'
import { AgenteCombobox } from '@/src/components/ui/AgenteCombobox'
import { CarrierBadge } from '@/src/components/ui/CarrierBadge'
import { CarrierCombobox } from '@/src/components/ui/CarrierCombobox'
import {
  FclAgentComparisonTable,
  type FclTableChargeOverrides,
} from '@/src/components/pricing/FclAgentComparisonTable'
import { QuotationOptionsPanel } from '@/src/components/pricing/QuotationOptionsPanel'
import { InsuranceCalculationDetails } from '@/src/components/pricing/InsuranceCalculationDetails'
import { InsuranceCertificatesDialog } from '@/src/components/pricing/InsuranceCertificatesDialog'
import { activeInsuranceItems, certificateNotes, readInsuranceCertificate } from '@/src/lib/insurance-certificates'
import { AgentContainerRateBreakdown } from '@/src/components/pricing/AgentContainerRateBreakdown'
import { AgentQuoteNotes } from '@/src/components/pricing/AgentQuoteNotes'
import { AgentRateRequest } from '@/src/components/pricing/AgentRateRequest'
import { canRequestAgentRates } from '@/src/lib/agent-rate-request'
import { describeDangerousGoods } from '@/src/lib/cargo-conditions'
import {
  getClientVisibleQuotationOptions,
  requiresNewCommercialOptionSelection,
  type QuotationCommercialOption,
} from '@/src/lib/quotation-options'
import { cn } from '../../../lib/utils'
import {
  cardClass,
  fieldClass,
  labelClass,
  mutedCardClass,
  valueClass,
} from '../../../lib/ui'
import {
  primaryButtonClass,
  secondaryButtonClass,
  fieldLabelClass,
} from '@/src/lib/ui-classes'
import { formatDateTime, toDateInputValue } from '@/src/lib/format'

import { Badge } from '../../../components/ui/badge'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../../components/ui/card'

const pricingItemTypeOptions = PRICING_ITEM_TYPES

const pricingSections = [
  { href: '#pricing-summary' as const, label: 'Cotización' },
  { href: '#pricing-builder' as const, label: 'Construcción' },
  { href: '#pricing-agent-quotes' as const, label: 'Comparativo' },
  { href: '#pricing-sale' as const, label: 'Venta' },
  { href: '#pricing-options' as const, label: 'Opciones' },
  { href: '#pricing-close' as const, label: 'Cierre' },
]
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog'
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog'
import {
  AIR_VOLUMETRIC_DIVISOR_CM3,
  AIR_VOLUMETRIC_KG_PER_CBM,
  getAirChargeableWeights,
} from '@/src/lib/quotation-cargo'


type CargoLine = {
  id: string
  quotation_id?: string
  quantity: number | string | null
  package_type: string | null
  length: number | string | null
  width: number | string | null
  height: number | string | null
  dimension_unit: string | null
  weight_lbs: number | string | null
  ft3?: number | string | null
  cbm?: number | string | null
  created_at?: string | null
}

type ClientRate = {
  miami_rate_destination?: string | null
  rate_code: string
  rate_label: string
  category: string
  unit: string | null
  currency: string | null
  amount: number
  notes: string | null
  is_active?: boolean | null
}

const fallbackOptionalClientRateConfig = defaultOptionalClientRateConfig

const BUNKER_CODE = 'bunker_emergency_surcharge'

type SurchargeRule = {
  code: string
  label: string
  rate_per_lbs: number | string | null
  rate_per_ft3: number | string | null
  fixed_amount?: number | string | null
  minimum_amount: number | string | null
  currency: string | null
}

type AgentQuote = any

type AgentQuotesViewMode = 'cards' | 'table'

type OperationalBookingSnapshot = {
  id: string
  shipping_instruction_id: string
  booking_number: string | null
  carrier_booking: string | null
  master_bl: string | null
  house_bl: string | null
  carrier: string | null
  vessel_name: string | null
  voyage: string | null
  etd: string | null
  eta: string | null
  actual_etd: string | null
  actual_eta: string | null
  tracking_url: string | null
  shipment_status: string | null
  estimated_transit_days: number | null
  free_days: number | null
  bills_of_lading: Array<{ id: string }> | null
}

type OperationalImpactChange = {
  label: string
  previousValue: string
  newValue: string
}

type OperationalImpact = {
  isRepricing: boolean
  hasShippingInstruction: boolean
  shippingInstruction: any | null
  shippingInstructionIds: string[]
  bookings: OperationalBookingSnapshot[]
  confirmedBookings: OperationalBookingSnapshot[]
  changes: OperationalImpactChange[]
  newValues: {
    carrier: string | null
    agentName: string | null
    agentContact: string | null
    agentEmail: string | null
    etd: string | null
    transitDays: number | null
    freeDays: number | string | null
    transshipment: string | null
  }
}

type OperationalSyncMode = 'skip' | 'sync'

type FinancialTotalsSnapshot = {
  total_cost: number
  total_sale: number
  profit_amount: number
  gp_percentage: number
}

type PersistedPricingTaxItem = {
  sale_amount?: number | string | null
  quantity?: number | string | null
  taxable?: boolean | null
  tax_amount?: number | string | null
  tax_rate?: number | string | null
  total_amount?: number | string | null
}

type FclQuantityReview = {
  itemId: string
  description: string
  actualQuantity: number
  expectedQuantity: number
}

const formatDisplayDate = (date?: string | null) => {
  if (!date) return 'N/A'

  const datePart = date.split('T')[0]
  const [year, month, day] = datePart.split('-')

  if (!year || !month || !day) return date

  return `${day}/${month}/${year}`
}

const displayOperationalValue = (value?: string | number | null) => {
  if (value === null || value === undefined || value === '') return 'N/A'
  return String(value)
}

const firstFilledValue = (...values: Array<string | number | null | undefined>) =>
  values.find((value) => value !== null && value !== undefined && value !== '') ?? null

const toOptionalNumber = (value?: string | number | null) => {
  if (value === null || value === undefined || value === '') return null

  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : null
}

const addDaysToDate = (dateValue?: string | null, days?: number | null) => {
  if (!dateValue || days === null || days === undefined) return null

  const [year, month, day] = dateValue.split('T')[0].split('-').map(Number)
  if (!year || !month || !day) return null

  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)

  return date.toISOString().slice(0, 10)
}

const REPRICEABLE_BOOKING_STATUSES = new Set([
  'Booking Solicitado',
  'Pendiente Validación',
  'Listo para Booking',
])

const hasConfirmedBookingData = (booking: OperationalBookingSnapshot) =>
  !REPRICEABLE_BOOKING_STATUSES.has(booking.shipment_status || '') ||
  Boolean(
      String(booking.booking_number || '').trim() ||
      String(booking.carrier_booking || '').trim() ||
      String(booking.master_bl || '').trim() ||
      String(booking.house_bl || '').trim() ||
      String(booking.vessel_name || '').trim() ||
      String(booking.voyage || '').trim() ||
      booking.actual_etd ||
      booking.actual_eta ||
      String(booking.tracking_url || '').trim() ||
      (booking.bills_of_lading || []).length > 0
  )

const summarizeBookingValues = (
  bookings: OperationalBookingSnapshot[],
  selector: (
    booking: OperationalBookingSnapshot
  ) => string | number | null | undefined,
  formatter: (value: string | number) => string = String
) => {
  const values = Array.from(
    new Set(
      bookings
        .map(selector)
        .filter(
          (value): value is string | number =>
            value !== null && value !== undefined && value !== ''
        )
        .map(formatter)
    )
  )

  return values.length > 0 ? values.join(', ') : null
}

function PricingComparisonContent() {
  const { profile } = useUser()
  const router = useRouter()
  const searchParams = useSearchParams()
  const quoteId = searchParams.get('quotation') || searchParams.get('quoteId')
  const userRole = profile?.rol
  const canManagePricing = ['Admin', 'Pricing'].includes(userRole || '')

  const [quotations, setQuotations] = useState<any[]>([])
  const [selectedQuote, setSelectedQuote] = useState<any>(null)
  const [selectedQuoteLoading, setSelectedQuoteLoading] = useState(false)
  const selectedQuoteIdRef = useRef<string | null>(null)
  const [clientNotes, setClientNotes] = useState('')
  const [companyBranding, setCompanyBranding] =
    useState<CompanyBranding>(normalizeCompanyBranding(null))
  const [defaultTaxRate, setDefaultTaxRate] = useState(DEFAULT_TAX_RATE_PERCENT)
  const [insuranceCostRatePercent, setInsuranceCostRatePercent] = useState(
    DEFAULT_INSURANCE_COST_RATE_PERCENT
  )
  const [insuranceExclusionPatterns, setInsuranceExclusionPatterns] =
    useState<string[]>([])
  const [insuranceInclusionPatterns, setInsuranceInclusionPatterns] =
    useState<string[]>(DEFAULT_INSURANCE_INCLUDED_SERVICE_PATTERNS)
  const [insuranceCoverageDialogOpen, setInsuranceCoverageDialogOpen] =
    useState(false)
  const [insuranceAdditionalItemIds, setInsuranceAdditionalItemIds] =
    useState<string[]>([])
  const [quotationInsuranceCostRate, setQuotationInsuranceCostRate] = useState('')
  const [applyingCargoInsurance, setApplyingCargoInsurance] = useState(false)
  const defaultSupplierName = getCompanyTradeName(companyBranding)

  const [agents, setAgents] = useState<any[]>([])
  const [agentQuotes, setAgentQuotes] = useState<AgentQuote[]>([])
  const [agentQuotesViewMode, setAgentQuotesViewMode] =
    useState<AgentQuotesViewMode>('cards')
  const [fclTableChargeOverrides, setFclTableChargeOverrides] =
    useState<FclTableChargeOverrides>({})
  const [pricingItems, setPricingItems] = useState<any[]>([])
  const [insuranceCertificatesOpen, setInsuranceCertificatesOpen] = useState(false)
  const [commercialOptions, setCommercialOptions] =
    useState<QuotationCommercialOption[]>([])
  const [savingCommercialOption, setSavingCommercialOption] = useState(false)
  const [quotationContainers, setQuotationContainers] = useState<any[]>([])
  const [containerRateLines, setContainerRateLines] = useState<any[]>([])
  const [cargoLines, setCargoLines] = useState<CargoLine[]>([])
  const [cargoLinePendingRemoval, setCargoLinePendingRemoval] = useState<CargoLine | null>(null)
  const [savingCargo, setSavingCargo] = useState(false)
  const [clientRates, setClientRates] = useState<ClientRate[]>([])
  const [surchargeRules, setSurchargeRules] = useState<SurchargeRule[]>([])
  const [serviceProductOptions, setServiceProductOptions] =
    useState(serviceProducts)
  const [optionalClientRateConfig, setOptionalClientRateConfig] =
    useState<OptionalClientRateConfig>(fallbackOptionalClientRateConfig)
  const [insuranceTaxable, setInsuranceTaxable] = useState(false)
  const [agentRouteRates, setAgentRouteRates] = useState<any[]>([])
  const [isOptionalClientRatesOpen, setIsOptionalClientRatesOpen] = useState(true)

  useEffect(() => {
    setIsOptionalClientRatesOpen(selectedQuote?.service_product !== 'other_origin_air')
  }, [selectedQuote?.id, selectedQuote?.service_product])

  const fclTableStorageKey = selectedQuote?.id
    ? `pricing-comparison:fcl-table:${selectedQuote.id}`
    : null

  useEffect(() => {
    if (!fclTableStorageKey) {
      setFclTableChargeOverrides({})
      return
    }

    try {
      const storedTable = window.localStorage.getItem(fclTableStorageKey)
      setFclTableChargeOverrides(
        storedTable ? (JSON.parse(storedTable) as FclTableChargeOverrides) : {}
      )
    } catch {
      setFclTableChargeOverrides({})
    }
  }, [fclTableStorageKey])

  const saveFclTableOverrides = () => {
    if (!fclTableStorageKey) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    try {
      window.localStorage.setItem(
        fclTableStorageKey,
        JSON.stringify(fclTableChargeOverrides)
      )
      toast.success('Simulación guardada en este navegador', {
        description: 'No cambia la tarifa: al seleccionar se aplican los importes guardados en ella.',
      })
    } catch {
      toast.error('No se pudo guardar la tabla en este navegador')
    }
  }

  const [agentForm, setAgentForm] = useState({
    agent_id: '',
    agente_nombre: '',
    ocean_freight: '',
    exw_cost: '',
    mbl_fee: '',
    mbl_quantity: '1',
    profit_per_container: '',
    containers_qty: '1',
    free_days_destination: '',
    carrier: '',
    transshipment: '',
    moneda: 'USD',
    transit_time: '',
    valid_until: '',
    etd: '',
    internal_notes: '',
  })
  const [airFreightEntryMode, setAirFreightEntryMode] = useState<
    'per_kg' | 'all_in'
  >('per_kg')

  const [pricingForm, setPricingForm] = useState({
    item_type: 'Flete',
    description: '',
    cost_amount: '',
    sale_amount: '',
    quantity: '1',
    taxable: false,
    currency: 'USD',
    supplier: '',
    notes: '',
  })

  const [editingPricingItemId, setEditingPricingItemId] = useState<string | null>(null)
  const editingPricingItemIdRef = useRef<string | null>(null)
  useEffect(() => { editingPricingItemIdRef.current = editingPricingItemId }, [editingPricingItemId])
  const [editingAgentQuoteId, setEditingAgentQuoteId] = useState<string | null>(null)
  const [highlightedAgentQuoteId, setHighlightedAgentQuoteId] = useState<string | null>(null)
  const [selectedRateForConfirm, setSelectedRateForConfirm] = useState<any | null>(null)
  const [confirmSelectRateOpen, setConfirmSelectRateOpen] = useState(false)
  const [replaceManualDthc, setReplaceManualDthc] = useState(false)
  const [selectingRate, setSelectingRate] = useState(false)
  const [deleteAgentQuoteId, setDeleteAgentQuoteId] = useState<string | null>(null)
  const [deletePricingItemId, setDeletePricingItemId] = useState<string | null>(null)
  const [deletingPricingItem, setDeletingPricingItem] = useState(false)
  const [pricingValidationDialogOpen, setPricingValidationDialogOpen] =
    useState(false)
  const [costReviewDialogOpen, setCostReviewDialogOpen] = useState(false)
  const [pricingValidationErrors, setPricingValidationErrors] =
    useState<string[]>([])
  const [profitabilityDialogOpen, setProfitabilityDialogOpen] = useState(false)
  const [profitabilityWarnings, setProfitabilityWarnings] = useState<string[]>([])
  const [profitabilityReason, setProfitabilityReason] = useState('')
  const [pendingApprovePricing, setPendingApprovePricing] =
    useState<null | (() => Promise<void>)>(null)
  const [operationalImpactDialogOpen, setOperationalImpactDialogOpen] = useState(false)
  const [operationalImpact, setOperationalImpact] = useState<OperationalImpact | null>(null)
  const [pendingOperationalApproval, setPendingOperationalApproval] = useState<{
    reason?: string
  } | null>(null)
  const [processingOperationalApproval, setProcessingOperationalApproval] = useState(false)
  const [postApprovalDialogOpen, setPostApprovalDialogOpen] = useState(false)
  const [postApprovalReason, setPostApprovalReason] = useState('')
  const [postApprovalDialogCopy, setPostApprovalDialogCopy] = useState({
    title: 'Cotizacion ya enviada al cliente',
    description:
      'Esta cotizacion ya fue aprobada o enviada al cliente. Debes registrar el motivo del cambio para mantener trazabilidad.',
  })
  const [showAddChargeModal, setShowAddChargeModal] = useState(false)
  const [savingMiamiCharge, setSavingMiamiCharge] = useState(false)
  const [miamiChargeForm, setMiamiChargeForm] = useState({
    description: '',
    category: 'freight',
    sale_amount: '',
    taxable: false,
    supplier: defaultSupplierName,
    notes: '',
  })
  const agentQuotesSectionRef = useRef<HTMLDivElement | null>(null)
  const postApprovalReasonRef = useRef('')
  const profitabilityReasonRef = useRef('')
  const postApprovalResolveRef = useRef<((reason: string | null) => void) | null>(null)

  // Candado por acción: la ref bloquea de forma síncrona el segundo clic y el
  // estado deshabilita el botón mientras la operación sigue en curso.
  const pendingActionsRef = useRef<Set<string>>(new Set())
  const [busyActions, setBusyActions] = useState<Set<string>>(() => new Set())
  const isBusy = (key: string) => busyActions.has(key)
  /**
   * Aplica cambios a la cotización abierta solo si sigue siendo `quotationId`.
   * Evita que una respuesta tardía de A sobrescriba la pantalla de B.
   */
  const patchOpenQuote = (quotationId: string, patch: Record<string, unknown>) =>
    setSelectedQuote((current: typeof selectedQuote) =>
      current?.id === quotationId ? { ...current, ...patch } : current
    )

  const runExclusive = async <T,>(key: string, action: () => Promise<T>): Promise<T | undefined> => {
    if (pendingActionsRef.current.has(key)) return undefined
    pendingActionsRef.current.add(key)
    setBusyActions(new Set(pendingActionsRef.current))
    try {
      return await action()
    } finally {
      pendingActionsRef.current.delete(key)
      setBusyActions(new Set(pendingActionsRef.current))
    }
  }

  const [editingPricingItemForm, setEditingPricingItemForm] =
    useState<any>(null)

  // Carga inicial de catálogos y lista de cotizaciones (una sola vez).
  useEffect(() => {
    fetchQuotations()
    fetchAgents()
    fetchCompanyBranding()
    fetchDynamicCatalogs()
  }, [])


  const fetchDynamicCatalogs = async () => {
    const [activeServiceProducts, activeClientRateCatalog] = await Promise.all([
      fetchActiveServiceProducts(supabase),
      fetchActiveClientRateCatalog(supabase),
    ])

    setServiceProductOptions(activeServiceProducts)
    setOptionalClientRateConfig(
      buildOptionalClientRateConfig(activeClientRateCatalog)
    )
  }

  const fetchCompanyBranding = async () => {
    const { data } = await loadCurrentCompanySettings(supabase)

    const normalizedBranding = normalizeCompanyBranding(data)
    setCompanyBranding(normalizedBranding)
    setMiamiChargeForm((current) => ({
      ...current,
      supplier:
        current.supplier.trim() && current.supplier !== getCompanyTradeName(null)
          ? current.supplier
          : getCompanyTradeName(normalizedBranding),
    }))
    setDefaultTaxRate(normalizeTaxRatePercent((data as any)?.default_tax_rate))
    const configuredInsuranceCostRate = Number(
      (data as any)?.insurance_cost_rate_percent
    )
    setInsuranceCostRatePercent(
      Number.isFinite(configuredInsuranceCostRate) && configuredInsuranceCostRate > 0
        ? configuredInsuranceCostRate
        : DEFAULT_INSURANCE_COST_RATE_PERCENT
    )
    setInsuranceExclusionPatterns(
      normalizeInsuranceExclusionPatterns(
        (data as any)?.insurance_excluded_service_patterns
      )
    )
    setInsuranceInclusionPatterns(
      normalizeInsuranceCoveragePatterns(
        (data as any)?.insurance_included_service_patterns ??
          DEFAULT_INSURANCE_INCLUDED_SERVICE_PATTERNS
      )
    )
  }

  const fetchQuotations = async () => {
    const { data, error } = await supabase
      .from('quotations')
      .select(`
        *,
        clientes (
          codigo_cliente,
          nombre,
          asegura_carga,
          seguro_porcentaje
        )
      `)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (error) {
      toast.error(error.message)
      return
    }

    setQuotations(data || [])

    // Refresca los datos de la cotización abierta sin reiniciar la pantalla:
    // conserva tarifas cargadas, formularios y observaciones sin guardar.
    const openQuotationId = selectedQuoteIdRef.current
    const fresh = openQuotationId ? data?.find((q) => q.id === openQuotationId) : null
    if (fresh) {
      setSelectedQuote((current: typeof selectedQuote) =>
        current?.id === fresh.id ? { ...current, ...fresh } : current
      )
    }
  }

  const selectQuoteFromSearch = (quote: (typeof quotations)[number]) => {
    void handleSelectQuote(quote)
    router.replace(`/pricing-comparison?quotation=${encodeURIComponent(quote.id)}`, { scroll: false })
  }

  const fetchAgents = async () => {
    const { data, error } = await supabase
      .from('agents')
      .select('*')
      .eq('active', true)
      .order('name', { ascending: true })

    if (error) {
      toast.error('No se pudo cargar la lista de agentes. Recarga la página.')
      return
    }
    setAgents(data || [])
  }

  const fetchAgentQuotes = async (quotationId: string) => {
    const { data, error } = await supabase
      .from('agent_quotes')
      .select('*, container_rates:agent_quote_container_rates!agent_quote_container_rates_agent_quote_id_fkey(id, container_type_name, quantity, ocean_freight, created_at)')
      .eq('quotation_id', quotationId)
      .order('created_at', { ascending: false })
      .order('created_at', { referencedTable: 'container_rates', ascending: true })

    if (error) {
      toast.error(error.message)
      return
    }

    if (selectedQuoteIdRef.current === quotationId) {
      setAgentQuotes(data || [])
    }
  }

  const fetchPricingItems = async (quotationId: string) => {
    const { data, error } = await supabase
      .from('pricing_items')
      .select('*')
      .eq('quotation_id', quotationId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (error) {
      toast.error(error.message)
      return
    }

    if (selectedQuoteIdRef.current === quotationId) {
      setPricingItems(data || [])
      const savedInsurance = (data || []).find(isInsurancePricingItem)
      if (savedInsurance) setInsuranceTaxable(savedInsurance.taxable === true)
    }
  }

  const fetchCommercialOptions = async (quotationId: string) => {
    const { data, error } = await supabase
      .from('quotation_options')
      .select('*, items:quotation_option_items(*)')
      .eq('quotation_id', quotationId)
      .order('sort_order', { ascending: true })

    if (error) {
      toast.error(error.message)
      if (selectedQuoteIdRef.current === quotationId) {
        setCommercialOptions([])
      }
      return
    }

    const normalizedOptions = ((data || []) as QuotationCommercialOption[]).map(
      (option) => ({
        ...option,
        items: [...(option.items || [])].sort(
          (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0)
        ),
      })
    )

    if (selectedQuoteIdRef.current === quotationId) {
      setCommercialOptions(normalizedOptions)
    }
  }

  const fetchQuotationContainers = async (quotationId: string) => {
    const { data, error } = await supabase
      .from('quotation_containers')
      .select('*')
      .eq('quotation_id', quotationId)
      .order('created_at', { ascending: true })

    if (error) {
      toast.error(error.message)
      return
    }

    if (selectedQuoteIdRef.current === quotationId) {
      setQuotationContainers(data || [])
    }
  }

  const loadCargoLines = async (quotationId?: string) => {
    const targetQuotationId = quotationId || selectedQuote?.id

    if (!targetQuotationId) return

    const { data, error } = await supabase
      .from('quotation_cargo_lines')
      .select('*')
      .eq('quotation_id', targetQuotationId)
      .order('created_at', { ascending: true })

    if (error) {
      toast.error(error.message)
      if (selectedQuoteIdRef.current === targetQuotationId) {
        setCargoLines([])
      }
      return
    }

    if (!error && data) {
      if (selectedQuoteIdRef.current === targetQuotationId) {
        setCargoLines(data as CargoLine[])
      }
    }
  }

  const loadMiamiRates = async (quote = selectedQuote) => {
    if (!quote?.cliente_id) {
      if (!quote?.id || selectedQuoteIdRef.current === quote.id) {
        setClientRates([])
        setSurchargeRules([])
      }
      return
    }

    const surchargeServiceProduct =
      quote.service_product ||
      (normalizeText(quote.quote_type) === 'fcl' ? 'other_origin_fcl' : null)

    const { data: ratesData, error: ratesError } = await supabase
      .from('client_rates')
      .select('rate_code, rate_label, category, unit, currency, amount, notes, is_active, miami_rate_destination')
      .eq('cliente_id', quote.cliente_id)
      .eq('is_active', true)

    const { data: surchargeData, error: surchargeError } = surchargeServiceProduct
      ? await supabase
          .from('surcharge_rules')
          .select('code, label, rate_per_lbs, rate_per_ft3, fixed_amount, minimum_amount, currency')
          .eq('service_product', surchargeServiceProduct)
          .eq('is_active', true)
      : { data: [], error: null }

    if ((ratesError || surchargeError) && selectedQuoteIdRef.current === quote.id) {
      toast.error('No se pudieron cargar las tarifas del cliente o los recargos. Los cálculos automáticos no las incluyen; recarga antes de aprobar.')
    }
    if (selectedQuoteIdRef.current === quote.id) {
      setClientRates(selectMiamiDestinationRates((ratesData || []) as ClientRate[], normalizeMiamiRateDestination(quote.miami_rate_destination)))
      setSurchargeRules((surchargeData || []) as SurchargeRule[])
    }
  }

  const handleSelectQuote = async (quote: any) => {
    setInsuranceCertificatesOpen(false)
    setInsuranceCoverageDialogOpen(false)
    selectedQuoteIdRef.current = quote.id
    setSelectedQuote(quote)
    setInsuranceTaxable(quote.service_product !== 'miami_lcl' && quote.service_product !== 'miami_air')
    setSelectedQuoteLoading(true)
    // Una edición abierta pertenece a la cotización anterior: guardarla aquí
    // modificaría la tarifa o la línea de otra cotización.
    if (editingAgentQuoteId) {
      setAgentForm({
        agent_id: '',
        agente_nombre: '',
        ocean_freight: '',
        exw_cost: '',
        mbl_fee: '',
        mbl_quantity: '1',
        profit_per_container: '',
        containers_qty: '1',
        free_days_destination: '',
        carrier: '',
        transshipment: '',
        moneda: 'USD',
        transit_time: '',
        valid_until: '',
        etd: '',
        internal_notes: '',
      })
    } else {
      setAgentForm((current) => ({ ...current, mbl_quantity: '1', internal_notes: '' }))
    }
    setEditingAgentQuoteId(null)
    setContainerRateLines([])
    setAirFreightEntryMode('per_kg')
    setEditingPricingItemId(null)
    setEditingPricingItemForm(null)
    setClientNotes(quote.client_notes || '')
    setAgentQuotes([])
    setPricingItems([])
    setCommercialOptions([])
    setQuotationContainers([])
    setCargoLines([])
    setClientRates([])
    setSurchargeRules([])

    try {
      await Promise.all([
        fetchAgentQuotes(quote.id),
        fetchPricingItems(quote.id),
        fetchCommercialOptions(quote.id),
        fetchQuotationContainers(quote.id),
        loadCargoLines(quote.id),
        loadMiamiRates(quote),
      ])
    } finally {
      if (selectedQuoteIdRef.current === quote.id) {
        setSelectedQuoteLoading(false)
      }
    }
  }

  // La URL (?quotation= / ?quoteId=) decide qué cotización abrir: al entrar por un
  // enlace y al navegar con atrás/adelante. Elegir en el buscador actualiza la URL,
  // así una recarga posterior nunca vuelve a una cotización anterior.
  useEffect(() => {
    if (!quoteId || quoteId === selectedQuoteIdRef.current) return
    const quote = quotations.find((q) => q.id === quoteId)
    if (quote) void handleSelectQuote(quote)
    // handleSelectQuote se recrea en cada render; solo deben disparar la URL y la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteId, quotations])

  const fetchAgentRouteRates = async (agentId: string) => {
    if (!agentId) { setAgentRouteRates([]); return }
    const { data, error } = await supabase
      .from('agent_route_rates')
      .select('*')
      .eq('agent_id', agentId)
      .order('valid_until', { ascending: false })
    if (error) toast.error('No se pudieron cargar las tarifas por ruta de este agente.')
    setAgentRouteRates(error ? [] : data || [])
  }

  const applyAgentRouteRate = (rate: any) => {
    setAgentForm((prev) => ({
      ...prev,
      ocean_freight: String(rate.base_rate ?? ''),
      transit_time: String(rate.transit_time ?? ''),
      transshipment: rate.transshipment ?? prev.transshipment,
      free_days_destination: String(rate.free_days_destination ?? ''),
      valid_until: rate.valid_until ?? prev.valid_until,
      carrier: rate.carrier ?? prev.carrier,
      moneda: rate.currency ?? prev.moneda,
    }))
    toast.success(`Tarifa aplicada: ${rate.origin} → ${rate.destination}`)
  }

  const handleAgentChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setAgentForm({
      ...agentForm,
      [e.target.name]: e.target.value,
    })
  }

  const handlePricingChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setPricingForm({
      ...pricingForm,
      [e.target.name]: e.target.value,
    })
  }

  const updateCargoLine = (
    lineId: string,
    field: keyof CargoLine,
    value: string
  ) => {
    setCargoLines((prev) =>
      prev.map((line) =>
        line.id === lineId ? { ...line, [field]: value } : line
      )
    )
  }

  const calculateCargoLineCbm = (line: CargoLine) => {
    const quantity = Number(line.quantity || 0)
    const length = Number(line.length || 0)
    const width = Number(line.width || 0)
    const height = Number(line.height || 0)

    if (!quantity || !length || !width || !height) return 0

    if (line.dimension_unit === 'in') {
      return ((length * width * height) / 61023.7441) * quantity
    }

    if (line.dimension_unit === 'cm') {
      return ((length * width * height) / 1_000_000) * quantity
    }

    if (line.dimension_unit === 'mm') {
      return ((length * width * height) / 1_000_000_000) * quantity
    }

    if (line.dimension_unit === 'm') {
      return length * width * height * quantity
    }

    return 0
  }

  const calculateCargoLineFt3 = (line: CargoLine) =>
    calculateCargoLineCbm(line) * 35.3147

  const getRateAmount = (code: string) => {
    const rate = clientRates.find((item) => item.rate_code === code)
    return Number(rate?.amount || 0)
  }

  const normalizeText = (value?: string | null) =>
    (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()

  const isAirQuote = (quote = selectedQuote) =>
    normalizeText(quote?.tipo_transporte) === 'aereo'

  const isAirConsolidatedQuote = (quote = selectedQuote) =>
    isAirQuote(quote) && normalizeText(quote?.quote_type) === 'consolidado'

  const getFreightDescription = (quote = selectedQuote) => {
    if (isAirConsolidatedQuote(quote)) return 'Air Freight Consolidado'
    if (isAirQuote(quote)) return 'Air Freight'
    const transport = normalizeText(quote?.tipo_transporte)
    if (transport === 'terrestre') return 'Flete Terrestre'
    return 'Ocean Freight'
  }

  const getAirConsolidatedWeights = () => {
    const realKg = totalCargoKg || Number(selectedQuote?.peso_kg || 0)
    const cbm = totalCargoCbm || Number(selectedQuote?.volumen_cbm || 0)

    return getAirChargeableWeights(realKg, cbm)
  }

  const getChargeableKg = () =>
    getAirConsolidatedWeights().chargeableWeightKg

  const getAgentAirRatePerKg = (quote: AgentQuote) => {
    const storedRate = Number(quote.rate_per_kg || 0)
    if (storedRate > 0) return storedRate

    const chargeableKg = Number(
      quote.chargeable_weight_kg || getChargeableKg()
    )

    if (chargeableKg <= 0) return 0

    return Number(quote.ocean_freight || quote.costo || 0) / chargeableKg
  }

  const getTotalContainersQty = (fallbackQty?: string | number) =>
    quotationContainers.length > 0
      ? quotationContainers.reduce(
          (sum, container) => sum + Number(container.quantity || 0),
          0
        )
      : Number(fallbackQty || agentForm.containers_qty || 1)

  const getTotalOceanFreight = () => {
    if (isAirConsolidatedQuote()) {
      const enteredFreight = Number(agentForm.ocean_freight || 0)
      return airFreightEntryMode === 'all_in'
        ? enteredFreight
        : enteredFreight * getChargeableKg()
    }

    return containerRateLines.length > 0
      ? containerRateLines.reduce(
          (sum, line) =>
            sum +
            Number(line.quantity || 0) *
              Number(line.ocean_freight || 0),
          0
        )
      : Number(agentForm.ocean_freight || 0)
  }

  const handleEditAgentQuote = async (quote: any) => {
    if (!ensureAgentQuoteCanBeModified()) return

    setEditingAgentQuoteId(quote.id)
    setAirFreightEntryMode('per_kg')
    const airRatePerKg =
      isAirConsolidatedQuote()
        ? getAgentAirRatePerKg(quote)
        : null

    setAgentForm({
      agent_id: quote.agent_id || '',
      agente_nombre: quote.agente_nombre || '',
      ocean_freight: String(
        airRatePerKg !== null
          ? airRatePerKg
          : quote.ocean_freight || quote.costo || ''
      ),
      exw_cost: String(quote.exw_cost || ''),
      mbl_fee: String(quote.mbl_fee || ''),
      mbl_quantity: String(getMblQuantity(quote)),
      profit_per_container: String(quote.profit_per_container || ''),
      containers_qty: String(quote.containers_qty || '1'),
      free_days_destination: String(quote.free_days_destination || ''),
      carrier: quote.carrier || '',
      transshipment: quote.transshipment || '',
      moneda: quote.moneda || 'USD',
      transit_time: quote.transit_time || '',
      valid_until: quote.valid_until || '',
      etd: quote.etd || '',
      internal_notes: quote.internal_notes || '',
    })

    const { data: containerRatesData, error: containerRatesError } =
      await supabase
        .from('agent_quote_container_rates')
        .select('*')
        .eq('agent_quote_id', quote.id)
        .order('created_at', { ascending: true })

    if (containerRatesError) {
      toast.error(containerRatesError.message)
      return
    }

    const savedContainerRates = containerRatesData || []
    const normalizedContainerRates = quotationContainers.map((container) => {
      const matchingRate =
        savedContainerRates.find(
          (rate) => rate.quotation_container_id === container.id
        ) ||
        savedContainerRates.find(
          (rate) =>
            normalizeText(rate.container_type_name) ===
            normalizeText(container.container_type_name)
        ) ||
        (quotationContainers.length === 1 && savedContainerRates.length === 1
          ? savedContainerRates[0]
          : null)

      return {
        ...(matchingRate || {}),
        quotation_container_id: container.id,
        container_type_name: container.container_type_name,
        quantity: container.quantity,
        ocean_freight:
          matchingRate?.ocean_freight ??
          (quotationContainers.length === 1
            ? quote.ocean_freight || quote.costo || ''
            : ''),
      }
    })

    setContainerRateLines(normalizedContainerRates)
  }

  const saveAgentQuote = () => runExclusive('agent-quote', saveAgentQuoteNow)
  const saveAgentQuoteNow = async () => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    if (!ensureAgentQuoteCanBeModified()) return

    if (!isValidMblQuantity(agentForm.mbl_quantity)) {
      toast.error('La cantidad de MBL debe ser un número entero mayor o igual a 1.')
      return
    }
    const draftErrors = validateAgentQuoteDraft({
      agentId: agentForm.agent_id,
      agentName: agentForm.agente_nombre,
      totalFreight: getTotalOceanFreight(),
      containerLines: isAirConsolidatedQuote()
        ? []
        : quotationContainers.map((container) => ({
            name: container.container_type_name,
            cost: containerRateLines.find(
              (line) => line.quotation_container_id === container.id
            )?.ocean_freight,
          })),
    })
    if (draftErrors.length > 0) {
      toast.error(draftErrors[0], { description: draftErrors.slice(1).join(' ') || undefined })
      return
    }
    // Sin transición: ensureAgentQuoteCanBeModified exige «Pendiente de Fijar
    // Precios» y save_agent_quote lo vuelve a validar en la base.
    const editingAgentQuote = editingAgentQuoteId
      ? agentQuotes.find((quote) => quote.id === editingAgentQuoteId)
      : null
    const isEditingSelectedAgentQuote = editingAgentQuote
      ? isSelectedQuote(editingAgentQuote)
      : false
    const shouldClearFclCostOverrides =
      normalizeText(selectedQuote.quote_type) === 'fcl' &&
      Boolean(editingAgentQuote) &&
      (Number(editingAgentQuote?.mbl_fee || 0) !==
        Number(agentForm.mbl_fee || 0) ||
        getMblQuantity(editingAgentQuote || {}) !== Number(agentForm.mbl_quantity) ||
        Number(editingAgentQuote?.profit_per_container || 0) !==
          Number(agentForm.profit_per_container || 0))

    const agentQuoteChangeType = isEditingSelectedAgentQuote
      ? 'selected_agent_quote_updated'
      : editingAgentQuoteId
        ? 'Actualizar tarifa de agente'
        : 'Agregar tarifa de agente'
    const reason = await requestChangeReason(
      agentQuoteChangeType,
      isEditingSelectedAgentQuote
        ? {
            force: true,
            title: 'Editar tarifa seleccionada',
            description:
              'Esta tarifa ya está seleccionada para pricing. Debes registrar el motivo de la edición para mantener trazabilidad.',
          }
        : undefined
    )

    if (reason === null) return

    const totalContainersQty = getTotalContainersQty()
    const airWeights = getAirConsolidatedWeights()
    const enteredAirFreight = Number(agentForm.ocean_freight || 0)
    const ratePerKg = isAirConsolidatedQuote()
      ? airFreightEntryMode === 'all_in'
        ? airWeights.chargeableWeightKg > 0
          ? enteredAirFreight / airWeights.chargeableWeightKg
          : 0
        : enteredAirFreight
      : null
    const baseFreight =
      ratePerKg !== null
        ? airFreightEntryMode === 'all_in'
          ? enteredAirFreight
          : ratePerKg * airWeights.chargeableWeightKg
        : getTotalOceanFreight()

    const suggestedSale =
      baseFreight +
      Number(agentForm.exw_cost || 0) +
      getAgentMblTotal(agentForm) +
      Number(agentForm.profit_per_container || 0) * totalContainersQty

    const agentQuotePayload = {
      agent_id: agentForm.agent_id || null,
      agente_nombre: agentForm.agente_nombre,
      costo: baseFreight,
      ocean_freight: baseFreight,
      exw_cost: Number(agentForm.exw_cost || 0),
      mbl_fee: Number(agentForm.mbl_fee || 0),
      mbl_quantity: normalizeText(selectedQuote.quote_type) === 'fcl' ? Number(agentForm.mbl_quantity) : 1,
      profit_per_container: Number(agentForm.profit_per_container || 0),
      containers_qty: Number(agentForm.containers_qty || 1),
      free_days_destination: Number(agentForm.free_days_destination || 0),
      carrier: agentForm.carrier,
      transshipment: agentForm.transshipment,
      moneda: agentForm.moneda,
      transit_time: agentForm.transit_time,
      valid_until: agentForm.valid_until || null,
      etd: agentForm.etd || null,
      suggested_sale: suggestedSale,
      internal_notes: agentForm.internal_notes.trim() || null,
      rate_per_kg: ratePerKg,
      actual_weight_kg: ratePerKg !== null ? airWeights.actualWeightKg : null,
      volumetric_weight_kg:
        ratePerKg !== null ? airWeights.volumetricWeightKg : null,
      chargeable_weight_kg:
        ratePerKg !== null ? airWeights.chargeableWeightKg : null,
    }

    // Una sola transacción (FLOW-083): tarifa, desglose por contenedor, datos de
    // la cotización si la tarifa está seleccionada, motivo y actividad. Si algo
    // falla no queda nada a medias.
    const containerRatesPayload =
      !isAirConsolidatedQuote() && quotationContainers.length > 0
        ? quotationContainers.map((container) => {
            const line = containerRateLines.find(
              (rateLine) => rateLine.quotation_container_id === container.id
            )
            return {
              quotation_container_id: container.id,
              container_type_name: container.container_type_name,
              quantity: Number(container.quantity || 0),
              ocean_freight: Number(line?.ocean_freight || 0),
            }
          })
        : null

    const { data: savedAgentQuote, error } = await supabase.rpc('save_agent_quote', {
      p_quotation_id: selectedQuote.id,
      p_agent_quote_id: editingAgentQuoteId,
      p_quote: agentQuotePayload,
      p_container_rates: containerRatesPayload,
      p_reason: reason || null,
      p_change_type: agentQuoteChangeType,
    })

    if (error || !savedAgentQuote) {
      toast.error(error?.message || 'No se confirmó el guardado de la tarifa. Recarga antes de reintentar.')
      return
    }

    if (isEditingSelectedAgentQuote) {
      patchOpenQuote(selectedQuote.id, {
        valid_until: savedAgentQuote.valid_until || selectedQuote.valid_until || null,
        preferred_carrier: savedAgentQuote.carrier || selectedQuote.preferred_carrier || null,
        transit_time: savedAgentQuote.transit_time || selectedQuote.transit_time || null,
        transshipment: savedAgentQuote.transshipment || selectedQuote.transshipment || null,
      })
    }

    // Si el usuario ya cambió de cotización, el guardado de A no debe tocar el
    // formulario, la simulación ni el scroll de B. Se comprueba en cada punto
    // porque entre medias se espera el registro de motivo y actividad.
    const isStillOnSavedQuote = () => selectedQuoteIdRef.current === selectedQuote.id

    if (shouldClearFclCostOverrides && isStillOnSavedQuote()) {
      const currentQuoteOverrides =
        fclTableChargeOverrides[savedAgentQuote.id]

      if (currentQuoteOverrides) {
        const nextQuoteOverrides = { ...currentQuoteOverrides }
        delete nextQuoteOverrides.mbl
        delete nextQuoteOverrides.mblSource
        delete nextQuoteOverrides.ps

        const nextOverrides = { ...fclTableChargeOverrides }

        if (Object.keys(nextQuoteOverrides).length > 0) {
          nextOverrides[savedAgentQuote.id] = nextQuoteOverrides
        } else {
          delete nextOverrides[savedAgentQuote.id]
        }

        setFclTableChargeOverrides(nextOverrides)

        if (fclTableStorageKey) {
          try {
            window.localStorage.setItem(
              fclTableStorageKey,
              JSON.stringify(nextOverrides)
            )
          } catch {
            // State remains synchronized for the current session.
          }
        }
      }
    }

    toast.success(
      editingAgentQuoteId
        ? 'Tarifa del agente actualizada'
        : 'Tarifa del agente guardada'
    )
    // Motivo y actividad ya quedaron registrados por save_agent_quote.
    if (isEditingSelectedAgentQuote) {
      if (pricingItems.length > 0) {
        toast.warning(
          normalizeText(selectedQuote.quote_type) === 'fcl'
            ? 'Tarifa guardada. Usa «Aplicar costo» para actualizar el flete conservando la venta y los demás cargos.'
            : 'La tarifa seleccionada fue actualizada. Revisa o regenera las líneas de venta para reflejar los cambios.'
        )
      }
    }

    if (!isStillOnSavedQuote()) {
      await fetchQuotations()
      return
    }

    setAgentForm({
      agent_id: '',
      agente_nombre: '',
      ocean_freight: '',
      exw_cost: '',
      mbl_fee: '',
      mbl_quantity: '1',
      profit_per_container: '',
      containers_qty: '1',
      free_days_destination: '',
      carrier: '',
      transshipment: '',
      moneda: 'USD',
      transit_time: '',
      valid_until: '',
      etd: '',
      internal_notes: '',
    })

    setContainerRateLines([])
    setEditingAgentQuoteId(null)
    setAirFreightEntryMode('per_kg')

    await fetchAgentQuotes(selectedQuote.id)
    await fetchQuotations()
    if (!isStillOnSavedQuote()) return

    setHighlightedAgentQuoteId(savedAgentQuote.id)
    agentQuotesSectionRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })

    window.setTimeout(() => {
      setHighlightedAgentQuoteId((current) =>
        current === savedAgentQuote.id ? null : current
      )
    }, 1200)
  }

  const saveAgentQuoteNotes = async (agentQuoteId: string, notes: string | null) => {
    if (!selectedQuote || selectedQuoteLoading || !ensureAgentQuoteCanBeModified()) {
      throw new Error('No se pueden editar las notas de esta tarifa en este momento.')
    }
    const quotationId = selectedQuote.id
    const { data, error } = await supabase
      .from('agent_quotes')
      .update({ internal_notes: notes })
      .eq('id', agentQuoteId)
      .eq('quotation_id', quotationId)
      .select('id, internal_notes')
      .single()

    if (error) throw new Error(error.message)
    if (selectedQuoteIdRef.current !== quotationId) return
    setAgentQuotes((current) => current.map((quote) =>
      quote.id === data.id ? { ...quote, internal_notes: data.internal_notes } : quote
    ))
    if (editingAgentQuoteId === data.id) {
      setAgentForm((current) => ({ ...current, internal_notes: data.internal_notes || '' }))
    }
  }

  const selectAgentQuote = async (agentQuoteId: string, replaceDthc = false) => {
    if (!selectedQuote) return

    if (!ensureQuoteIsEditable()) return

    let selectedAgentQuote = agentQuotes.find((quote) => quote.id === agentQuoteId)

    if (!selectedAgentQuote) {
      const { data, error: agentQuoteError } = await supabase
        .from('agent_quotes')
        .select('*')
        .eq('id', agentQuoteId)
        .single()

      if (agentQuoteError) {
        toast.error(agentQuoteError.message)
        return
      }

      selectedAgentQuote = data
    }

    const shouldPreserveExistingPricing =
      pricingItems.length > 0 &&
      (normalizeText(selectedQuote.quote_type) === 'fcl' ||
        (isAirConsolidatedQuote() &&
          agentQuotes.some((quote) => isSelectedQuote(quote))))
    const selectionChangeType = shouldPreserveExistingPricing
      ? 'Actualizar costos conservando venta'
      : 'Regenerar pricing'
    const reason = await requestChangeReason(selectionChangeType)

    if (reason === null) return

    const currency = selectedAgentQuote.moneda || 'USD'
    const supplier = selectedAgentQuote.agente_nombre || ''
    const containersQty =
      quotationContainers.length > 0
        ? quotationContainers.reduce(
            (sum, container) => sum + Number(container.quantity || 0),
            0
          )
        : Number(selectedAgentQuote.containers_qty || 1)
    const oceanFreight = Number(
      selectedAgentQuote.ocean_freight || selectedAgentQuote.costo || 0
    )
    const exwCost = Number(selectedAgentQuote.exw_cost || 0)
    const isFclSelection =
      normalizeText(selectedQuote.quote_type) === 'fcl'
    // La tabla comparativa FCL es un simulador local: sus ajustes de MBL/profit no
    // se aplican. Cards y Tabla usan siempre los importes guardados en la tarifa;
    // para cambiarlos, Pricing edita la tarifa del agente.
    const mblFee = isFclSelection
      ? getFclMblTotal(selectedAgentQuote)
      : Number(selectedAgentQuote.mbl_fee || 0)
    const agentProfitPerContainer = isFclSelection
      ? Math.max(Number(selectedAgentQuote.profit_per_container || 0) || 0, 0)
      : Number(selectedAgentQuote.profit_per_container || 0)
    const totalProfit = agentProfitPerContainer * containersQty

    const { data: containerRatesData, error: containerRatesError } =
      await supabase
        .from('agent_quote_container_rates')
        .select('*')
        .eq('agent_quote_id', agentQuoteId)
        .order('created_at', { ascending: true })

    if (containerRatesError) {
      toast.error(containerRatesError.message)
      return
    }

    const mblPerContainer =
      containersQty > 0 ? mblFee / containersQty : 0

    const freightDescription = getFreightDescription()
    const chargeableKg =
      Number(selectedAgentQuote.chargeable_weight_kg || 0) || getChargeableKg()
    const airRatePerKg = isAirConsolidatedQuote()
      ? getAgentAirRatePerKg(selectedAgentQuote)
      : 0
    const airFreightNotes =
      isAirConsolidatedQuote() && chargeableKg > 0
        ? `Peso cobrable ${chargeableKg.toFixed(2)} KG × ${selectedAgentQuote.moneda || 'USD'} ${airRatePerKg.toFixed(
            2
          )}/KG.`
        : ''

    const totalFreightWithAgentProfit =
      oceanFreight + mblFee + totalProfit

    const oceanFreightLines = isAirConsolidatedQuote()
      ? [
          {
            quotation_id: selectedQuote.id,
            item_type: 'Flete',
            description: freightDescription,
            cost_amount: isFclSelection
              ? totalFreightWithAgentProfit
              : oceanFreight + mblFee,
            sale_amount: totalFreightWithAgentProfit,
            quantity: 1,
            taxable: false,
            tax_rate: 0,
            tax_amount: 0,
            total_amount: totalFreightWithAgentProfit,
            currency,
            supplier,
            notes: airFreightNotes,
            created_by: profile?.id,
          },
        ]
      : containerRatesData && containerRatesData.length > 0
        ? containerRatesData.map((rate) => {
            const unitAgentCost =
              Number(rate.ocean_freight || 0) +
              agentProfitPerContainer +
              mblPerContainer
            const unitCost = isFclSelection
              ? unitAgentCost
              : Number(rate.ocean_freight || 0) + mblPerContainer
            const unitSale = unitAgentCost

            const quantity = Number(rate.quantity || 1)

            return {
              quotation_id: selectedQuote.id,
              item_type: 'Flete',
              description: `${freightDescription} ${rate.container_type_name}`,
              cost_amount: unitCost,
              sale_amount: unitSale,
              quantity,
              taxable: false,
              tax_rate: 0,
              tax_amount: 0,
              total_amount: unitSale * quantity,
              currency,
              supplier,
              notes: '',
              created_by: profile?.id,
            }
          })
        : [
            {
              quotation_id: selectedQuote.id,
              item_type: 'Flete',
              description: freightDescription,
              cost_amount: isFclSelection
                ? totalFreightWithAgentProfit
                : oceanFreight + mblFee,
              sale_amount: totalFreightWithAgentProfit,
              quantity: 1,
              taxable: false,
              tax_rate: 0,
              tax_amount: 0,
              total_amount: totalFreightWithAgentProfit,
              currency,
              supplier,
              notes: '',
              created_by: profile?.id,
            },
          ]

    const exwLines = exwCost > 0
      ? [
          {
            quotation_id: selectedQuote.id,
            item_type: 'Origen',
            description: 'EXW',
            cost_amount: exwCost,
            sale_amount: exwCost,
            quantity: 1,
            taxable: false,
            tax_rate: 0,
            tax_amount: 0,
            total_amount: exwCost,
            currency,
            supplier,
            notes: '',
            created_by: profile?.id,
          },
        ]
      : []

    const pricingLines = [
      ...oceanFreightLines,
      ...exwLines,
    ]

    // If the UI did not require an explicit reason (reason === ''), provide
    // a default non-empty reason so the RPC validation passes without
    // interrupting the user flow. This preserves auditability while avoiding
    // the post-approval dialog when selecting a tariff to continue a quote.
    const finalReason = reason === '' ? 'Selección de tarifa para continuar cotización' : reason

    const { data: selectionData, error: pricingError } = await supabase.rpc(
      'select_agent_quote_with_dthc',
      {
        p_quotation_id: selectedQuote.id,
        p_agent_quote_id: agentQuoteId,
        p_pricing_lines: pricingLines,
        p_reason: finalReason,
        ...(replaceDthc ? { p_replace_manual_dthc: true } : {}),
      }
    )

    if (pricingError) {
      toast.error(pricingError.message)
      return
    }

    const selection = (selectionData as Array<{
      dthc_warning: string | null
      valid_until: string | null
      preferred_carrier: string | null
      transit_time: string | null
      transshipment: string | null
    }> | null)?.[0]

    patchOpenQuote(selectedQuote.id, {
      valid_until: selection?.valid_until || selectedQuote.valid_until || null,
      preferred_carrier: selection?.preferred_carrier || selectedQuote.preferred_carrier || null,
      transit_time: selection?.transit_time || selectedQuote.transit_time || null,
      transshipment: selection?.transshipment || selectedQuote.transshipment || null,
    })

    toast.success('Tarifa seleccionada')
    await recordChangeReason(selectionChangeType, reason, selectedQuote.id)
    if (selection?.dthc_warning) toast.warning(selection.dthc_warning, { duration: 15000 })

    await fetchQuotations()
    await fetchAgentQuotes(selectedQuote.id)
    await fetchPricingItems(selectedQuote.id)
  }

  const handleDeleteAgentQuote = (agentQuoteId: string) => runExclusive('delete-agent-quote', () => handleDeleteAgentQuoteNow(agentQuoteId))
  const handleDeleteAgentQuoteNow = async (agentQuoteId: string) => {
    if (!selectedQuote) return
    if (!ensureQuoteIsEditable()) return

    const agentQuote = agentQuotes.find((quote) => quote.id === agentQuoteId)

    if (agentQuote && isSelectedQuote(agentQuote)) {
      toast.error('No puedes eliminar la tarifa seleccionada')
      return
    }

    const { error } = await supabase
      .from('agent_quotes')
      .delete()
      .eq('id', agentQuoteId)

    if (error) {
      toast.error('No se pudo eliminar la tarifa')
      return
    }

    toast.success('Tarifa eliminada')
    setDeleteAgentQuoteId(null)
    await fetchAgentQuotes(selectedQuote.id)
  }

  const confirmSelectRate = async () => {
    if (!selectedRateForConfirm || selectingRate) return

    setSelectingRate(true)

    try {
      await selectAgentQuote(selectedRateForConfirm.id, replaceManualDthc)
    } finally {
      setSelectingRate(false)
      setConfirmSelectRateOpen(false)
      setReplaceManualDthc(false)
      setSelectedRateForConfirm(null)
    }
  }

  const savePricingItem = () => runExclusive('pricing-item', savePricingItemNow)
  const savePricingItemNow = async () => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    if (!ensureQuoteIsEditable()) return

    if (!pricingForm.description.trim()) {
      toast.error('La descripción es obligatoria')
      return
    }

    const newCost = Number(pricingForm.cost_amount || 0)
    const newSale = Number(pricingForm.sale_amount || 0)
    if (!(quantity > 0) || !Number.isFinite(newCost) || newCost < 0 || !Number.isFinite(newSale) || newSale < 0) {
      toast.error('Revisa la cantidad (mayor a cero), el costo y la venta (no negativos).')
      return
    }

    const existingCurrencies = getPricingCurrencies(pricingItems)
    if (existingCurrencies.length > 0 && !existingCurrencies.includes(pricingForm.currency)) {
      toast.error(`Las líneas de esta cotización están en ${existingCurrencies.join(', ')}. Agrega el cargo en la misma moneda.`)
      return
    }

    const reason = await requestChangeReason('Agregar cargo adicional')

    if (reason === null) return

    const { error } = await supabase.from('pricing_items').insert([
      {
        quotation_id: selectedQuote.id,
        item_type: pricingForm.item_type,
        description: pricingForm.description.trim(),
        cost_amount: newCost,
        sale_amount: newSale,
        quantity: quantity,
        taxable: pricingForm.taxable,
        tax_rate: pricingForm.taxable ? defaultTaxRate : 0,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        currency: pricingForm.currency,
        supplier: pricingForm.supplier,
        notes: pricingForm.notes,
        created_by: profile?.id,
      },
    ])

    if (error) {
      toast.error(error.message)
      return
    }

    toast.success('Línea de pricing agregada')
    await recordChangeReason('Agregar cargo adicional', reason, selectedQuote.id)
    if (selectedQuoteIdRef.current !== selectedQuote.id) return

    setPricingForm({
      item_type: 'Flete',
      description: '',
      cost_amount: '',
      sale_amount: '',
      quantity: '1',
      taxable: false,
      currency: 'USD',
      supplier: '',
      notes: '',
    })

    await fetchPricingItems(selectedQuote.id)
  }

  const applyPricingLineTemplate = async (rows: PricingItemInsert[], template: PricingLineTemplate) => {
    const result = await runExclusive('pricing-template', async () => {
      if (!selectedQuote || !ensureQuoteIsEditable() || rows.length === 0) return false
      const quotationId = selectedQuote.id
      const reason = await requestChangeReason('Aplicar plantilla de cargos')
      if (reason === null) return false

      // Un solo INSERT: o entran todas las líneas o ninguna.
      const { error } = await supabase.from('pricing_items').insert(rows)
      if (error) {
        toast.error('No se pudieron agregar los cargos de la plantilla.', { description: error.message })
        return false
      }

      toast.success(`${rows.length} ${rows.length === 1 ? 'cargo agregado' : 'cargos agregados'} desde "${template.name}"`)
      await recordChangeReason('Aplicar plantilla de cargos', reason, quotationId)
      await createActivityLog({
        module: 'quotations',
        action: 'pricing_template_applied',
        entityType: 'quotation',
        entityId: quotationId,
        description: `Se aplicó la plantilla "${template.name}" a la cotización ${selectedQuote.quotation_number}`,
        metadata: { templateId: template.id, lines: rows.map(row => row.description) },
      })
      if (selectedQuoteIdRef.current === quotationId) await fetchPricingItems(quotationId)
      return true
    })
    return result === true
  }

  const resetMiamiChargeForm = () => {
    setMiamiChargeForm({
      description: '',
      category: 'freight',
      sale_amount: '',
      taxable: false,
      supplier: defaultSupplierName,
      notes: '',
    })
  }

  const saveMiamiCharge = async () => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    if (!ensureQuoteIsEditable()) return

    if (!miamiChargeForm.description.trim()) {
      toast.error('La descripcion es obligatoria')
      return
    }

    const saleAmount = Number(miamiChargeForm.sale_amount || 0)

    if (saleAmount <= 0) {
      toast.error('La venta debe ser mayor a cero')
      return
    }

    const reason = await requestChangeReason('Agregar cargo operativo Miami')

    if (reason === null) return

    const taxAmount = calculateTaxAmount(
      miamiChargeForm.taxable,
      saleAmount,
      defaultTaxRate
    )
    const totalAmount = saleAmount + taxAmount

    try {
      setSavingMiamiCharge(true)

      const { error } = await supabase.from('pricing_items').insert([
        {
          quotation_id: selectedQuote.id,
          item_type: miamiChargeForm.category,
          description: miamiChargeForm.description.trim(),
          cost_amount: 0,
          sale_amount: saleAmount,
          quantity: 1,
          taxable: miamiChargeForm.taxable,
          tax_rate: miamiChargeForm.taxable ? defaultTaxRate : 0,
          tax_amount: taxAmount,
          total_amount: totalAmount,
          currency: 'USD',
          supplier: miamiChargeForm.supplier.trim() || defaultSupplierName,
          notes: miamiChargeForm.notes.trim(),
          created_by: profile?.id,
        },
      ])

      if (error) {
        toast.error(error.message)
        return
      }

      toast.success('Cargo operativo agregado')
      await recordChangeReason('Agregar cargo operativo Miami', reason, selectedQuote.id)
      await createActivityLog({
        module: 'quotations',
        action: 'pricing_item_added',
        entityType: 'quotation',
        entityId: selectedQuote.id,
        description: `Se agregó un cargo a la cotización ${selectedQuote.quotation_number}`,
        metadata: {
          description: miamiChargeForm.description,
          itemType: miamiChargeForm.category,
          amount: Number(miamiChargeForm.sale_amount || 0),
          taxable: miamiChargeForm.taxable,
        },
      })

      resetMiamiChargeForm()
      setShowAddChargeModal(false)

      await fetchPricingItems(selectedQuote.id)
    } finally {
      setSavingMiamiCharge(false)
    }
  }

  const saveCargoLines = async () => {
    if (!selectedQuote?.id) return

    if (!ensureQuoteIsEditable()) return

    setSavingCargo(true)

    const rows = cargoLines
      .filter((line) => Number(line.quantity || 0) > 0)
      .map((line) => ({
        quantity: Number(line.quantity || 0),
        package_type: line.package_type || 'Caja',
        length: Number(line.length || 0),
        width: Number(line.width || 0),
        height: Number(line.height || 0),
        dimension_unit: line.dimension_unit || 'in',
        weight_lbs: Number(line.weight_lbs || 0),
        ft3: calculateCargoLineFt3(line),
        cbm: calculateCargoLineCbm(line),
      }))

    const { error: quoteError } = await supabase.rpc(
      'replace_quotation_cargo_with_totals',
      {
        p_quotation_id: selectedQuote.id,
        p_cargo_lines: rows,
        p_peso_lbs: totalCargoLbs || null,
        p_peso_kg: totalCargoKg || null,
        p_volumen_ft3: totalCargoFt3 || null,
        p_volumen_cbm: totalCargoCbm || null,
      }
    )

    setSavingCargo(false)

    if (quoteError) {
      toast.error(quoteError.message || 'No se pudo guardar el detalle de carga')
      return
    }

    patchOpenQuote(selectedQuote.id, {
      peso_lbs: totalCargoLbs || null,
      peso_kg: totalCargoKg || null,
      volumen_ft3: totalCargoFt3 || null,
      volumen_cbm: totalCargoCbm || null,
    })

    toast.success('Detalle de carga actualizado')
    await createActivityLog({
      module: 'quotations',
      action: 'cargo_updated',
      entityType: 'quotation',
      entityId: selectedQuote.id,
      description: `Se actualizó el detalle de carga de la cotización ${selectedQuote.quotation_number}`,
      metadata: {
        totalCargoLbs,
        totalCargoKg,
        totalCargoFt3,
        totalCargoCbm,
        lines: cargoLines.length,
      },
    })

    await loadCargoLines()
  }

  /** Venta, ISV y total de una línea recalculada, respetando si la línea es gravable. */
  const buildRecalculatedAmounts = (
    line: { taxable?: boolean | null; tax_rate?: number | string | null; quantity?: number | string | null },
    saleAmount: number
  ) => {
    const taxable = Boolean(line.taxable)
    const taxRate = taxable
      ? normalizeTaxRatePercent(line.tax_rate ?? defaultTaxRate)
      : 0
    const quantity = Number(line.quantity || 1)
    const taxAmount = calculateTaxAmount(taxable, saleAmount * quantity, taxRate)
    return {
      sale_amount: saleAmount,
      tax_rate: taxRate,
      tax_amount: taxAmount,
      total_amount: saleAmount * quantity + taxAmount,
    }
  }

  const recalculateMiamiLclPricing = async () => {
    if (!selectedQuote?.id) return

    if (!ensureQuoteIsEditable()) return

    if (selectedQuote.service_product !== 'miami_lcl') {
      toast.error('El recálculo automático está disponible para Miami LCL')
      return
    }

    if (!selectedQuote.miami_rate_destination || !hasMiamiFreightRates(clientRates, 'miami_lcl')) {
      toast.error('Confirma el destino tarifario en la cotización y configura sus tarifas antes de recalcular.')
      return
    }
    const result = calculateMiamiLcl({
      ft3: totalCargoFt3,
      lbs: totalCargoLbs,
      rateFt3: getRateAmount('lcl_maritimo_sps_ft3'),
      rateLbs: getRateAmount('lcl_maritimo_sps_lbs'),
      minimumSmall: getRateAmount('small_maritimo_min_lcl_1000_lbs_45_ft3'),
      minimumLarge: getRateAmount('minimo_maritimo_2mil_lbs_90_ft3'),
    })

    const bunkerRule = surchargeRules.find((rule) => rule.code === BUNKER_CODE)

    const bunkerAmount = bunkerRule
      ? Math.max(
          totalCargoLbs * Number(bunkerRule.rate_per_lbs || 0),
          totalCargoFt3 * Number(bunkerRule.rate_per_ft3 || 0),
          Number(bunkerRule.minimum_amount || 0)
        )
      : 0

    const freightLine = findMiamiFreightItem(pricingItems, 'miami_lcl')
    if (!freightLine) {
      toast.error('No se encontró la línea «Flete Miami LCL» de esta cotización.', {
        description: 'Agrega el flete como cargo o regenera la cotización Miami antes de recalcular.',
      })
      return
    }

    const { error: freightError } = await supabase
      .from('pricing_items')
      .update({
        ...buildRecalculatedAmounts(freightLine, result.oceanFreight),
        notes: `Recalculado: FT3 ${totalCargoFt3.toFixed(
          2
        )} / LBS ${totalCargoLbs.toFixed(0)}.`,
      })
      .eq('id', freightLine.id)
      .eq('quotation_id', selectedQuote.id)
      .select('id')
      .single()

    if (freightError) {
      toast.error('No se pudo recalcular el flete Miami LCL')
      return
    }

    let bunkerMissing = false
    if (bunkerRule) {
      const bunkerLine = pricingItems.find((item) => item.rate_code === BUNKER_CODE)
      if (!bunkerLine) {
        bunkerMissing = true
      } else {
        const { error: bunkerError } = await supabase
          .from('pricing_items')
          .update({
            ...buildRecalculatedAmounts(bunkerLine, bunkerAmount),
            notes: `Recalculado: MAX(lbs x ${Number(
              bunkerRule.rate_per_lbs || 0
            )}, ft3 x ${Number(
              bunkerRule.rate_per_ft3 || 0
            )}, mínimo ${Number(bunkerRule.minimum_amount || 0)}).`,
          })
          .eq('id', bunkerLine.id)
          .eq('quotation_id', selectedQuote.id)
          .select('id')
          .single()

        if (bunkerError) {
          // El flete ya quedó guardado: refrescar para no mostrar valores viejos.
          toast.error('El flete Miami LCL se recalculó, pero el Bunker no se pudo actualizar.', {
            description: 'La línea de Bunker conserva su valor anterior. Vuelve a recalcular o ajústala manualmente.',
            duration: 15000,
          })
          await fetchPricingItems(selectedQuote.id)
          return
        }
      }
    } else {
      const { error: bunkerDeleteError } = await supabase
        .from('pricing_items')
        .delete()
        .eq('quotation_id', selectedQuote.id)
        .eq('rate_code', BUNKER_CODE)

      if (bunkerDeleteError) {
        toast.error('El flete Miami LCL se recalculó, pero no se pudo quitar el Bunker desactivado.', {
          description: 'Elimina la línea de Bunker manualmente o vuelve a recalcular.',
          duration: 15000,
        })
        await fetchPricingItems(selectedQuote.id)
        return
      }
    }

    if (bunkerMissing) {
      toast.warning('Flete recalculado. La cotización no tiene línea de Bunker, así que no se actualizó.', {
        description: 'Si corresponde, agrégalo como cargo.',
      })
    } else {
      toast.success(bunkerRule ? 'Flete y Bunker recalculados' : 'Flete recalculado')
    }
    await createActivityLog({
      module: 'quotations',
      action: 'miami_lcl_recalculated',
      entityType: 'quotation',
      entityId: selectedQuote.id,
      description: `Se recalculó flete y bunker de la cotización ${selectedQuote.quotation_number}`,
      metadata: {
        totalCargoLbs,
        totalCargoFt3,
        oceanFreight: result.oceanFreight,
        bunkerAmount,
      },
    })

    await fetchPricingItems(selectedQuote.id)
  }

  const recalculateMiamiAirPricing = async () => {
    if (!selectedQuote?.id) return

    if (!ensureQuoteIsEditable()) return

    const airRate = getRateAmount('consolidado_aereo_kg')
    if (!selectedQuote.miami_rate_destination || !hasMiamiFreightRates(clientRates, 'miami_air')) {
      toast.error('Confirma el destino tarifario en la cotización y configura sus tarifas antes de recalcular.')
      return
    }
    const weights = getAirConsolidatedWeights()
    const result = calculateMiamiAir(weights.actualWeightKg, totalCargoCbm || Number(selectedQuote.volumen_cbm || 0), airRate, surchargeRules)
    const airFreight = result.freight

    const airFreightLine = findMiamiFreightItem(pricingItems, 'miami_air')
    if (!airFreightLine) {
      toast.error('No se encontró la línea «Flete Miami Aéreo Consolidado» de esta cotización.', {
        description: 'Agrega el flete como cargo o regenera la cotización Miami antes de recalcular.',
      })
      return
    }

    const { error } = await supabase
      .from('pricing_items')
      .update({
        ...buildRecalculatedAmounts(airFreightLine, airFreight),
        notes: `Recalculado: KG facturable ${result.chargeableWeightKg.toFixed(
          2
        )} x tarifa USD ${airRate.toFixed(2)}.`,
      })
      .eq('id', airFreightLine.id)
      .eq('quotation_id', selectedQuote.id)
      .select('id')
      .single()

    if (error) {
      toast.error('No se pudo recalcular el flete Miami Aéreo')
      return
    }

    await createActivityLog({
      module: 'quotations',
      action: 'miami_air_recalculated',
      entityType: 'quotation',
      entityId: selectedQuote.id,
      description: `Se recalculó flete Miami Aéreo de la cotización ${selectedQuote.quotation_number}`,
      metadata: {
        totalCargoKg,
        airRate,
        airFreight,
      },
    })

    toast.success('Flete Miami Aéreo recalculado')
    await fetchPricingItems(selectedQuote.id)
  }

  const recalculateMiamiPricing = () => runExclusive('miami-recalc', recalculateMiamiPricingNow)
  const recalculateMiamiPricingNow = async () => {
    if (!selectedQuote?.id) return

    if (selectedQuote.service_product === 'miami_lcl') {
      await recalculateMiamiLclPricing()
    }

    if (selectedQuote.service_product === 'miami_air') {
      await recalculateMiamiAirPricing()
    }
  }

  const deletePricingItem = async (itemId: string) => {
    if (!ensureQuoteIsEditable()) return false

    const reason = await requestChangeReason('Eliminar línea de cotización')

    if (reason === null) return false

    const { error } = await supabase
      .from('pricing_items')
      .delete()
      .eq('id', itemId)

    if (error) {
      toast.error(error.message)
      return false
    }

    if (selectedQuote) {
      await fetchPricingItems(selectedQuote.id)
    }

    toast.success('Línea de cotización eliminada')
    await recordChangeReason('Eliminar línea de cotización', reason, selectedQuote?.id)
    return true
  }

  const confirmDeletePricingItem = async () => {
    if (!deletePricingItemId || deletingPricingItem) return

    setDeletingPricingItem(true)

    try {
      const deleted = await deletePricingItem(deletePricingItemId)

      if (deleted) {
        setDeletePricingItemId(null)
      }
    } finally {
      setDeletingPricingItem(false)
    }
  }

  const formatEditableMoney = (value: unknown) =>
    Number(value || 0).toFixed(2)

  const startEditingPricingItem = (item: any) => {
    if (!ensureQuoteIsEditable()) return
    if (item.insurance_certificate) {
      setInsuranceCertificatesOpen(true)
      return
    }

    setEditingPricingItemId(item.id)

    setEditingPricingItemForm({
      item_type: item.item_type || 'Otro',
      description: item.description || '',
      quantity: item.quantity || 1,
      sale_amount: formatEditableMoney(item.sale_amount),
      cost_amount: formatEditableMoney(item.cost_amount),
      taxable: Boolean(item.taxable),
      provider: item.provider || item.supplier || '',
      notes: item.notes || '',
    })
  }

  const cancelEditingPricingItem = () => {
    setEditingPricingItemId(null)
    setEditingPricingItemForm(null)
  }

  const updatePricingItem = (item: { id: string }) => runExclusive('pricing-item-update', () => updatePricingItemNow(item))
  const updatePricingItemNow = async (item: any) => {
    if (!selectedQuote) return
    if (!editingPricingItemForm) return
    if (!ensureQuoteIsEditable()) return

    const editedQuantity = Number(editingPricingItemForm.quantity)
    const editedCost = Number(editingPricingItemForm.cost_amount || 0)
    const editedSale = Number(editingPricingItemForm.sale_amount || 0)
    if (!String(editingPricingItemForm.description || '').trim()) {
      toast.error('La descripción es obligatoria')
      return
    }
    if (!(editedQuantity > 0) || !Number.isFinite(editedCost) || editedCost < 0 || !Number.isFinite(editedSale) || editedSale < 0) {
      toast.error('Revisa la cantidad (mayor a cero), el costo y la venta (no negativos).')
      return
    }

    const reason = await requestChangeReason('Modificar línea de cotización')

    if (reason === null) return

    const quantity = Number(editingPricingItemForm.quantity || 1)
    const saleAmount = Number(editingPricingItemForm.sale_amount || 0)
    const subtotal = saleAmount * quantity
    const taxable = Boolean(editingPricingItemForm.taxable)
    const taxAmount = calculateTaxAmount(taxable, subtotal, defaultTaxRate)
    const totalAmount = subtotal + taxAmount

    const { error } = await supabase
      .from('pricing_items')
      .update({
        item_type: editingPricingItemForm.item_type || 'Otro',
        description: editingPricingItemForm.description,
        quantity,
        cost_amount: Number(editingPricingItemForm.cost_amount || 0),
        sale_amount: saleAmount,
        taxable,
        tax_rate: taxable ? defaultTaxRate : 0,
        supplier: editingPricingItemForm.provider,
        notes: editingPricingItemForm.notes,
        tax_amount: taxAmount,
        total_amount: totalAmount,
      })
      .eq('id', item.id)

    if (error) {
      toast.error(error.message)
      return
    }

    // Solo cierra la edición si sigue siendo esta línea (el usuario pudo cambiar
    // de cotización o empezar otra edición mientras se guardaba).
    if (selectedQuoteIdRef.current === selectedQuote.id && editingPricingItemIdRef.current === item.id) {
      setEditingPricingItemId(null)
      setEditingPricingItemForm(null)
    }
    toast.success('Línea actualizada')
    await recordChangeReason('Modificar línea de cotización', reason, selectedQuote.id)

    await fetchPricingItems(selectedQuote.id)
  }

  const getOperationalImpact = async (
    selectedAgentQuote: AgentQuote | null
  ): Promise<OperationalImpact | null> => {
    if (!selectedQuote?.id) return null

    const quoteStatus = selectedQuote.status || 'Borrador'

    const { data: shippingInstructions, error: siError } = await supabase
      .from('shipping_instructions')
      .select(
        'id, routing_number, agent_name, agent_contact, agent_email'
      )
      .eq('quotation_id', selectedQuote.id)

    if (siError) {
      toast.error(siError.message)
      return null
    }

    const shippingInstructionIds = (shippingInstructions || []).map((item) => item.id)
    let bookings: OperationalBookingSnapshot[] = []

    if (shippingInstructionIds.length > 0) {
      const { data: bookingsData, error: bookingsError } = await supabase
        .from('bookings')
        .select(`
          id,
          shipping_instruction_id,
          booking_number,
          carrier_booking,
          master_bl,
          house_bl,
          carrier,
          vessel_name,
          voyage,
          etd,
          eta,
          actual_etd,
          actual_eta,
          tracking_url,
          shipment_status,
          estimated_transit_days,
          free_days,
          bills_of_lading (
            id
          )
        `)
        .in('shipping_instruction_id', shippingInstructionIds)

      if (bookingsError) {
        toast.error(bookingsError.message)
        return null
      }

      bookings = (bookingsData || []) as OperationalBookingSnapshot[]
    }

    const isRepricing = isWonRepricing(quoteStatus, selectedQuote.repricing_return_status)

    if (!isRepricing) return null

    const shippingInstruction = shippingInstructions?.[0] || null
    const carrier = selectedAgentQuote?.carrier || selectedQuote.preferred_carrier || null
    const agentName = firstFilledValue(
      selectedAgentQuote?.agent_name,
      selectedAgentQuote?.agente_nombre,
      selectedAgentQuote?.agent,
      selectedQuote.agent_name,
      selectedQuote.agente_nombre,
      null
    )
    const agentContact = firstFilledValue(
      selectedAgentQuote?.agent_contact,
      selectedAgentQuote?.contact,
      selectedQuote.agent_contact,
      null
    )
    const agentEmail = firstFilledValue(
      selectedAgentQuote?.agent_email,
      selectedAgentQuote?.email,
      selectedQuote.agent_email,
      null
    )
    const etd = selectedAgentQuote?.etd || selectedQuote.etd || null
    const transitDays = toOptionalNumber(
      firstFilledValue(
        selectedAgentQuote?.transit_time,
        selectedAgentQuote?.transit,
        selectedQuote.transit_time
      )
    )
    const freeDays = firstFilledValue(
      selectedAgentQuote?.free_days_destination,
      selectedAgentQuote?.free_days,
      selectedAgentQuote?.dias_libres
    )
    const transshipment =
      selectedAgentQuote?.transshipment ||
      selectedAgentQuote?.transbordo ||
      selectedQuote.transshipment ||
      null

    const previousCarrier =
      summarizeBookingValues(bookings, (booking) => booking.carrier) ||
      selectedQuote.preferred_carrier ||
      null
    const previousAgentName =
      shippingInstruction?.agent_name || selectedQuote.agent_name || null
    const previousAgentContact =
      shippingInstruction?.agent_contact || selectedQuote.agent_contact || null
    const previousAgentEmail =
      shippingInstruction?.agent_email || selectedQuote.agent_email || null
    const previousEtd =
      summarizeBookingValues(
        bookings,
        (booking) => booking.etd,
        (value) => formatDisplayDate(String(value))
      ) ||
      (selectedQuote.etd ? formatDisplayDate(selectedQuote.etd) : null)
    const previousTransit =
      summarizeBookingValues(
        bookings,
        (booking) => booking.estimated_transit_days
      ) ||
      firstFilledValue(selectedQuote.transit_time)
    const previousFreeDays =
      summarizeBookingValues(bookings, (booking) => booking.free_days) ||
      firstFilledValue(
        selectedQuote.free_days_destination,
        selectedQuote.free_days,
        selectedQuote.dias_libres
      )
    const previousTransshipment = selectedQuote.transshipment || null

    return {
      isRepricing,
      hasShippingInstruction: shippingInstructionIds.length > 0,
      shippingInstruction,
      shippingInstructionIds,
      bookings,
      confirmedBookings: bookings.filter(hasConfirmedBookingData),
      changes: [
        {
          label: 'Agente',
          previousValue: displayOperationalValue(previousAgentName),
          newValue: displayOperationalValue(agentName),
        },
        {
          label: 'Contacto',
          previousValue: displayOperationalValue(previousAgentContact),
          newValue: displayOperationalValue(agentContact),
        },
        {
          label: 'Email',
          previousValue: displayOperationalValue(previousAgentEmail),
          newValue: displayOperationalValue(agentEmail),
        },
        {
          label: 'Carrier',
          previousValue: displayOperationalValue(previousCarrier),
          newValue: displayOperationalValue(carrier),
        },
        {
          label: 'ETD',
          previousValue: previousEtd || 'N/A',
          newValue: etd ? formatDisplayDate(etd) : 'N/A',
        },
        {
          label: 'Tránsito',
          previousValue: displayOperationalValue(previousTransit),
          newValue: displayOperationalValue(transitDays),
        },
        {
          label: 'Días libres',
          previousValue: displayOperationalValue(previousFreeDays),
          newValue: displayOperationalValue(freeDays),
        },
        {
          label: 'Transbordo',
          previousValue: displayOperationalValue(previousTransshipment),
          newValue: displayOperationalValue(transshipment),
        },
      ],
      newValues: {
        carrier,
        agentName:
          agentName === null || agentName === undefined
            ? null
            : String(agentName),
        agentContact:
          agentContact === null || agentContact === undefined
            ? null
            : String(agentContact),
        agentEmail:
          agentEmail === null || agentEmail === undefined
            ? null
            : String(agentEmail),
        etd,
        transitDays,
        freeDays,
        transshipment,
      },
    }
  }

  const getPersistedFinancialTotals = (quote: any): FinancialTotalsSnapshot | null => {
    const fields = [
      quote?.total_cost,
      quote?.total_sale,
      quote?.profit_amount,
      quote?.gp_percentage,
    ]

    if (fields.some((value) => value === null || value === undefined || value === '')) {
      return null
    }

    const snapshot = {
      total_cost: Number(quote.total_cost),
      total_sale: Number(quote.total_sale),
      profit_amount: Number(quote.profit_amount),
      gp_percentage: Number(quote.gp_percentage),
    }

    if (Object.values(snapshot).some((value) => !Number.isFinite(value))) {
      return null
    }

    return snapshot
  }

  const getFinancialDelta = (
    previous: FinancialTotalsSnapshot,
    next: FinancialTotalsSnapshot
  ): FinancialTotalsSnapshot => ({
    total_cost: next.total_cost - previous.total_cost,
    total_sale: next.total_sale - previous.total_sale,
    profit_amount: next.profit_amount - previous.profit_amount,
    gp_percentage: next.gp_percentage - previous.gp_percentage,
  })

  const shouldCreateFinancialSnapshot = (
    quote: any,
    oldStatus: string,
    isRepricing: boolean
  ) => {
    const snapshotStatuses = [
      'Pricing Aprobado',
      'Enviada al Cliente',
      'Ganada',
    ]

    return (
      Boolean(getPersistedFinancialTotals(quote)) &&
      (snapshotStatuses.includes(oldStatus) || isRepricing)
    )
  }

  const buildFinancialSnapshotMetadata = (
    previous: FinancialTotalsSnapshot,
    next: FinancialTotalsSnapshot,
    reason: string | undefined,
    changeType: string
  ) => ({
    reason: reason || null,
    change_type: changeType,
    previous_totals: previous,
    new_totals: next,
    delta: getFinancialDelta(previous, next),
  })

  const executeApprovePricing = async (
    reason?: string,
    operationalSyncMode?: OperationalSyncMode
  ): Promise<boolean> => {
    if (!selectedQuote) return false

    const oldStatus = selectedQuote.status || 'Borrador'
    const activeAgentQuote = agentQuotes.find((quote) => quote.is_selected) || null
    const impact = await getOperationalImpact(activeAgentQuote)
    if (isWonRepricing(oldStatus, selectedQuote.repricing_return_status) && !impact) return false
    const hasPendingCommercialOptionSelection = requiresNewCommercialOptionSelection(commercialOptions, activeAgentQuote?.id)
    const isCommercialOptionRepricing = Boolean(
      impact?.isRepricing && hasPendingCommercialOptionSelection
    )
    const shouldAskOperationalAction =
      impact &&
      (impact.hasShippingInstruction || impact.bookings.length > 0) &&
      !isCommercialOptionRepricing &&
      !operationalSyncMode

    if (shouldAskOperationalAction) {
      setOperationalImpact(impact)
      setPendingOperationalApproval({ reason })
      setOperationalImpactDialogOpen(true)
      return false
    }

    const isRepricing = Boolean(impact?.isRepricing)
    const closesRepricing = isRepricing && !isCommercialOptionRepricing
    const nextStatus = closesRepricing ? 'Ganada' : 'Pricing Aprobado'
    const isReapproval = oldStatus === 'Pricing Aprobado'
    const previousFinancialTotals = shouldCreateFinancialSnapshot(
      selectedQuote,
      oldStatus,
      isRepricing
    )
      ? getPersistedFinancialTotals(selectedQuote)
      : null
    let newFinancialTotals: FinancialTotalsSnapshot | null = null
    const getFinancialSnapshotMetadata = (changeType: string) =>
      previousFinancialTotals && newFinancialTotals
        ? buildFinancialSnapshotMetadata(
            previousFinancialTotals,
            newFinancialTotals,
            reason,
            changeType
          )
        : {
            reason: reason || null,
            change_type: changeType,
          }

    if (!closesRepricing && !isReapproval && !canTransition(oldStatus, nextStatus)) {
      toast.error(`Transicion no permitida: ${oldStatus} a ${nextStatus}`)
      return false
    }

    let updatedQuote
    try {
      updatedQuote = await transitionQuotation(supabase, selectedQuote, nextStatus, {
        reason,
        syncOperation: operationalSyncMode === 'sync' && closesRepricing,
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo aprobar pricing')
      return false
    }
    newFinancialTotals = previousFinancialTotals ? getPersistedFinancialTotals(updatedQuote) : null

    await createActivityLog({
      module: 'pricing',
      action: 'pricing_approved',
      entityType: 'quotation',
      entityId: selectedQuote.id,
      description: `Pricing aprobó la cotización ${
        selectedQuote.quotation_number || selectedQuote.id
      }`,
      metadata: getFinancialSnapshotMetadata('pricing_approved'),
    })

    if (closesRepricing && operationalSyncMode) {
      const repricingAction =
        operationalSyncMode === 'sync'
          ? 'repricing_approved_with_operational_sync'
          : 'repricing_approved_without_operational_sync'

      await createActivityLog({
        module: 'pricing',
        action: repricingAction,
        entityType: 'quotation',
        entityId: selectedQuote.id,
        description:
          operationalSyncMode === 'sync'
            ? `Repricing aprobado y sincronizado con operación para ${
                selectedQuote.quotation_number || selectedQuote.id
              }`
            : `Repricing aprobado sin actualizar operación para ${
                selectedQuote.quotation_number || selectedQuote.id
              }`,
        metadata: {
          ...getFinancialSnapshotMetadata(repricingAction),
          previous_status: oldStatus,
          new_status: nextStatus,
          has_shipping_instruction: impact?.hasShippingInstruction || false,
          bookings_count: impact?.bookings.length || 0,
          confirmed_bookings_count: impact?.confirmedBookings.length || 0,
        },
      })
    }

    if (isCommercialOptionRepricing) {
      await createActivityLog({
        module: 'pricing',
        action: 'repricing_options_approved_for_client',
        entityType: 'quotation',
        entityId: selectedQuote.id,
        description: `Repricing aprobado para enviar opciones al cliente en ${
          selectedQuote.quotation_number || selectedQuote.id
        }`,
        metadata: {
          ...getFinancialSnapshotMetadata('repricing_options_approved_for_client'),
          previous_status: oldStatus,
          new_status: nextStatus,
          commercial_options_count: commercialOptions.length,
          operational_sync_deferred: true,
        },
      })
    }

    if (selectedQuote.created_by) {
      await createNotification({
        userId: selectedQuote.created_by,
        title: 'Pricing aprobado',
        message: `La cotización ${
          selectedQuote.quotation_number || ''
        } fue aprobada por Pricing.`,
        type: 'success',
      })
    }

    toast.success(
      isCommercialOptionRepricing
        ? 'Repricing aprobado. Envía las opciones y registra la elección del cliente.'
        : isRepricing
          ? 'Repricing aprobado. La cotización volvió a Ganada.'
          : 'Pricing aprobado correctamente'
    )

    await fetchPricingItems(selectedQuote.id)
    await fetchQuotations()

    setSelectedQuote((current: any) =>
      current?.id === selectedQuote.id ? { ...current, ...updatedQuote } : current
    )

    return true
  }

  const saveClientNotes = () => runExclusive('client-notes', saveClientNotesNow)
  const saveClientNotesNow = async () => {
    if (!selectedQuote?.id) return

    // Se capturan cotización y texto enviados: la respuesta puede llegar después
    // de cambiar de cotización o de seguir escribiendo.
    const quotationId = selectedQuote.id
    const sentNotes = clientNotes

    const { data, error } = await supabase
      .from('quotations')
      .update({
        client_notes: sentNotes,
      })
      .eq('id', quotationId)
      .select('id, client_notes')
      .single()

    if (error) {
      toast.error(error.message || 'No se pudieron guardar las observaciones')
      return
    }

    if (!data) {
      toast.error('No se confirmó el guardado de observaciones')
      return
    }

    setQuotations((prev) =>
      prev.map((quote) =>
        quote.id === quotationId
          ? { ...quote, client_notes: data.client_notes }
          : quote
      )
    )

    if (selectedQuoteIdRef.current === quotationId) {
      patchOpenQuote(quotationId, { client_notes: data.client_notes })
      // Solo normaliza el texto si el usuario no siguió editando mientras se guardaba.
      setClientNotes((current) => (current === sentNotes ? data.client_notes || '' : current))
    }

    toast.success(
      selectedQuoteIdRef.current === quotationId
        ? 'Observaciones guardadas'
        : `Observaciones guardadas en ${selectedQuote.quotation_number || 'la cotización anterior'}`
    )
  }

  const saveCurrentPricingAsOption = async ({
    label,
    isRecommended,
    clientNotes: optionClientNotes,
    optionId,
  }: {
    label: string
    isRecommended: boolean
    clientNotes: string
    optionId?: string
  }): Promise<boolean> => {
    if (!selectedQuote?.id || savingCommercialOption) return false
    if (!ensureQuoteIsEditable()) return false

    setSavingCommercialOption(true)

    try {
      const { data, error } = await supabase.rpc(
        'save_current_pricing_as_option_v2',
        {
          p_quotation_id: selectedQuote.id,
          p_label: label.trim() || null,
          p_is_recommended: isRecommended,
          p_option_id: optionId || null,
          p_client_notes: optionClientNotes,
        }
      )

      if (error) {
        toast.error(error.message)
        return false
      }

      const saved = Array.isArray(data) ? data[0] : data
      toast.success(
        optionId
          ? `Opción ${saved?.option_code || ''} actualizada`
          : `Opción ${saved?.option_code || ''} guardada`
      )
      await fetchCommercialOptions(selectedQuote.id)
      return true
    } finally {
      setSavingCommercialOption(false)
    }
  }

  const updateDraftCommercialOptionDetails = async ({
    optionId,
    label,
    isRecommended,
    clientNotes: optionClientNotes,
  }: {
    optionId: string
    label: string
    isRecommended: boolean
    clientNotes: string
  }): Promise<boolean> => {
    if (!selectedQuote?.id || savingCommercialOption) return false
    if (!ensureQuoteIsEditable()) return false

    setSavingCommercialOption(true)
    try {
      const { error } = await supabase.rpc(
        'update_draft_quotation_option_details',
        {
          p_option_id: optionId,
          p_label: label.trim(),
          p_is_recommended: isRecommended,
          p_client_notes: optionClientNotes,
        }
      )

      if (error) {
        toast.error(error.message)
        return false
      }

      toast.success('Detalles de la opción actualizados')
      await fetchCommercialOptions(selectedQuote.id)
      return true
    } finally {
      setSavingCommercialOption(false)
    }
  }

  const viewSourceAgentQuote = (agentQuoteId: string) => {
    if (!agentQuotes.some((quote) => quote.id === agentQuoteId)) {
      toast.error('No se encontró la tarifa de origen vinculada a esta opción')
      return
    }

    setAgentQuotesViewMode('cards')
    setHighlightedAgentQuoteId(agentQuoteId)

    window.setTimeout(() => {
      const sourceCard = document.getElementById(`agent-quote-${agentQuoteId}`)
      const scrollTarget = sourceCard || agentQuotesSectionRef.current
      scrollTarget?.scrollIntoView({
        behavior: 'smooth',
        block: sourceCard ? 'center' : 'start',
      })
    }, 50)

    window.setTimeout(() => {
      setHighlightedAgentQuoteId((current) =>
        current === agentQuoteId ? null : current
      )
    }, 2200)
  }

  const deleteDraftCommercialOption = async (optionId: string) => {
    if (!selectedQuote?.id || savingCommercialOption) return

    setSavingCommercialOption(true)
    try {
      const { error } = await supabase.rpc('delete_draft_quotation_option', {
        p_option_id: optionId,
      })

      if (error) {
        toast.error(error.message)
        return
      }

      toast.success('Opción eliminada')
      await fetchCommercialOptions(selectedQuote.id)
    } finally {
      setSavingCommercialOption(false)
    }
  }

  const getNormalizedPdfCargoLines = () =>
    cargoLines.map((line) => ({
      quantity: Number(line.quantity || 0),
      package_type: line.package_type || 'Caja',
      length:
        line.length === null || line.length === undefined
          ? null
          : Number(line.length || 0),
      width:
        line.width === null || line.width === undefined
          ? null
          : Number(line.width || 0),
      height:
        line.height === null || line.height === undefined
          ? null
          : Number(line.height || 0),
      dimension_unit: line.dimension_unit || 'in',
      weight_lbs:
        line.weight_lbs === null || line.weight_lbs === undefined
          ? null
          : Number(line.weight_lbs || 0),
      ft3:
        line.ft3 === null || line.ft3 === undefined
          ? calculateCargoLineFt3(line)
          : Number(line.ft3 || 0),
      cbm:
        line.cbm === null || line.cbm === undefined
          ? calculateCargoLineCbm(line)
          : Number(line.cbm || 0),
    }))

  const printCommercialOption = async (option: QuotationCommercialOption) => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotización primero')
      return
    }

    try {
      const blob = await pdf(
        <QuotationPDF
          quotation={{
            ...selectedQuote,
            client_notes: clientNotes || selectedQuote.client_notes,
          }}
          selectedAgent={option}
          pricingItems={option.items || []}
          commercialOptions={[option]}
          quotationContainers={quotationContainers}
          cargoLines={getNormalizedPdfCargoLines()}
          company={companyBranding}
        />
      ).toBlob()

      window.open(URL.createObjectURL(blob), '_blank')
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `No se pudo generar la opción ${option.option_code}`
      )
    }
  }

  const previewQuotationPdf = async () => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotización primero')
      return
    }

    if (pricingItems.length === 0) {
      toast.error('Agrega líneas de pricing antes de previsualizar el PDF')
      return
    }

    try {
      const blob = await pdf(
        <QuotationPDF
          quotation={{
            ...selectedQuote,
            client_notes: clientNotes || selectedQuote.client_notes,
          }}
          selectedAgent={selectedAgentQuote || null}
          pricingItems={pricingItems}
          commercialOptions={getClientVisibleQuotationOptions(commercialOptions)}
          quotationContainers={quotationContainers}
          cargoLines={getNormalizedPdfCargoLines()}
          company={companyBranding}
        />
      ).toBlob()

      window.open(URL.createObjectURL(blob), '_blank')
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'No se pudo generar la previsualización del PDF'
      )
    }
  }

  const approvePricingAfterCostReview = () => runExclusive('approve', approvePricingAfterCostReviewNow)
  const approvePricingAfterCostReviewNow = async () => {
    if (!selectedQuote) return

    if (!ensureQuoteIsEditable()) return

    const oldStatus = selectedQuote.status || 'Borrador'
    const nextStatus = 'Pricing Aprobado'
    const isReapproval = oldStatus === 'Pricing Aprobado'

    if (!isReapproval && !canTransition(oldStatus, nextStatus)) {
      toast.error(`Transicion no permitida: ${oldStatus} a ${nextStatus}`)
      return
    }

    const selectedAgentQuote = agentQuotes.find((quote) => quote.is_selected)

    if (selectedAgentQuote?.etd) {
      const [y, m, d] = selectedAgentQuote.etd.split('T')[0].split('-').map(Number)
      const etdDate = new Date(y, m - 1, d)
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      if (etdDate < today) {
        toast.warning(
          `ETD de la tarifa (${formatDisplayDate(selectedAgentQuote.etd)}) ya venció. Verifica que la tarifa siga vigente antes de aprobar.`
        )
      }
    }

    const validationAgentQuote = selectedAgentQuote
      ? {
          ...selectedAgentQuote,
          agent_name: getAgentQuoteProviderName(selectedAgentQuote),
          final_cost: getAgentQuoteFinalCost(selectedAgentQuote),
          suggested_sale:
            selectedAgentQuote.suggested_sale ||
            selectedAgentQuote.sale_amount ||
            getAgentQuoteFinalCost(selectedAgentQuote),
        }
      : null

    const validation = validatePricingCompleteness({
      selectedQuote,
      selectedAgentQuote: validationAgentQuote,
      pricingItems,
    })

    if (!validation.isValid) {
      setPricingValidationErrors(validation.errors)
      setPricingValidationDialogOpen(true)
      return
    }

    if (validation.requiresReason) {
      setProfitabilityWarnings(validation.warnings)
      setProfitabilityReason('')
      profitabilityReasonRef.current = ''
      setPendingApprovePricing(() => async () => {
        await executeApprovePricing(profitabilityReasonRef.current)
      })
      setProfitabilityDialogOpen(true)
      return
    }

    await executeApprovePricing()
  }

  const approvePricing = () => {
    if (!selectedQuote) return
    if (!ensureQuoteIsEditable()) return

    setCostReviewDialogOpen(true)
  }

  const markAsSentToClient = () => runExclusive('send', markAsSentToClientNow)
  const markAsSentToClientNow = async () => {
    if (!selectedQuote) return
    if (!ensureQuoteIsEditable()) return

    const oldStatus = selectedQuote.status || 'Borrador'
    const nextStatus = 'Enviada al Cliente'

    if (!canTransition(oldStatus, nextStatus)) {
      toast.error(`Transicion no permitida: ${oldStatus} a ${nextStatus}`)
      return
    }

    let updatedQuotation
    try {
      updatedQuotation = await transitionQuotation(supabase, selectedQuote, nextStatus)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar el envio')
      return
    }
    setSelectedQuote((current: typeof selectedQuote) => current?.id === selectedQuote.id ? { ...current, ...updatedQuotation } : current)
    await fetchCommercialOptions(selectedQuote.id)

    toast.success('Cotizacion marcada como Enviada al Cliente')

    await fetchQuotations()

    await createActivityLog({
      module: 'pricing',
      action: 'sent_to_client',
      entityType: 'quotation',
      entityId: selectedQuote.id,
      description: `Cotización ${
        selectedQuote.quotation_number || selectedQuote.id
      } marcada como enviada al cliente`,
    })

    if (selectedQuote.created_by) {
      await createNotification({
        userId: selectedQuote.created_by,
        title: 'Cotización enviada al cliente',
        message: `La cotización ${
          selectedQuote.quotation_number || ''
        } fue marcada como enviada al cliente.`,
        type: 'info',
      })
    }

    setSelectedQuote((current: typeof selectedQuote) => current?.id === selectedQuote.id ? { ...current, ...updatedQuotation } : current)

    if (commercialOptions.length > 0) {
      await fetchCommercialOptions(selectedQuote.id)
    }
  }

  const totalCost = pricingItems.reduce(
    (sum, item) =>
      sum + Number(item.cost_amount || 0) * Number(item.quantity || 1),
    0
  )

  const totalSale = pricingItems.reduce(
    (sum, item) =>
      sum + Number(item.sale_amount || 0) * Number(item.quantity || 1),
    0
  )

  const getPersistedPricingTax = (item: PersistedPricingTaxItem) => {
    const subtotal =
      Number(item.sale_amount || 0) * Number(item.quantity || 1)

    return resolvePersistedTaxAmount({
      taxable: Boolean(item.taxable),
      subtotal,
      taxAmount: item.tax_amount,
      taxRatePercent: item.tax_rate,
      fallbackTaxRatePercent: defaultTaxRate,
    })
  }

  const getPersistedPricingTotal = (item: PersistedPricingTaxItem) => {
    if (
      item.total_amount !== null &&
      item.total_amount !== undefined &&
      item.total_amount !== '' &&
      Number.isFinite(Number(item.total_amount))
    ) {
      return Number(item.total_amount)
    }

    return (
      Number(item.sale_amount || 0) * Number(item.quantity || 1) +
      getPersistedPricingTax(item)
    )
  }

  const totalSaleWithTax = pricingItems.reduce(
    (sum, item) => sum + getPersistedPricingTotal(item),
    0
  )

  const totalTax = pricingItems.reduce(
    (sum, item) => sum + getPersistedPricingTax(item),
    0
  )

  const totalProfit = totalSale - totalCost
  const profit = totalProfit

  // Las líneas pueden venir en otra moneda (p. ej. DTHC del catálogo). Nunca se
  // suman monedas distintas bajo una sola etiqueta.
  const pricingCurrencies = getPricingCurrencies(pricingItems)
  const hasMixedCurrencies = pricingCurrencies.length > 1
  const summaryCurrency = pricingCurrencies[0] || 'USD'
  const totalsByCurrency = pricingCurrencies.map((currency) => {
    const items = pricingItems.filter(
      (item) => ((item.currency || 'USD').trim().toUpperCase() || 'USD') === currency
    )
    const cost = items.reduce((sum, item) => sum + Number(item.cost_amount || 0) * Number(item.quantity || 1), 0)
    const sale = items.reduce((sum, item) => sum + Number(item.sale_amount || 0) * Number(item.quantity || 1), 0)
    const saleWithTax = items.reduce((sum, item) => sum + getPersistedPricingTotal(item), 0)
    return { currency, cost, sale, saleWithTax, profit: sale - cost }
  })

  const formatCurrency = (value: number) =>
    value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })

  const quantity = Number(pricingForm.quantity || 1)

  const subtotal =
    Number(pricingForm.sale_amount || 0) * quantity

  const taxAmount =
    pricingForm.taxable
      ? calculateTaxAmount(true, subtotal, defaultTaxRate)
      : 0

  const totalAmount = subtotal + taxAmount

  const totalCargoLbs = cargoLines.reduce(
    (sum, line) =>
      sum + Number(line.weight_lbs || 0) * Number(line.quantity || 0),
    0
  )

  const totalCargoCbm = cargoLines.reduce(
    (sum, line) => sum + calculateCargoLineCbm(line),
    0
  )

  const totalCargoFt3 = cargoLines.reduce(
    (sum, line) => sum + calculateCargoLineFt3(line),
    0
  )

  const totalCargoKg = totalCargoLbs / 2.20462

  const gpPercentage = calculateGrossProfitPercent({
    saleTotal: totalSale,
    costTotal: totalCost,
  })

  const isCustomsFlow = selectedQuote?.service_product === 'customs_only'
  const isMiamiFlow = isCustomsFlow ||
    selectedQuote?.service_product === 'miami_lcl' ||
    selectedQuote?.service_product === 'miami_air'

  const targetRate = Number(selectedQuote?.target_rate || 0)

  const targetRateDifference =
    targetRate > 0 ? totalSaleWithTax - targetRate : 0

  const targetRateDifferencePercentage =
    targetRate > 0 ? (targetRateDifference / targetRate) * 100 : 0

const profitabilityStatus =
  gpPercentage >= 15
    ? 'Rentabilidad saludable'
    : gpPercentage >= 8
    ? 'Rentabilidad baja'
    : 'Rentabilidad crítica'

const profitabilityColor =
  gpPercentage >= 15
    ? 'bg-green-600 text-white'
    : gpPercentage >= 8
    ? 'bg-orange-500 text-white'
    : 'bg-red-600 text-white'

  const totalContainersQty =
    quotationContainers.length > 0
      ? quotationContainers.reduce(
          (sum, container) => sum + Number(container.quantity || 0),
          0
        )
      : Number(agentForm.containers_qty || 1)

  const totalOceanFreight =
    isAirConsolidatedQuote()
      ? airFreightEntryMode === 'all_in'
        ? Number(agentForm.ocean_freight || 0)
        : Number(agentForm.ocean_freight || 0) * getChargeableKg()
      : containerRateLines.length > 0
      ? containerRateLines.reduce(
          (sum, line) =>
            sum +
            Number(line.quantity || 0) *
              Number(line.ocean_freight || 0),
          0
        )
      : Number(agentForm.ocean_freight || 0)

  const agentTotalCost =
    totalOceanFreight +
    Number(agentForm.exw_cost || 0) +
    getAgentMblTotal(agentForm) +
    Number(agentForm.profit_per_container || 0) * totalContainersQty

  const suggestedSales = [8, 10, 15, 20, 25].map((margin) => ({
    margin,
    sale: agentTotalCost * (1 + margin / 100),
  }))

  const getAgentQuoteContainersQty = (quote: AgentQuote) =>
    quotationContainers.length > 0
      ? quotationContainers.reduce(
          (sum, container) => sum + Number(container.quantity || 0),
          0
        )
      : Number(quote.containers_qty || 1)

  const getAgentQuoteBaseCost = (quote: AgentQuote) =>
    Number(quote.ocean_freight || quote.base_cost || quote.costo || 0)

  const getAgentQuoteFinalCost = (quote: AgentQuote) => {
    const storedCost = Number(
      quote.final_cost || quote.sari_cost || quote.total_cost || 0
    )

    if (storedCost > 0) return storedCost

    const containersQty = getAgentQuoteContainersQty(quote)

    return (
      Number(quote.ocean_freight || 0) +
      Number(quote.exw_cost || 0) +
      getAgentMblTotal(quote) +
      Number(quote.profit_per_container || 0) * containersQty
    )
  }

  const getAgentQuoteProviderName = (quote?: AgentQuote | null) =>
    quote?.agent?.name ||
    quote?.provider_name ||
    quote?.agente_nombre ||
    quote?.agent_name ||
    quote?.agent ||
    'N/A'

  const getValidTransitDays = (quote?: AgentQuote | null) => {
    const rawTransit = firstFilledValue(quote?.transit_time, quote?.transit)

    if (rawTransit === null || rawTransit === undefined) return null

    const normalizedTransit = normalizeText(String(rawTransit).trim())
    if (!normalizedTransit || normalizedTransit === 'n/a') return null

    const transitDays = Number(normalizedTransit)
    return Number.isFinite(transitDays) && transitDays > 0 ? transitDays : null
  }

  const validAgentQuotes = agentQuotes.filter((quote) => {
    const finalCost = getAgentQuoteFinalCost(quote)
    return finalCost > 0
  })

  const bestCostQuote = validAgentQuotes.length
    ? validAgentQuotes.reduce((best, current) => {
        const bestCost = getAgentQuoteFinalCost(best)
        const currentCost = getAgentQuoteFinalCost(current)

        return currentCost < bestCost ? current : best
      })
    : null

  const fastestQuote = agentQuotes
    .filter((quote) => getValidTransitDays(quote) !== null)
    .sort(
      (a, b) =>
        Number(getValidTransitDays(a)) -
        Number(getValidTransitDays(b))
    )[0]

  const selectedAgentQuote = agentQuotes.find((q) => q.is_selected)
  const activeQuote = selectedAgentQuote
  const agentQuotePendingDelete = deleteAgentQuoteId
    ? agentQuotes.find((quote) => quote.id === deleteAgentQuoteId)
    : null
  const pricingItemPendingDelete = deletePricingItemId
    ? pricingItems.find((item) => item.id === deletePricingItemId)
    : null

  const isBestCostQuote = (quote: AgentQuote) =>
    bestCostQuote?.id === quote.id

  const isFastestQuote = (quote: AgentQuote) =>
    fastestQuote?.id === quote.id

  const isSelectedQuote = (quote: AgentQuote) =>
    selectedAgentQuote?.id === quote.id || quote.is_selected

  const getServiceProductLabel = (serviceProduct?: string | null) => {
    return (
      serviceProductOptions.find((item) => item.value === serviceProduct)?.label ||
      serviceProduct ||
      'N/A'
    )
  }

  const shouldShowCarrierInput = (quote?: any) => {
    if (!quote) return false

    const quoteType = normalizeText(quote.quote_type)
    if (quote.service_product === 'miami_lcl' || quote.service_product === 'miami_air') {
      return false
    }

    if (quoteType === 'fcl') return true

    return false
  }

  const showCarrierInput = shouldShowCarrierInput(selectedQuote)
  const isFclQuote =
    normalizeText(selectedQuote?.quote_type) === 'fcl' ||
    normalizeText(selectedQuote?.service_product) === 'other_origin_fcl'

  const totalFclContainers = isFclQuote
    ? quotationContainers.reduce(
        (sum, container) => sum + Math.max(Number(container.quantity || 0), 0),
        0
      )
    : 0

  const isPerContainerDestinationCharge = (description?: string | null) => {
    const normalizedDescription = normalizeText(description)

    return (
      normalizedDescription.includes('dthc') ||
      normalizedDescription.includes('destination thc') ||
      normalizedDescription.includes('thc destino') ||
      normalizedDescription.includes('entrega local') ||
      normalizedDescription.includes('local delivery')
    )
  }

  const fclQuantityReview: FclQuantityReview[] =
    isFclQuote && totalFclContainers > 0
      ? pricingItems
          .filter((item) => isPerContainerDestinationCharge(item.description))
          .filter(
            (item) => Number(item.quantity || 0) !== totalFclContainers
          )
          .map((item) => ({
            itemId: String(item.id),
            description: String(item.description || 'Cargo sin descripción'),
            actualQuantity: Number(item.quantity || 0),
            expectedQuantity: totalFclContainers,
          }))
      : []

  const fclContainerCommercialBreakdown = (() => {
    if (!isFclQuote || quotationContainers.length === 0) return []

    const groups = new Map<
      string,
      {
        key: string
        matchKey: string
        containerType: string
        quantity: number
        directCost: number
        directSaleWithTax: number
        directProfit: number
      }
    >()

    quotationContainers.forEach((container) => {
      const containerType = String(
        container.container_type_name || 'Contenedor'
      ).trim()
      const matchKey = normalizeText(containerType)
      const key = matchKey || String(container.id)
      const quantity = Math.max(Number(container.quantity || 0), 0)
      const current = groups.get(key)

      if (current) {
        current.quantity += quantity
        return
      }

      groups.set(key, {
        key,
        matchKey,
        containerType,
        quantity,
        directCost: 0,
        directSaleWithTax: 0,
        directProfit: 0,
      })
    })

    const containerGroups = Array.from(groups.values()).filter(
      (group) => group.quantity > 0
    )
    const totalContainerQuantity = containerGroups.reduce(
      (sum, group) => sum + group.quantity,
      0
    )

    if (totalContainerQuantity <= 0) return []

    let sharedCost = 0
    let sharedSaleWithTax = 0
    let sharedProfit = 0

    pricingItems.forEach((item) => {
      const itemQuantity = Number(item.quantity || 1)
      const lineCost = Number(item.cost_amount || 0) * itemQuantity
      const lineSale = Number(item.sale_amount || 0) * itemQuantity
      const lineSaleWithTax = Number(item.total_amount || 0)
      const lineProfit = lineSale - lineCost
      const description = normalizeText(item.description)
      const isFreightLine = normalizeText(item.item_type) === 'flete'
      const matchingGroup = isFreightLine
        ? containerGroups
            .filter(
              (group) =>
                group.matchKey && description.includes(group.matchKey)
            )
            .sort((a, b) => b.matchKey.length - a.matchKey.length)[0]
        : undefined

      if (matchingGroup) {
        matchingGroup.directCost += lineCost
        matchingGroup.directSaleWithTax += lineSaleWithTax
        matchingGroup.directProfit += lineProfit
        return
      }

      sharedCost += lineCost
      sharedSaleWithTax += lineSaleWithTax
      sharedProfit += lineProfit
    })

    const sharedCostPerContainer = sharedCost / totalContainerQuantity
    const sharedSalePerContainer = sharedSaleWithTax / totalContainerQuantity
    const sharedProfitPerContainer = sharedProfit / totalContainerQuantity

    return containerGroups.map((group) => ({
      key: group.key,
      containerType: group.containerType,
      quantity: group.quantity,
      costPerContainer:
        group.directCost / group.quantity + sharedCostPerContainer,
      salePerContainer:
        group.directSaleWithTax / group.quantity + sharedSalePerContainer,
      profitPerContainer:
        group.directProfit / group.quantity + sharedProfitPerContainer,
    }))
  })()

  const getCarrierFilterType = () => {
    if (selectedQuote?.tipo_transporte === 'Marítima') return 'ocean'
    if (selectedQuote?.tipo_transporte === 'Aéreo') return 'air'
    if (selectedQuote?.tipo_transporte === 'Terrestre') return 'ground'
    return undefined
  }

  const getAgentQuoteCardClass = (quote: AgentQuote) => {
    if (isSelectedQuote(quote)) {
      return 'border-blue-400 bg-blue-50 ring-2 ring-blue-200 dark:bg-blue-950/30 dark:ring-blue-800'
    }

    if (isBestCostQuote(quote)) {
      return 'border-emerald-300 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30'
    }

    if (isFastestQuote(quote)) {
      return 'border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30'
    }

    return 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
  }

  function getStatusBadgeClass(status: string) {
    switch (status) {
      case 'Ganada':
        return 'bg-green-600 text-white'

      case 'Perdida':
        return 'bg-red-600 text-white'

      case 'Propuesta':
        return 'bg-blue-600 text-white'

      case 'Seguimiento':
        return 'bg-orange-500 text-white'

      case 'Pendiente de Fijar Precios':
        return 'bg-gray-700 text-white'

      case 'Enviada al Cliente':
        return 'bg-indigo-600 text-white'

      case 'En Negociación':
        return 'bg-yellow-500 text-black'

      case 'Tarifa Alta':
        return 'bg-rose-500 text-white'

      case 'Enviada tarde':
        return 'bg-purple-600 text-white'

      case 'No tenemos agente':
        return 'bg-zinc-800 text-white'

      default:
        return 'bg-gray-200 text-gray-700 dark:bg-slate-700 dark:text-slate-200'
    }
  }

  const requiresChangeReason = [
    'Enviada al Cliente',
    'Ganada',
  ].includes(selectedQuote?.status || '')

  const isLockedQuote =
    selectedQuote?.status === 'Enviada al Cliente' ||
    selectedQuote?.status === 'Ganada' ||
    selectedQuote?.status === 'Perdida'
  const isPricingActionDisabled =
    !canManagePricing || isLockedQuote || selectedQuoteLoading
  const clientNotesDirty = clientNotes !== (selectedQuote?.client_notes || '')
  const isAgentQuoteFormActionDisabled =
    !canManagePricing || selectedQuoteLoading

  const optionalClientRates = clientRates.filter((rate) => {
    return (
      Boolean(optionalClientRateConfig[rate.rate_code]) &&
      Number(rate.amount || 0) > 0 &&
      rate.is_active !== false
    )
  })

  const lockedQuoteMessage =
    'Esta cotización ya fue enviada, ganada o perdida. La edición está bloqueada para proteger el historial comercial.'

  const tariffStatusRequiredMessage =
    'Cotización debe estar en "Pendiente de Fijar Precios" para modificar/agregar tarifas'

  const unauthorizedPricingMessage =
    'No tienes permiso para gestionar pricing.'

  const ensureQuoteIsEditable = (options?: { lockedMessage?: string }) => {
    if (!canManagePricing) {
      toast.error(unauthorizedPricingMessage)
      return false
    }

    if (!isLockedQuote) return true

    toast.error(options?.lockedMessage || lockedQuoteMessage)
    return false
  }

  const ensureAgentQuoteCanBeModified = () => {
    if (!canManagePricing) {
      toast.error(unauthorizedPricingMessage)
      return false
    }

    if (selectedQuote?.status === 'Pendiente de Fijar Precios') return true

    toast.error(tariffStatusRequiredMessage)
    return false
  }

  const clientRequiresCargoInsurance =
    selectedQuote?.requires_insurance ??
    (selectedQuote?.clientes?.asegura_carga === true)

  const showCargoInsuranceButton = Boolean(
    selectedQuote && clientRequiresCargoInsurance
  )

  const generalInsuranceCoverage = partitionInsuranceCoverage(
    pricingItems.map((item) => ({
      ...item,
      insurance_coverage_override: null,
    })),
    insuranceExclusionPatterns,
    insuranceInclusionPatterns
  )
  const exceptionalInsuranceCandidates = generalInsuranceCoverage.excluded

  const openCargoInsuranceCoverageDialog = () => {
    if (!ensureQuoteIsEditable()) return
    const insuranceItems = activeInsuranceItems(pricingItems)
    if (insuranceItems.length > 1 || insuranceItems.some(item => item.insurance_certificate)) {
      setInsuranceCertificatesOpen(true)
      return
    }
    const candidateIds = new Set(
      exceptionalInsuranceCandidates.map(({ item }) => item.id)
    )
    setInsuranceAdditionalItemIds(
      pricingItems
        .filter((item) => item.insurance_coverage_override === true)
        .map((item) => item.id)
        .filter((itemId) => itemId && candidateIds.has(itemId))
    )
    const savedCostRate = Number(selectedQuote?.insurance_cost_rate_percent)
    setQuotationInsuranceCostRate(
      String(
        Number.isFinite(savedCostRate) && savedCostRate > 0
          ? savedCostRate
          : insuranceCostRatePercent
      )
    )
    setInsuranceCoverageDialogOpen(true)
  }

  const applyCargoInsurance = async () => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    if (!clientRequiresCargoInsurance) {
      toast.error('La cotizacion no requiere seguro de carga')
      return
    }

    if (!ensureQuoteIsEditable()) return

    const fob = Number(selectedQuote.commercial_value || 0)
    const insuranceItems = activeInsuranceItems(pricingItems)
    if (insuranceItems.length > 1 || insuranceItems.some(item => item.insurance_certificate)) {
      setInsuranceCoverageDialogOpen(false)
      setInsuranceCertificatesOpen(true)
      return
    }
    if (fob <= 0) {
      toast.error('Ingresa un valor FOB mayor a cero para calcular el seguro')
      return
    }

    const saleRatePercent = Number(
      selectedQuote.clientes?.seguro_porcentaje || 0
    )
    if (saleRatePercent <= 0) {
      toast.error('El cliente no tiene porcentaje de seguro configurado')
      return
    }

    const costRatePercent = Number(quotationInsuranceCostRate)
    if (!Number.isFinite(costRatePercent) || costRatePercent <= 0 || costRatePercent > 5) {
      toast.error('Ingresa un porcentaje de costo mayor a 0% y hasta 5%')
      return
    }

    setApplyingCargoInsurance(true)

    const itemsWithCoverageOverrides = pricingItems.map((item) => ({
      ...item,
      insurance_coverage_override: insuranceAdditionalItemIds.includes(item.id)
        ? true
        : null,
    }))
    const insuranceCoverage = partitionInsuranceCoverage(
      itemsWithCoverageOverrides,
      insuranceExclusionPatterns,
      insuranceInclusionPatterns
    )
    const coveredServiceItems = insuranceCoverage.included
    const serviceSaleWithoutInsurance = coveredServiceItems.reduce(
      (sum, item) =>
        sum + Number(item.sale_amount || 0) * Number(item.quantity || 1),
      0
    )
    const serviceCostWithoutInsurance = coveredServiceItems.reduce(
      (sum, item) =>
        sum + Number(item.cost_amount || 0) * Number(item.quantity || 1),
      0
    )

    if (serviceSaleWithoutInsurance <= 0) {
      toast.error('No se detectaron servicios para calcular el seguro full cover.')
      setApplyingCargoInsurance(false)
      return
    }

    const insuranceMarkupMultiplier = 1.1
    const insuredBaseSale = fob + serviceSaleWithoutInsurance
    const insuredBaseCost = fob + serviceCostWithoutInsurance
    const insuredValueSale = insuredBaseSale * insuranceMarkupMultiplier
    const insuredValueCost = insuredBaseCost * insuranceMarkupMultiplier
    const calculatedInsuranceSale =
      insuredValueSale * (saleRatePercent / 100)
    const calculatedInsuranceCost =
      insuredValueCost * (costRatePercent / 100)
    const insuranceSale = applyInsuranceMinimumCharge(calculatedInsuranceSale)
    const insuranceCost = applyInsuranceMinimumCharge(calculatedInsuranceCost)
    const insuranceTaxAmount = calculateTaxAmount(
      insuranceTaxable,
      insuranceSale,
      defaultTaxRate
    )
    const insuranceTotalAmount = insuranceSale + insuranceTaxAmount
    const notes = [
      `Valor factura / FOB: USD ${formatCurrency(fob)}`,
      `Servicios incluidos en Full Cover - venta: USD ${formatCurrency(serviceSaleWithoutInsurance)} (${coveredServiceItems
        .map((item) =>
          `${item.description || item.rate_code || 'Servicio'}${
            item.insurance_coverage_override === true
              ? ' [inclusión excepcional solicitada por cliente]'
              : ''
          }`
        )
        .filter(Boolean)
        .join(' + ')})`,
      `Servicios incluidos en Full Cover - costo: USD ${formatCurrency(serviceCostWithoutInsurance)}`,
      `Servicios excluidos por política: ${
        insuranceCoverage.excluded.length > 0
          ? insuranceCoverage.excluded
              .map(({ item, matchedPattern }) =>
                `${item.description || item.rate_code || 'Servicio'} [${matchedPattern}]`
              )
              .join(' + ')
          : 'Ninguno'
      }`,
      `Valor asegurado costo: (FOB + costos) × 1.10 = USD ${formatCurrency(insuredValueCost)}`,
      `Valor asegurado venta: (FOB + ventas) × 1.10 = USD ${formatCurrency(insuredValueSale)}`,
      `Seguro costo calculado: USD ${formatCurrency(insuredValueCost)} × ${costRatePercent}% = USD ${formatCurrency(calculatedInsuranceCost)}`,
      calculatedInsuranceCost <= INSURANCE_MINIMUM_CHARGE_USD
        ? `Mínimo de seguro aplicado al costo: USD ${formatCurrency(INSURANCE_MINIMUM_CHARGE_USD)}`
        : `Seguro costo final: USD ${formatCurrency(insuranceCost)}`,
      `Seguro venta calculada: USD ${formatCurrency(insuredValueSale)} × ${saleRatePercent}% = USD ${formatCurrency(calculatedInsuranceSale)}`,
      calculatedInsuranceSale <= INSURANCE_MINIMUM_CHARGE_USD
        ? `Mínimo de seguro aplicado a la venta: USD ${formatCurrency(INSURANCE_MINIMUM_CHARGE_USD)}`
        : `Seguro venta final: USD ${formatCurrency(insuranceSale)}`,
      `ISV ${defaultTaxRate}% aplicado: ${insuranceTaxable ? 'Sí' : 'No'}`,
    ].join('\n')
    const existingInsuranceItem = pricingItems.find(isInsurancePricingItem)
    const pricingItemPayload = {
      quotation_id: selectedQuote.id,
      item_type: 'Seguro',
      description: 'Seguro de Carga',
      supplier: 'JAH Insurance',
      quantity: 1,
      cost_amount: insuranceCost,
      sale_amount: insuranceSale,
      currency: 'USD',
      taxable: insuranceTaxable,
      tax_rate: insuranceTaxable ? defaultTaxRate : 0,
      tax_amount: insuranceTaxAmount,
      total_amount: insuranceTotalAmount,
      notes,
    }

    const previousOverrideIds = pricingItems
      .filter((item) => item.insurance_coverage_override === true)
      .map((item) => item.id)
      .filter(Boolean)
    const overridesToClear = previousOverrideIds.filter(
      (itemId) => !insuranceAdditionalItemIds.includes(itemId)
    )

    if (overridesToClear.length > 0) {
      const { error: clearError } = await supabase
        .from('pricing_items')
        .update({ insurance_coverage_override: null })
        .in('id', overridesToClear)
      if (clearError) {
        toast.error('No se pudieron actualizar las excepciones del seguro.')
        setApplyingCargoInsurance(false)
        return
      }
    }

    if (insuranceAdditionalItemIds.length > 0) {
      const { error: overrideError } = await supabase
        .from('pricing_items')
        .update({ insurance_coverage_override: true })
        .in('id', insuranceAdditionalItemIds)
      if (overrideError) {
        toast.error('No se pudieron guardar las inclusiones excepcionales.')
        setApplyingCargoInsurance(false)
        return
      }
    }

    const { error: quotationRateError } = await supabase
      .from('quotations')
      .update({ insurance_cost_rate_percent: costRatePercent })
      .eq('id', selectedQuote.id)

    if (quotationRateError) {
      toast.error('No se pudo guardar la tasa de costo en la cotización')
      setApplyingCargoInsurance(false)
      return
    }

    patchOpenQuote(selectedQuote.id, {
      insurance_cost_rate_percent: costRatePercent,
    })

    const { error } = existingInsuranceItem
      ? await supabase
          .from('pricing_items')
          .update(pricingItemPayload)
          .eq('id', existingInsuranceItem.id)
      : await supabase.from('pricing_items').insert([
          {
            ...pricingItemPayload,
            created_by: profile?.id,
          },
        ])

    if (error) {
      toast.error(error.message || 'No se pudo aplicar el seguro de carga')
      setApplyingCargoInsurance(false)
      return
    }

    toast.success(
      existingInsuranceItem
        ? 'Seguro de carga actualizado'
        : 'Seguro de carga agregado'
    )
    setInsuranceCoverageDialogOpen(false)
    await fetchPricingItems(selectedQuote.id)
    setApplyingCargoInsurance(false)
  }

  const addOptionalClientRate = (rate: ClientRate) => runExclusive(`optional-rate:${rate.rate_code}`, () => addOptionalClientRateNow(rate))
  const addOptionalClientRateNow = async (rate: ClientRate) => {
    if (!selectedQuote) {
      toast.error('Selecciona una cotizacion primero')
      return
    }

    if (!ensureQuoteIsEditable()) return

    if (pricingItems.some((item) => item.description === rate.rate_label)) {
      toast.error('Este cargo ya fue agregado')
      return
    }

    const config =
      optionalClientRateConfig[rate.rate_code]

    if (!config) {
      toast.error('Este cargo no esta configurado como opcional')
      return
    }

    const saleAmount = Number(rate.amount || 0)
    const taxAmount = calculateTaxAmount(config.taxable, saleAmount, defaultTaxRate)
    const totalAmount = saleAmount + taxAmount

    const { error } = await supabase.from('pricing_items').insert([
      {
        quotation_id: selectedQuote.id,
        item_type: config.itemType,
        description: rate.rate_label,
        cost_amount: 0,
        sale_amount: saleAmount,
        quantity: 1,
        taxable: config.taxable,
        tax_rate: config.taxable ? defaultTaxRate : 0,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        currency: rate.currency || 'USD',
        supplier: defaultSupplierName,
        notes:
          rate.notes ||
          'Cargo opcional agregado desde tarifas del cliente',
        created_by: profile?.id,
      },
    ])

    if (error) {
      toast.error(error.message)
      return
    }

    toast.success('Cargo opcional agregado')
    await fetchPricingItems(selectedQuote.id)
  }

  const requestChangeReason = async (
    changeType: string,
    options?: {
      force?: boolean
      title?: string
      description?: string
    }
  ) => {
    if (!selectedQuote) return null

    if (!requiresChangeReason && !options?.force) return ''

    return new Promise<string | null>((resolve) => {
      postApprovalResolveRef.current = resolve
      postApprovalReasonRef.current = ''
      setPostApprovalReason('')
      setPostApprovalDialogCopy({
        title: options?.title || 'Cotizacion ya enviada al cliente',
        description:
          options?.description ||
          'Esta cotizacion ya fue aprobada o enviada al cliente. Debes registrar el motivo del cambio para mantener trazabilidad.',
      })
      setPostApprovalDialogOpen(true)
    })
  }

  /**
   * Registra el motivo de un cambio posterior a la aprobación una vez aplicado
   * el cambio. Antes se registraba al confirmar el diálogo y quedaba historial
   * de cambios que luego fallaban o se cancelaban.
   */
  const recordChangeReason = async (
    changeType: string,
    reason: string | null | undefined,
    quotationId = selectedQuote?.id
  ) => {
    const trimmedReason = (reason || '').trim()
    if (!trimmedReason || !quotationId) return

    const { error } = await supabase.from('quotation_change_logs').insert([
      {
        quotation_id: quotationId,
        change_type: changeType,
        reason: trimmedReason,
        changed_by: profile?.id,
      },
    ])

    if (error) {
      toast.error('El cambio se aplicó, pero no se pudo registrar el motivo en el historial.', {
        description: error.message,
        duration: 15000,
      })
      return
    }

    await createActivityLog({
      module: 'pricing',
      action: 'post_approval_change',
      entityType: 'quotation',
      entityId: quotationId,
      description: `Cambio posterior a aprobacion/envio: ${changeType}`,
      metadata: { reason: trimmedReason, changeType },
    })
  }

  const approveOperationalImpact = async (mode: OperationalSyncMode) => {
    if (!pendingOperationalApproval) return

    setProcessingOperationalApproval(true)

    try {
      const success = await executeApprovePricing(pendingOperationalApproval.reason, mode)

      if (success) {
        setOperationalImpactDialogOpen(false)
        setOperationalImpact(null)
        setPendingOperationalApproval(null)
      }
    } finally {
      setProcessingOperationalApproval(false)
    }
  }

  const resetPostApprovalDialog = () => {
    setPostApprovalDialogOpen(false)
    setPostApprovalReason('')
    postApprovalReasonRef.current = ''
  }

  const cancelPostApprovalChange = () => {
    postApprovalResolveRef.current?.(null)
    postApprovalResolveRef.current = null
    resetPostApprovalDialog()
  }

  const confirmPostApprovalChange = () => {
    const reason = postApprovalReason.trim()

    if (!reason) {
      toast.error('Debes ingresar un motivo del cambio')
      return
    }

    // Solo entrega el motivo; la acción lo registra cuando termina con éxito.
    postApprovalReasonRef.current = reason
    postApprovalResolveRef.current?.(reason)
    postApprovalResolveRef.current = null
    resetPostApprovalDialog()
  }

  return (
    <>
      <div className="space-y-6" data-miami-flow={isMiamiFlow}>
        <div>
          <h1 className="text-4xl font-bold">
            Comparativo de Tarifas / Pricing
          </h1>

          <p className="text-gray-500 mt-2">
            Agrega tarifas de agentes, construye venta final y valida rentabilidad.
          </p>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Seleccionar cotización</CardTitle>
            </CardHeader>

            <CardContent>
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <CotizacionCombobox
                  quotations={quotations}
                  value={selectedQuote?.id || ''}
                  disabled={selectedQuoteLoading}
                  onChange={(id) => {
                    const quote = quotations.find((q) => q.id === id)
                    if (quote) selectQuoteFromSearch(quote)
                  }}
                  placeholder="Buscar por cotizacion, cliente, origen o destino..."
                  className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-900 dark:text-white dark:ring-blue-800"
                />

                {selectedQuote?.id && (
                  <button
                    type="button"
                    onClick={() => router.push(`/quotations/${selectedQuote.id}`)}
                    className={secondaryButtonClass}
                  >
                    Ver detalle de cotización
                  </button>
                )}
                {canManagePricing && selectedQuote && canRequestAgentRates(selectedQuote) && (
                  <AgentRateRequest
                    key={selectedQuote.id}
                    quotation={selectedQuote}
                    containers={quotationContainers}
                    cargo={cargoLines}
                    agents={agents}
                    signature={{
                      userName: [profile?.nombre, profile?.apellido].filter(Boolean).join(' '),
                      companyName: getCompanyTradeName(companyBranding),
                    }}
                    ownEmail={profile?.email}
                    canEditTemplates={userRole === 'Admin'}
                    disabled={selectedQuoteLoading}
                  />
                )}
              </div>
            </CardContent>
          </Card>

            {!selectedQuote ? (
              <Card>
                <CardContent className="p-8 text-gray-500">
                  Selecciona una cotización para trabajar pricing.
                </CardContent>
              </Card>
            ) : (
              <>
                {!canManagePricing && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    Puedes ver costos y cotizaciones, pero la gestión de pricing está limitada a Admin y Pricing.
                  </div>
                )}

                {selectedQuoteLoading && (
                  <div
                    role="status"
                    className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200"
                  >
                    {'Cargando tarifas, cargos y opciones de esta cotizaci\u00f3n...'}
                  </div>
                )}

                {selectedQuote.dangerous_goods === true && !isMiamiFlow && (
                  <div role="note" className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
                    <p>
                      <span className="font-semibold">Carga peligrosa: {describeDangerousGoods(selectedQuote)}.</span>{' '}
                      Confirma con el agente que la naviera acepta la carga y agrega los cargos IMO que apliquen (Hazmat IMO Charge Line, Declaración IMO, Certificado IMO).
                    </p>
                  </div>
                )}

                {isLockedQuote && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    Esta cotización ya fue enviada, ganada o perdida. La edición está bloqueada para proteger el historial comercial.
                  </div>
                )}

                <SectionNav
                  items={
                    isMiamiFlow
                      ? pricingSections.filter(
                          (item) =>
                            item.href !== '#pricing-builder' &&
                            item.href !== '#pricing-agent-quotes'
                        )
                      : pricingSections
                  }
                  label="Secciones del comparativo de Pricing"
                />

                <Card id="pricing-summary" className="scroll-mt-28">
                  <CardHeader>
                    <CardTitle>
                      {selectedQuote.quotation_number} - {selectedQuote.origen} a {selectedQuote.destino}
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="grid grid-cols-2 gap-6 md:grid-cols-3 xl:grid-cols-6">
                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Estado</p>
                      <Badge>{selectedQuote.status}</Badge>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Target</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        USD {selectedQuote.target_rate || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Tipo de cotización</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.quote_type || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Transporte</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.tipo_transporte || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Producto / Servicio</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {getServiceProductLabel(selectedQuote.service_product)}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Naviera preferida</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.preferred_carrier || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Incoterm
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.incoterm || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Valor FOB
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {Number(selectedQuote.commercial_value || 0) > 0
                          ? `USD ${formatCurrency(
                              Number(selectedQuote.commercial_value || 0)
                            )}`
                          : 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Origen
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.origen || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Dirección origen EXW
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.pickup_address || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Puerto origen
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.puerto_origen || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Destino
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.destino || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Puerto destino
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.puerto_destino || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Dirección de entrega
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.delivery_address ||
                          selectedQuote.direccion_entrega ||
                          'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Commodity
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.mercancia || selectedQuote.commodity || 'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Observaciones internas
                      </p>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedQuote.pricing_notes ||
                          selectedQuote.notes ||
                          selectedQuote.observaciones ||
                          'N/A'}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Contenedor</p>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {quotationContainers.length > 0
                          ? quotationContainers
                              .map(
                                (container) =>
                                  `${container.quantity} x ${container.container_type_name}`
                              )
                              .join(', ')
                          : selectedQuote.container_type || 'N/A'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 dark:text-slate-400">
                        Total unidades: {totalContainersQty}
                      </p>
                    </div>
                  </CardContent>
                </Card>

                {!isMiamiFlow && (
                  <>
                    <Card id="pricing-builder" className="scroll-mt-28">
                  <CardHeader>
                    <CardTitle>Construcción de Tarifa</CardTitle>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[380px_1fr]">
                      <div className="space-y-4">
                        <div className="border-b border-slate-200 pb-2 dark:border-slate-800">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Datos comerciales
                          </h3>
                        </div>

                        <div>
                          <label className={labelClass}>
                            Agente
                          </label>

                          <AgenteCombobox
                            agents={agents}
                            value={agentForm.agent_id}
                            onChange={(agentId) => {
                              const selectedAgent = agents.find(
                                (agent) => agent.id === agentId
                              )

                              setAgentForm({
                                ...agentForm,
                                agent_id: agentId,
                                agente_nombre: selectedAgent?.name || '',
                                profit_per_container: String(
                                  selectedAgent?.profit_per_container || 0
                                ),
                                mbl_fee: String(selectedAgent?.mbl_fee || 0),
                                moneda: selectedAgent?.currency || 'USD',
                              })
                              fetchAgentRouteRates(agentId)
                            }}
                            placeholder="Seleccionar agente/proveedor"
                            className={cn(fieldClass, 'mt-1 w-full')}
                          />

                          {/* Sugerencia de tarifas guardadas */}
                          {agentRouteRates.length > 0 && (() => {
                            const qt = normalizeText(selectedQuote?.quote_type)
                            const matchingRates = agentRouteRates.filter((r) => {
                              const st = normalizeText(r.service_type)
                              if (qt === 'fcl') return st.startsWith('fcl')
                              if (qt === 'lcl') return st === 'lcl'
                              if (qt === 'aereo' || qt === 'consolidado') return st.includes('aereo')
                              if (qt === 'terrestre') return st.includes('terrestre')
                              if (qt === 'courier') return st === 'courier'
                              return true
                            })
                            const toShow = matchingRates.length > 0 ? matchingRates : agentRouteRates.slice(0, 5)
                            return (
                              <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50/70 p-2 dark:border-blue-800/40 dark:bg-blue-950/20">
                                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                                  Tarifas guardadas del agente
                                </p>
                                <div className="space-y-1">
                                  {toShow.map((r: any) => {
                                    const expired = r.valid_until && r.valid_until < toDateInputValue()
                                    return (
                                      <button
                                        key={r.id}
                                        type="button"
                                        onClick={() => applyAgentRouteRate(r)}
                                        className={cn(
                                          'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-blue-100 dark:hover:bg-blue-900/40',
                                          expired ? 'opacity-50' : ''
                                        )}
                                      >
                                        <span className="font-medium text-slate-700 dark:text-slate-200">
                                          {r.origin} → {r.destination}
                                          {r.carrier ? ` · ${r.carrier}` : ''}
                                          <span className="ml-1.5 text-slate-400">({r.service_type})</span>
                                        </span>
                                        <span className="ml-3 shrink-0 font-semibold text-blue-700 dark:text-blue-300">
                                          {r.currency} {Number(r.base_rate).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                          {expired && <span className="ml-1 text-rose-500">⚠</span>}
                                        </span>
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            )
                          })()}
                        </div>

                        <div>
                          <label className={labelClass}>
                            Moneda
                          </label>

                          <select
                            name="moneda"
                            value={agentForm.moneda}
                            onChange={handleAgentChange}
                            className={cn(fieldClass, 'mt-1 w-full')}
                          >
                            <option value="USD">USD</option>
                            <option value="HNL">HNL</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(300px,420px)_1fr]">
                        <div className="space-y-3">
                          <div className="border-b border-slate-200 pb-2 dark:border-slate-800">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                              Costos
                            </h3>
                          </div>

                          {quotationContainers.length > 0 && (
                            <div className="space-y-3">
                              <p className={labelClass}>
                                Costos del proveedor por contenedor
                              </p>

                              {quotationContainers.map((container) => {
                                const currentLine = containerRateLines.find(
                                  (line) => line.quotation_container_id === container.id
                                )
                                const containerQuantity = Number(container.quantity || 0)
                                const unitCost = Number(currentLine?.ocean_freight || 0)
                                const totalContainerCost =
                                  containerQuantity * unitCost

                                return (
                                  <div
                                    key={container.id}
                                    className={cn(
                                      mutedCardClass,
                                      'space-y-3 p-3'
                                    )}
                                  >
                                    <div>
                                      <p className={valueClass}>
                                        {container.container_type_name}
                                      </p>
                                      <p className="text-sm text-slate-500 dark:text-slate-400">
                                        Cantidad: {container.quantity}
                                      </p>
                                    </div>

                                    <div className="grid gap-2">
                                      <label className={labelClass}>
                                        Costo por contenedor
                                      </label>

                                      <input
                                        type="number" inputMode="decimal"
                                        placeholder="Costo unitario proveedor"
                                        value={currentLine?.ocean_freight || ''}
                                        onChange={(e) => {
                                          const value = e.target.value

                                          setContainerRateLines((prev) => {
                                            const exists = prev.some(
                                              (line) =>
                                                line.quotation_container_id === container.id
                                            )

                                            if (exists) {
                                              return prev.map((line) =>
                                                line.quotation_container_id === container.id
                                                  ? { ...line, ocean_freight: value }
                                                  : line
                                              )
                                            }

                                            return [
                                              ...prev,
                                              {
                                                quotation_container_id: container.id,
                                                container_type_name:
                                                  container.container_type_name,
                                                quantity: container.quantity,
                                                ocean_freight: value,
                                              },
                                            ]
                                          })
                                        }}
                                        className={cn(fieldClass, 'w-full sm:max-w-[220px]')}
                                      />

                                      <p className="text-sm text-slate-500 dark:text-slate-400">
                                        {containerQuantity} × USD{' '}
                                        {formatCurrency(unitCost)} ={' '}
                                        <span className={valueClass}>
                                          USD {formatCurrency(totalContainerCost)}
                                        </span>
                                      </p>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {quotationContainers.length === 0 && (
                            <div>
                              {isAirConsolidatedQuote() && (
                                <div className="mb-3 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-900">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (airFreightEntryMode === 'all_in') return
                                      const currentValue = Number(agentForm.ocean_freight || 0)
                                      const chargeableKg = getChargeableKg()
                                      setAgentForm((current) => ({
                                        ...current,
                                        ocean_freight:
                                          currentValue > 0
                                            ? String(currentValue * chargeableKg)
                                            : '',
                                      }))
                                      setAirFreightEntryMode('all_in')
                                    }}
                                    className={cn(
                                      'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                                      airFreightEntryMode === 'all_in'
                                        ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-700 dark:text-white'
                                        : 'text-slate-500 dark:text-slate-400'
                                    )}
                                  >
                                    Tarifa All In
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (airFreightEntryMode === 'per_kg') return
                                      const currentValue = Number(agentForm.ocean_freight || 0)
                                      const chargeableKg = getChargeableKg()
                                      setAgentForm((current) => ({
                                        ...current,
                                        ocean_freight:
                                          currentValue > 0 && chargeableKg > 0
                                            ? String(currentValue / chargeableKg)
                                            : '',
                                      }))
                                      setAirFreightEntryMode('per_kg')
                                    }}
                                    className={cn(
                                      'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                                      airFreightEntryMode === 'per_kg'
                                        ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-700 dark:text-white'
                                        : 'text-slate-500 dark:text-slate-400'
                                    )}
                                  >
                                    Tarifa por KG
                                  </button>
                                </div>
                              )}
                              <label className={labelClass}>
                                {isAirConsolidatedQuote()
                                  ? airFreightEntryMode === 'all_in'
                                    ? 'Costo All In proveedor'
                                    : 'Tarifa por KG proveedor'
                                  : 'Costo proveedor'}
                              </label>

                              <input
                                name="ocean_freight"
                                placeholder={
                                  isAirConsolidatedQuote()
                                    ? airFreightEntryMode === 'all_in'
                                      ? 'Ej. 1260.00'
                                      : 'Ej. 3.50'
                                    : getFreightDescription()
                                }
                                value={agentForm.ocean_freight}
                                onChange={handleAgentChange}
                                className={cn(fieldClass, 'mt-1 w-full')}
                              />
                              {isAirConsolidatedQuote() &&
                                airFreightEntryMode === 'all_in' && (
                                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                                    Equivale a {agentForm.moneda || 'USD'}{' '}
                                    {formatCurrency(
                                      getChargeableKg() > 0
                                        ? Number(agentForm.ocean_freight || 0) /
                                            getChargeableKg()
                                        : 0
                                    )}
                                    /KG sobre {formatCurrency(getChargeableKg())} KG
                                    facturables.
                                  </p>
                                )}
                            </div>
                          )}
                        </div>

                        <div className="space-y-3">
                          <div className="border-b border-slate-200 pb-2 dark:border-slate-800">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                              Tránsito
                            </h3>
                          </div>

                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-4">
                          {showCarrierInput && (
                            <div>
                              <label className={labelClass}>
                                Carrier
                              </label>

                              <CarrierCombobox
                                value={agentForm.carrier}
                                onChange={(code) =>
                                  setAgentForm({ ...agentForm, carrier: code })
                                }
                                filterType={getCarrierFilterType()}
                                className="mt-1"
                                disabled={isAgentQuoteFormActionDisabled}
                              />
                            </div>
                          )}

                          <div>
                            <label className={labelClass}>
                              Tránsito
                            </label>

                            <input
                              name="transit_time"
                              placeholder="Tránsito"
                              value={agentForm.transit_time}
                              onChange={handleAgentChange}
                              className={cn(fieldClass, 'mt-1 w-full')}
                            />
                          </div>

                          <div>
                            <label className={labelClass}>
                              Transbordo
                            </label>

                            {isAirQuote() ? (
                              <input
                                className={cn(fieldClass, 'mt-1 w-full')}
                                placeholder="BCN-LGG-ATL-MIA-SAP"
                                value={agentForm.transshipment}
                                onChange={(e) =>
                                  setAgentForm({
                                    ...agentForm,
                                    transshipment: e.target.value,
                                  })
                                }
                              />
                            ) : (
                              <select
                                className={cn(fieldClass, 'mt-1 w-full')}
                                value={agentForm.transshipment}
                                onChange={(e) =>
                                  setAgentForm({ ...agentForm, transshipment: e.target.value })
                                }
                              >
                                <option value="">Transbordo</option>
                                <option value="Directo">Directo</option>
                                <option value="Sí">Sí</option>
                                <option value="Via Panamá">Via Panamá</option>
                                <option value="Via Cartagena">Via Cartagena</option>
                                <option value="Via Kingston">Via Kingston</option>
                                <option value="Via Miami">Via Miami</option>
                              </select>
                            )}
                          </div>

                          <div>
                            <label className={labelClass}>
                              Días libres
                            </label>

                            <input
                              className={cn(fieldClass, 'mt-1 w-full')}
                              type="number" inputMode="decimal"
                              min="0"
                              step="1"
                              placeholder="Días libres destino"
                              value={agentForm.free_days_destination}
                              onChange={(e) =>
                                setAgentForm({
                                  ...agentForm,
                                  free_days_destination: e.target.value,
                                })
                              }
                            />
                          </div>

                          <div>
                            <label className={labelClass}>
                              Vigencia tarifa
                            </label>
                            <input
                              type="date"
                              name="valid_until"
                              value={agentForm.valid_until}
                              onChange={handleAgentChange}
                              className={cn(fieldClass, 'mt-1 w-full')}
                            />
                          </div>

                          <div>
                            <label className={labelClass}>
                              ETD
                            </label>

                            <input
                              type="date"
                              name="etd"
                              value={agentForm.etd}
                              onChange={handleAgentChange}
                              className={cn(fieldClass, 'mt-1 w-full')}
                            />
                          </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
                      {['EXW', 'FCA'].includes(selectedQuote?.incoterm || '') && (
                        <div>
                          <label className={labelClass}>
                            Costo EXW / Recolección en origen
                          </label>

                          <input
                            type="number" inputMode="decimal"
                            name="exw_cost"
                            value={agentForm.exw_cost}
                            onChange={handleAgentChange}
                            className={cn(fieldClass, 'mt-1 w-full')}
                            placeholder="0.00"
                          />
                        </div>
                      )}

                      {normalizeText(selectedQuote.quote_type) === 'fcl' && (
                        <div>
                          <label htmlFor="agent-mbl-quantity" className={labelClass}>Cantidad de MBL</label>
                          <input
                            id="agent-mbl-quantity"
                            type="number" inputMode="decimal"
                            name="mbl_quantity"
                            min="1"
                            step="1"
                            required
                            value={agentForm.mbl_quantity}
                            onChange={handleAgentChange}
                            className={cn(fieldClass, 'mt-1 w-full')}
                          />
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {getMblQuantity(agentForm)} MBL × {agentForm.moneda || 'USD'} {formatCurrency(Number(agentForm.mbl_fee || 0))} por MBL.
                            {' '}Se prorratea entre los {totalContainersQty} contenedores de esta cotización.
                          </p>
                        </div>
                      )}

                        <div className="col-span-full w-full max-w-2xl">
                          <label htmlFor="agent-internal-notes" className={labelClass}>
                            Notas internas de la tarifa (opcional)
                          </label>
                          <textarea
                            id="agent-internal-notes"
                            name="internal_notes"
                            rows={3}
                            value={agentForm.internal_notes}
                            onChange={handleAgentChange}
                            disabled={isAgentQuoteFormActionDisabled}
                            placeholder="Ej.: Se eligió por salida directa y mayor cantidad de días libres."
                            aria-describedby="agent-internal-notes-help"
                            className={cn(fieldClass, 'mt-1 h-auto min-h-24 w-full resize-y py-3')}
                          />
                          <p id="agent-internal-notes-help" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Comentarios de esta opción para el equipo. No aparecen en el PDF comercial.
                          </p>
                        </div>

                      <div className="col-span-full w-full max-w-4xl">
                        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700/60 dark:bg-slate-900/60">
                          <div className="flex items-center justify-between gap-4">
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                Costo base Sari
                              </p>
                              <p className="mt-1 text-3xl font-bold text-slate-900 dark:text-white">
                                {agentForm.moneda || 'USD'}{' '}
                                {agentTotalCost.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </p>
                            </div>

                            <button
                              onClick={saveAgentQuote}
                              disabled={isAgentQuoteFormActionDisabled || isBusy('agent-quote')}
                              className="flex shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                            >
                              <Save className="h-3.5 w-3.5" />
                              {isBusy('agent-quote')
                                ? 'Guardando…'
                                : editingAgentQuoteId
                                  ? 'Actualizar Tarifa'
                                  : 'Guardar Tarifa'}
                            </button>
                          </div>

                          <div className="my-4 border-t border-slate-100 dark:border-slate-800" />

                          <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-900/40 dark:bg-blue-950/20">
                            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                              Cómo se calcula
                            </p>

                            {isAirConsolidatedQuote() && (
                              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                                <div>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Peso real
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white">
                                    {formatCurrency(getAirConsolidatedWeights().actualWeightKg)} KG
                                  </p>
                                </div>
                                <div>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Peso volumétrico
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white">
                                    {formatCurrency(totalCargoCbm)} CBM ×{' '}
                                    {AIR_VOLUMETRIC_KG_PER_CBM.toFixed(4)} ={' '}
                                    {formatCurrency(getAirConsolidatedWeights().volumetricWeightKg)} KG
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    Equivale a (largo × ancho × alto en cm) ÷{' '}
                                    {AIR_VOLUMETRIC_DIVISOR_CM3}.
                                  </p>
                                </div>
                                <div>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Peso cobrable
                                  </p>
                                  <p className="font-semibold text-blue-700 dark:text-blue-300">
                                    MAX(real, volumétrico) ={' '}
                                    {formatCurrency(getChargeableKg())} KG
                                  </p>
                                </div>
                              </div>
                            )}

                            <div className="mt-3 space-y-2 border-t border-blue-100 pt-3 text-sm dark:border-blue-900/40">
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-600 dark:text-slate-300">
                                  {isAirConsolidatedQuote()
                                    ? airFreightEntryMode === 'all_in'
                                      ? `Tarifa All In (${agentForm.moneda || 'USD'} ${formatCurrency(getChargeableKg() > 0 ? Number(agentForm.ocean_freight || 0) / getChargeableKg() : 0)}/KG equivalente)`
                                      : `${formatCurrency(getChargeableKg())} KG × ${agentForm.moneda || 'USD'} ${formatCurrency(Number(agentForm.ocean_freight || 0))}/KG`
                                    : 'Flete proveedor'}
                                </span>
                                <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                                  {agentForm.moneda || 'USD'} {formatCurrency(totalOceanFreight)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-600 dark:text-slate-300">EXW / Recolección</span>
                                <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                                  {agentForm.moneda || 'USD'} {formatCurrency(Number(agentForm.exw_cost || 0))}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-600 dark:text-slate-300">MBL / Documentación del agente ({getMblQuantity(agentForm)} × {formatCurrency(Number(agentForm.mbl_fee || 0))})</span>
                                <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                                  {agentForm.moneda || 'USD'} {formatCurrency(getAgentMblTotal(agentForm))}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-600 dark:text-slate-300">
                                  Profit agente ({formatCurrency(Number(agentForm.profit_per_container || 0))} × {totalContainersQty})
                                </span>
                                <span className="font-medium tabular-nums text-slate-900 dark:text-white">
                                  {agentForm.moneda || 'USD'}{' '}
                                  {formatCurrency(Number(agentForm.profit_per_container || 0) * totalContainersQty)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4 border-t border-blue-200 pt-2 font-bold dark:border-blue-800/60">
                                <span className="text-slate-900 dark:text-white">Costo Base Sari</span>
                                <span className="tabular-nums text-blue-800 dark:text-blue-200">
                                  {agentForm.moneda || 'USD'} {formatCurrency(agentTotalCost)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div>
                            <p className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                              Venta sugerida con margen
                            </p>
                            <div className="grid gap-2 sm:grid-cols-5">
                              {suggestedSales.map((item) => (
                                <div
                                  key={item.margin}
                                  className="rounded-xl border border-slate-100 bg-slate-50 p-3 transition hover:border-emerald-200 hover:bg-emerald-50 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-emerald-900/40 dark:hover:bg-emerald-950/20"
                                >
                                  <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                    +{item.margin}%
                                  </p>
                                  <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                                    {agentForm.moneda || 'USD'}{' '}
                                    {item.sale.toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <div
                  id="pricing-agent-quotes"
                  ref={agentQuotesSectionRef}
                  className={cn(cardClass, 'scroll-mt-28 p-6')}
                >
                  <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                        Tarifas de Agentes
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Compara opciones por costo, transito, carrier y rentabilidad.
                      </p>
                    </div>

                    {isFclQuote && (
                      <div className="inline-flex w-fit rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
                        <button
                          type="button"
                          onClick={() => setAgentQuotesViewMode('cards')}
                          className={cn(
                            'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                            agentQuotesViewMode === 'cards'
                              ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                          )}
                        >
                          <LayoutGrid className="h-4 w-4" />
                          Cards
                        </button>
                        <button
                          type="button"
                          onClick={() => setAgentQuotesViewMode('table')}
                          className={cn(
                            'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                            agentQuotesViewMode === 'table'
                              ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                          )}
                        >
                          <Table2 className="h-4 w-4" />
                          Tabla
                        </button>
                      </div>
                    )}
                  </div>

                  {agentQuotes.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No hay tarifas de agentes registradas.
                    </p>
                  ) : (
                    <>
                      {agentQuotes.length > 0 && (
                        <div className="mb-5 grid gap-3 md:grid-cols-3">
                          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/50 dark:bg-blue-950/30">
                            <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
                              Mejor costo
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {getAgentQuoteProviderName(bestCostQuote)}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              USD {formatCurrency(bestCostQuote ? getAgentQuoteFinalCost(bestCostQuote) : 0)}
                            </p>
                          </div>

                          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                              Más rápido
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {fastestQuote
                                ? getAgentQuoteProviderName(fastestQuote)
                                : 'Sin información'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {fastestQuote
                                ? `${getValidTransitDays(fastestQuote)} días`
                                : 'Sin información'}
                            </p>
                          </div>

                          <div className={cn(cardClass, 'bg-slate-50 p-4 dark:bg-slate-950')}>
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              Tarifa seleccionada
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {activeQuote
                                ? getAgentQuoteProviderName(activeQuote)
                                : 'Sin seleccionar'}
                            </p>
                            {activeQuote ? (
                              <>
                                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                  {showCarrierInput && activeQuote.carrier
                                    ? `${activeQuote.carrier} · `
                                    : ''}
                                  {activeQuote.transit_time ||
                                    activeQuote.transit ||
                                    'N/A'}{' '}
                                  días
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  ETD: {formatDisplayDate(activeQuote.etd)}
                                </p>
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  USD {formatCurrency(getAgentQuoteFinalCost(activeQuote))}
                                </p>
                              </>
                            ) : (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Pendiente
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {isFclQuote && agentQuotesViewMode === 'table' ? (
                        <FclAgentComparisonTable
                          agentQuotes={agentQuotes}
                          selectedQuote={selectedQuote}
                          chargeOverrides={fclTableChargeOverrides}
                          bestCostQuoteId={bestCostQuote?.id || null}
                          fastestQuoteId={fastestQuote?.id || null}
                          selectedAgentQuoteId={selectedAgentQuote?.id || null}
                          isPricingActionDisabled={isPricingActionDisabled}
                          showCarrierInput={showCarrierInput}
                          getAgentQuoteBaseCost={getAgentQuoteBaseCost}
                          getAgentQuoteContainersQty={getAgentQuoteContainersQty}
                          getAgentQuoteProviderName={getAgentQuoteProviderName}
                          getValidTransitDays={getValidTransitDays}
                          formatCurrency={formatCurrency}
                          formatDisplayDate={formatDisplayDate}
                          taxRate={defaultTaxRate}
                          onChargeOverridesChange={setFclTableChargeOverrides}
                          onSaveTable={saveFclTableOverrides}
                          canEditNotes={!isAgentQuoteFormActionDisabled && selectedQuote.status === 'Pendiente de Fijar Precios'}
                          onSaveNotes={saveAgentQuoteNotes}
                          onSelectQuote={(quote) => {
                            setSelectedRateForConfirm(quote)
                            setConfirmSelectRateOpen(true)
                          }}
                        />
                      ) : (
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {agentQuotes.map((quote) => {
                              const finalSariCost = getAgentQuoteFinalCost(quote)
                              const baseCost = getAgentQuoteBaseCost(quote)
                              const showContainerBreakdown = ['fcl', 'ftl'].includes(
                                normalizeText(selectedQuote.quote_type)
                              )
                              const airRatePerKg = getAgentAirRatePerKg(quote)
                              const actualWeightKg =
                                Number(quote.actual_weight_kg || 0) ||
                                getAirConsolidatedWeights().actualWeightKg
                              const volumetricWeightKg =
                                Number(quote.volumetric_weight_kg || 0) ||
                                getAirConsolidatedWeights().volumetricWeightKg
                              const chargeableWeightKg =
                                Number(quote.chargeable_weight_kg || 0) ||
                                getAirConsolidatedWeights().chargeableWeightKg
                              const isBestCost = isBestCostQuote(quote)
                              const isFastest = isFastestQuote(quote)
                              const isNew = highlightedAgentQuoteId === quote.id
                              const isSelected = isSelectedQuote(quote)

                              return (
                                <div
                                  key={quote.id}
                                  id={`agent-quote-${quote.id}`}
                                  className={`rounded-2xl border p-6 shadow-sm transition ${getAgentQuoteCardClass(
                                    quote
                                  )} ${isNew ? 'ring-2 ring-green-400 ring-offset-2 dark:ring-offset-slate-950' : ''}`}
                                >
                                  <div className="mb-4 flex items-start justify-between gap-3">
                                    <div>
                                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                        {quote.agente_nombre ||
                                          quote.agent_name ||
                                          quote.agent ||
                                          'Agente'}
                                      </h3>
                                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                        {showCarrierInput && quote.carrier && (
                                          <CarrierBadge code={quote.carrier} size="sm" />
                                        )}
                                        <span>
                                          {quote.transit_time || quote.transit || 'N/A'} dias
                                        </span>
                                      </p>
                                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                        Ingresada: {formatDateTime(quote.created_at, 'N/A')}
                                      </p>
                                    </div>

                                    <div className="flex flex-wrap justify-end gap-2">
                                      {isNew && (
                                        <span className="rounded-full bg-green-100 px-2 py-1 text-[11px] font-semibold text-green-700 dark:bg-green-900/40 dark:text-green-300">
                                          Nueva
                                        </span>
                                      )}

                                      {isSelected && (
                                        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                                          ✓ Seleccionada
                                        </span>
                                      )}

                                      {isBestCost && (
                                        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                          Mejor costo
                                        </span>
                                      )}

                                      {isFastest && (
                                        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                          Más rápido
                                        </span>
                                      )}

                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.stopPropagation()
                                          setDeleteAgentQuoteId(quote.id)
                                        }}
                                        disabled={isPricingActionDisabled || isSelected}
                                        className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                        title="Eliminar tarifa"
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>

                                  {showContainerBreakdown && (
                                    <AgentContainerRateBreakdown
                                      rates={quote.container_rates}
                                      currency={quote.moneda || 'USD'}
                                      formatCurrency={formatCurrency}
                                    />
                                  )}

                                  {isAirConsolidatedQuote() ? (
                                    <div className="grid grid-cols-2 gap-3 text-sm">
                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          {quote.moneda || 'USD'}{' '}
                                          {formatCurrency(airRatePerKg)}/KG
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          Tarifa proveedor
                                        </p>
                                      </div>

                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          USD {formatCurrency(baseCost)}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          Flete calculado
                                        </p>
                                      </div>

                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          {formatCurrency(actualWeightKg)} KG
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          Peso real
                                        </p>
                                      </div>

                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          {formatCurrency(volumetricWeightKg)} KG
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          Peso volumétrico
                                        </p>
                                      </div>

                                      <div className={cn(mutedCardClass, 'col-span-2 p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          {formatCurrency(chargeableWeightKg)} KG
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          Peso cobrable
                                        </p>
                                      </div>

                                      <div className="col-span-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm font-semibold text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-100">
                                        Cálculo: {quote.moneda || 'USD'}{' '}
                                        {formatCurrency(airRatePerKg)}/KG ×{' '}
                                        {formatCurrency(chargeableWeightKg)} KG ={' '}
                                        {quote.moneda || 'USD'}{' '}
                                        {formatCurrency(baseCost)}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-3 text-sm">
                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          {quote.moneda || 'USD'} {formatCurrency(baseCost)}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          {showContainerBreakdown ? 'Costo base total' : 'Costo base'}
                                        </p>
                                      </div>

                                      <div className={cn(mutedCardClass, 'p-3')}>
                                        <p className="text-base font-bold text-slate-900 dark:text-white">
                                          USD {formatCurrency(finalSariCost)}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                          {showContainerBreakdown ? 'Costo final total' : 'Costo final'}
                                        </p>
                                      </div>
                                    </div>
                                  )}

                                  <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
                                    <div className="grid grid-cols-2 gap-3 text-xs text-slate-500 dark:text-slate-400">
                                    {showCarrierInput && quote.carrier && (
                                      <div>
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                                          Carrier:
                                        </span>{' '}
                                        <CarrierBadge code={quote.carrier} size="sm" showName />
                                      </div>
                                    )}

                                    <div>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        Vigencia:
                                      </span>{' '}
                                      {formatDisplayDate(
                                        quote.valid_until || quote.validity_date
                                      )}
                                    </div>

                                    <div>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        ETD:
                                      </span>{' '}
                                      {formatDisplayDate(quote.etd)}
                                    </div>

                                    <div>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        EXW:
                                      </span>{' '}
                                      USD{' '}
                                      {Number(
                                        quote.exw_amount || quote.exw_cost || 0
                                      ).toFixed(2)}
                                    </div>

                                    <div>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        MBL ({getMblQuantity(quote)} × {formatCurrency(Number(quote.mbl_fee || 0))}):
                                      </span>{' '}
                                      USD{' '}
                                      {getAgentMblTotal(quote).toFixed(2)}
                                    </div>

                                    <div>
                                      <span className="font-medium text-slate-700 dark:text-slate-300">
                                        Transbordo:
                                      </span>{' '}
                                      {quote.transshipment || quote.transbordo || 'N/A'}
                                    </div>

                                    <div>
                                      <span className="font-medium text-slate-700 dark:text-slate-300">
                                        Dias libres:
                                      </span>{' '}
                                      {quote.free_days_destination ||
                                        quote.free_days ||
                                        quote.dias_libres ||
                                        'N/A'}
                                    </div>
                                    </div>
                                  </div>

                                    <div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                                      <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Notas internas de la tarifa</p>
                                      <AgentQuoteNotes
                                        notes={quote.internal_notes}
                                        providerName={getAgentQuoteProviderName(quote)}
                                        canEdit={!isAgentQuoteFormActionDisabled && selectedQuote.status === 'Pendiente de Fijar Precios'}
                                        onSave={(notes) => saveAgentQuoteNotes(quote.id, notes)}
                                      />
                                    </div>

                                  <div className="mt-5 flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleEditAgentQuote(quote)}
                                      disabled={!canManagePricing}
                                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                      Editar
                                    </button>

                                    <button
                                      type="button"
                                      disabled={isPricingActionDisabled || (isSelected && normalizeText(selectedQuote.quote_type) !== 'fcl')}
                                      onClick={() => {
                                        setSelectedRateForConfirm(quote)
                                        setConfirmSelectRateOpen(true)
                                      }}
                                      className={
                                        isSelected
                                          ? 'rounded-xl bg-blue-100 px-4 py-2 text-sm font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                                          : primaryButtonClass
                                      }
                                    >
                                      {isSelected
                                        ? normalizeText(selectedQuote.quote_type) === 'fcl' ? 'Aplicar costo' : 'Tarifa seleccionada'
                                        : 'Seleccionar tarifa'}
                                    </button>
                                  </div>
                                </div>
                              )
                      })}
                      </div>
                      )}
                    </>
                  )}
                    </div>
                  </>
                )}

                <Card id="pricing-sale" className="scroll-mt-28">
                  {!isMiamiFlow && (
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                      <CardTitle>Detalle de Venta al Cliente</CardTitle>
                      {canManagePricing && (
                        <PricingLineTemplates
                          key={selectedQuote.id}
                          quotation={selectedQuote}
                          clientName={selectedQuote.clientes?.nombre}
                          containers={quotationContainers}
                          pricingItems={pricingItems}
                          taxRate={defaultTaxRate}
                          canManage={canManagePricing}
                          canApply={!isPricingActionDisabled}
                          createdBy={profile?.id}
                          onApply={applyPricingLineTemplate}
                        />
                      )}
                    </CardHeader>
                  )}

                  <CardContent className="space-y-4">
                    {!isMiamiFlow && (
                      <>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700/60 dark:bg-slate-800/30">
                          <div className="grid gap-3 sm:grid-cols-[160px_1fr_80px]">
                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Tipo
                              </label>
                              <select
                                name="item_type"
                                value={pricingForm.item_type}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              >
                                {pricingItemTypeOptions.map((type) => (
                                  <option key={type} value={type}>
                                    {type}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Descripci&oacute;n
                              </label>
                              <input
                                name="description"
                                placeholder="Ej. Ocean Freight, Handling, BL Fee..."
                                value={pricingForm.description}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              />
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                QTY
                              </label>
                              <input
                                type="number" inputMode="decimal"
                                placeholder="1"
                                value={pricingForm.quantity}
                                onChange={(e) =>
                                  setPricingForm({
                                    ...pricingForm,
                                    quantity: e.target.value,
                                  })
                                }
                                className={fieldClass}
                              />
                            </div>
                          </div>

                          <div className="mt-3 grid gap-3 sm:grid-cols-4">
                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Costo unit.
                              </label>
                              <input
                                name="cost_amount"
                                type="number" inputMode="decimal"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                value={pricingForm.cost_amount}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              />
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Venta unit.
                              </label>
                              <input
                                name="sale_amount"
                                type="number" inputMode="decimal"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                value={pricingForm.sale_amount}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              />
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Moneda
                              </label>
                              <select
                                name="currency"
                                value={pricingForm.currency}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              >
                                <option value="USD">USD</option>
                                <option value="HNL">HNL</option>
                              </select>
                            </div>

                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Proveedor
                              </label>
                              <input
                                name="supplier"
                                placeholder="Agente / proveedor"
                                value={pricingForm.supplier}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              />
                            </div>
                          </div>

                          <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
                            <div className="flex flex-col gap-1">
                              <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Notas
                              </label>
                              <input
                                name="notes"
                                placeholder="Observaciones opcionales..."
                                value={pricingForm.notes}
                                onChange={handlePricingChange}
                                className={fieldClass}
                              />
                            </div>

                            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800">
                              <input
                                type="checkbox"
                                checked={pricingForm.taxable}
                                onChange={(e) =>
                                  setPricingForm({
                                    ...pricingForm,
                                    taxable: e.target.checked,
                                  })
                                }
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              ISV {defaultTaxRate}%
                            </label>

                            <button
                              onClick={savePricingItem}
                              disabled={isPricingActionDisabled || isBusy('pricing-item')}
                              className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              {isBusy('pricing-item') ? 'Agregando…' : 'Agregar cargo'}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3 dark:border-slate-700/60 dark:bg-slate-900/60">
                          <div className="flex items-center gap-6">
                            <div>
                              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                Subtotal
                              </p>
                              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                {pricingForm.currency} {formatCurrency(subtotal)}
                              </p>
                            </div>

                            <div className="h-8 w-px bg-slate-200 dark:bg-slate-700" />

                            <div>
                              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                ISV
                              </p>
                              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                {pricingForm.currency} {formatCurrency(taxAmount)}
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                              Total venta
                            </p>
                            <p className="text-xl font-bold text-slate-900 dark:text-white">
                              {pricingForm.currency} {formatCurrency(totalAmount)}
                            </p>
                          </div>
                        </div>
                      </>
                    )}

                    {isCustomsFlow && <section className={cardClass}>
                      <h2 className="font-semibold">Servicio de Aduanas</h2>
                      <p className="mt-2 text-sm text-slate-500">Cargos propios, sin comparativo de agentes. La entrega final se cotiza por separado cuando está incluida.</p>
                      <a className={secondaryButtonClass} href={`/quotations/${selectedQuote.id}/edit`}>Editar servicio y entrega final</a>
                    </section>}
                    {isMiamiFlow && !isCustomsFlow && (
                      <section className={cn(cardClass, 'p-5')}>
                        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/60 dark:bg-amber-950/20">
                          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                            Esta cotización usa el flujo Miami. Las tarifas fueron generadas automáticamente por el sistema. Puedes editar los pricing items y aprobar desde aquí.
                          </p>
                        </div>

                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                          Gestión operativa Miami
                        </h2>
                        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                          Esta cotización usa tarifas propias de {defaultSupplierName}. No requiere comparativo de agentes.
                        </p>

                        <div className="mt-4 grid gap-3 sm:grid-cols-4">
                          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Producto</p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {selectedQuote.service_product === 'miami_lcl'
                                ? 'Miami Consolidado LCL'
                                : 'Miami Consolidado Aéreo'}
                            </p>
                          </div>

                          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Incoterm</p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {selectedQuote.incoterm || 'N/A'}
                            </p>
                          </div>

                          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Origen</p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {selectedQuote.origen || 'N/A'}
                            </p>
                          </div>

                          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Destino</p>
                            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                              {selectedQuote.destino || 'N/A'}
                            </p>
                          </div>
                        </div>
                      </section>
                    )}

                    {isMiamiFlow && !isCustomsFlow && (
                      <section className={cn(cardClass, 'p-5')}>
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                              Editar carga / Recalcular Miami
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                              Ajusta piezas, dimensiones y peso para recalcular volumen y libras.
                            </p>
                          </div>

                          <div className="flex shrink-0 gap-2">
                            <button
                              type="button"
                              onClick={saveCargoLines}
                              disabled={isPricingActionDisabled || savingCargo}
                              className={primaryButtonClass}
                            >
                              {savingCargo ? 'Guardando...' : 'Guardar carga'}
                            </button>

                            <button
                              type="button"
                              className={secondaryButtonClass}
                              disabled={
                                isPricingActionDisabled ||
                                savingCargo ||
                                isBusy('miami-recalc') ||
                                !['miami_lcl', 'miami_air'].includes(
                                  selectedQuote.service_product
                                )
                              }
                              onClick={recalculateMiamiPricing}
                            >
                              {isBusy('miami-recalc') ? 'Recalculando…' : 'Recalcular'}
                            </button>
                          </div>
                        </div>

                        <div className="mt-4 space-y-3">
                          {cargoLines.length === 0 ? (
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                              No hay líneas de carga registradas.
                            </p>
                          ) : (
                            cargoLines.map((line, index) => (
                              <div
                                key={line.id}
                                className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
                              >
                                <div className="flex items-center gap-2.5 border-b border-slate-100 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                                  <p className="flex-1 text-sm font-medium text-slate-700 dark:text-slate-300">
                                    Línea #{index + 1}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setCargoLinePendingRemoval(line)}
                                    disabled={isPricingActionDisabled}
                                    className="flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-xs text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-red-900/50 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                                  >
                                    Quitar
                                  </button>
                                </div>

                                <div className="space-y-3 bg-white p-4 dark:bg-slate-950/40">
                                  <div className="grid gap-3 sm:grid-cols-3">
                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Cantidad
                                      </label>
                                      <input
                                        className={fieldClass}
                                        type="number" inputMode="decimal"
                                        min="1"
                                        value={line.quantity ?? ''}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'quantity', e.target.value)
                                        }
                                        placeholder="1"
                                      />
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Tipo de paquete
                                      </label>
                                      <select
                                        className={fieldClass}
                                        value={line.package_type ?? 'Caja'}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'package_type', e.target.value)
                                        }
                                      >
                                        <option>Caja</option>
                                        <option>Pallet</option>
                                        <option>Pieza</option>
                                      </select>
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Peso unit. (lbs)
                                      </label>
                                      <input
                                        className={fieldClass}
                                        type="number" inputMode="decimal"
                                        value={line.weight_lbs ?? ''}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'weight_lbs', e.target.value)
                                        }
                                        placeholder="0"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid gap-3 sm:grid-cols-4">
                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Largo
                                      </label>
                                      <input
                                        className={fieldClass}
                                        type="number" inputMode="decimal"
                                        value={line.length ?? ''}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'length', e.target.value)
                                        }
                                        placeholder="0"
                                      />
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Ancho
                                      </label>
                                      <input
                                        className={fieldClass}
                                        type="number" inputMode="decimal"
                                        value={line.width ?? ''}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'width', e.target.value)
                                        }
                                        placeholder="0"
                                      />
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Alto
                                      </label>
                                      <input
                                        className={fieldClass}
                                        type="number" inputMode="decimal"
                                        value={line.height ?? ''}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'height', e.target.value)
                                        }
                                        placeholder="0"
                                      />
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                      <label className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                                        Unidad
                                      </label>
                                      <select
                                        className={fieldClass}
                                        value={line.dimension_unit ?? 'in'}
                                        onChange={(e) =>
                                          updateCargoLine(line.id, 'dimension_unit', e.target.value)
                                        }
                                      >
                                        <option value="in">Pulgadas (in)</option>
                                        <option value="cm">Centímetros (cm)</option>
                                        <option value="mm">Milímetros (mm)</option>
                                        <option value="m">Metros (m)</option>
                                      </select>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ))
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setCargoLines((prev) => [
                                ...prev,
                                {
                                  id: crypto.randomUUID(),
                                  quantity: 1,
                                  package_type: 'Caja',
                                  length: '',
                                  width: '',
                                  height: '',
                                  dimension_unit: 'in',
                                  weight_lbs: '',
                                },
                              ])
                            }
                            disabled={isPricingActionDisabled}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-2.5 text-sm text-slate-400 hover:border-slate-400 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-500 dark:hover:border-slate-600 dark:hover:text-slate-300"
                          >
                            Agregar línea
                          </button>
                        </div>
                      </section>
                    )}

                    {isMiamiFlow ? (
                      <div className="mb-4 flex items-center justify-between">
                        <div>
                          <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                            Líneas de Cotización
                          </h3>

                          <p className="text-sm text-slate-500 dark:text-slate-400">
                            Administra cargos operativos y ajustes comerciales.
                          </p>
                        </div>

                        <button
                          type="button"
                          className={primaryButtonClass}
                          disabled={isPricingActionDisabled}
                          onClick={() => setShowAddChargeModal(true)}
                        >
                          + Agregar cargo
                        </button>
                      </div>
                    ) : (
                      <h3 className="text-lg font-semibold">
                      Líneas de Cotización
                      </h3>
                    )}

                    {showCargoInsuranceButton && (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
                        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            name="insurance_taxable"
                            checked={insuranceTaxable}
                            disabled={isPricingActionDisabled}
                            onChange={(event) =>
                              setInsuranceTaxable(event.target.checked)
                            }
                            className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500 dark:text-red-400"
                          />
                          Aplicar ISV {defaultTaxRate}% al seguro
                        </label>

                        <button
                          type="button"
                          className={secondaryButtonClass}
                          disabled={isPricingActionDisabled}
                          onClick={openCargoInsuranceCoverageDialog}
                        >
                          Aplicar seguro de carga
                        </button>
                        <button type="button" className={secondaryButtonClass} disabled={isPricingActionDisabled} onClick={() => {
                          if (ensureQuoteIsEditable()) setInsuranceCertificatesOpen(true)
                        }}>Gestionar certificados</button>
                      </div>
                    )}

                    {optionalClientRates.length > 0 && (
                      <section className={cn(cardClass, 'mb-4 p-5')}>
                        <div className={cn('flex items-center justify-between gap-4', isOptionalClientRatesOpen && 'mb-4')}>
                          <div>
                            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                              Cargos opcionales del cliente
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400">
                              Agrega manualmente cargos configurados en el perfil del cliente.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setIsOptionalClientRatesOpen((current) => !current)}
                            aria-expanded={isOptionalClientRatesOpen}
                            aria-controls="optional-client-rates-content"
                            className={cn(secondaryButtonClass, 'flex shrink-0 items-center gap-2')}
                          >
                            {isOptionalClientRatesOpen ? 'Ocultar' : 'Mostrar'}
                            <ChevronDown
                              className={cn(
                                'h-4 w-4 transition-transform',
                                isOptionalClientRatesOpen && 'rotate-180'
                              )}
                            />
                          </button>
                        </div>

                        {isOptionalClientRatesOpen && (
                        <div
                          id="optional-client-rates-content"
                          className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
                        >
                          <div className="grid grid-cols-[1fr_140px_120px] gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                            <span>Cargo</span>
                            <span className="text-right">Monto</span>
                            <span className="text-right">Acción</span>
                          </div>
                          {optionalClientRates.map((rate) => {
                            const alreadyAdded = pricingItems.some(
                              (item) => item.description === rate.rate_label
                            )
                            const currency = rate.currency || 'USD'

                            return (
                              <div
                                key={rate.rate_code}
                                className={`grid grid-cols-[1fr_140px_120px] items-center gap-4 border-b border-slate-100 px-4 py-2.5 last:border-0 dark:border-slate-800 ${
                                  alreadyAdded
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/10'
                                    : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/20'
                                }`}
                              >
                                <div>
                                  <p
                                    className={`text-sm font-medium ${
                                      alreadyAdded
                                        ? 'text-slate-400 dark:text-slate-500'
                                        : 'text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    {rate.rate_label}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {rate.category || 'Cargo opcional'}
                                    {rate.unit ? ` · ${rate.unit}` : ''}
                                  </p>
                                </div>

                                <div className="contents">
                                  <span className="text-right text-sm font-semibold text-slate-900 dark:text-white">
                                    {currency} {formatCurrency(Number(rate.amount || 0))}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() => addOptionalClientRate(rate)}
                                    disabled={isPricingActionDisabled || alreadyAdded || isBusy(`optional-rate:${rate.rate_code}`)}
                                    className={alreadyAdded ? 'text-right text-xs font-medium text-emerald-600 disabled:opacity-100 dark:text-emerald-400' : `${secondaryButtonClass} text-xs`}
                                  >
                                    {alreadyAdded ? 'Agregado' : 'Agregar'}
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                        )}
                      </section>
                    )}

                    {pricingItems.length === 0 ? (
                      <p className="text-gray-500">
                        No hay líneas de cotización.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                      <table className="min-w-[1100px] w-full text-left">
                        <thead className="bg-zinc-950 text-white">
                          <tr>
                            <th className="p-2 text-xs uppercase text-gray-500">Descripción</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Tipo</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Proveedor</th>
                            <th className="p-2 text-xs uppercase text-gray-500">QTY</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Costo Unit.</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Costo Total</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Venta Unit.</th>
                            <th className="p-2 text-xs uppercase text-gray-500">ISV</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Venta Total</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Margen</th>
                            <th className="p-2 text-xs uppercase text-gray-500">Acción</th>
                          </tr>
                        </thead>

                        <tbody>
                          {pricingItems.map((item) => {
                            const qty = Number(item.quantity || 1)
                            const subtotal = qty * Number(item.sale_amount || 0)
                            const tax = getPersistedPricingTax(item)
                            const persistedTotal = getPersistedPricingTotal(item)
                            const currency = item.currency || 'USD'
                            const costSubtotal =
                              qty * Number(item.cost_amount || 0)
                            const saleSubtotal =
                              qty * Number(item.sale_amount || 0)
                            const editingCost =
                              Number(editingPricingItemForm?.cost_amount || 0)
                            const editingSale =
                              Number(editingPricingItemForm?.sale_amount || 0)
                            const editingQty =
                              Number(editingPricingItemForm?.quantity || 0)
                            const displayCostSubtotal =
                              editingPricingItemId === item.id
                                ? editingCost * editingQty
                                : costSubtotal
                            const displaySaleSubtotal =
                              editingPricingItemId === item.id
                                ? editingSale * editingQty
                                : saleSubtotal
                            const displayTaxable =
                              editingPricingItemId === item.id
                                ? Boolean(editingPricingItemForm?.taxable)
                                : Boolean(item.taxable)
                            const displayTax = calculateTaxAmount(
                              displayTaxable,
                              displaySaleSubtotal,
                              defaultTaxRate
                            )
                            const displaySaleTotal =
                              displaySaleSubtotal + displayTax
                            const displayMargin =
                              displaySaleSubtotal - displayCostSubtotal
                            const margin = displayMargin

                            return (
                              <tr
                                key={item.id}
                                className={`border-b ${
                                  margin < 0
                                    ? 'bg-red-50 dark:bg-red-950/30'
                                    : margin === 0
                                    ? 'bg-slate-50 dark:bg-slate-900/40'
                                    : 'dark:bg-[#131c2e]'
                                }`}
                              >
                                <td className="min-w-[19rem] p-2 align-top text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <input
                                      value={editingPricingItemForm?.description || ''}
                                      onChange={(e) =>
                                        setEditingPricingItemForm({
                                          ...editingPricingItemForm,
                                          description: e.target.value,
                                        })
                                      }
                                      className="border rounded px-2 py-1 text-sm w-full"
                                    />
                                  ) : isInsurancePricingItem(item) ? (
                                    <div className="min-w-0">
                                      <span className="font-medium text-slate-900 dark:text-white">
                                        {item.description}
                                      </span>
                                      <InsuranceCalculationDetails notes={readInsuranceCertificate(item.insurance_certificate)
                                        ? certificateNotes(readInsuranceCertificate(item.insurance_certificate)!) : item.notes} />
                                    </div>
                                  ) : (
                                    item.description
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <select
                                      value={
                                        editingPricingItemForm?.item_type ||
                                        'Otro'
                                      }
                                      onChange={(e) =>
                                        setEditingPricingItemForm({
                                          ...editingPricingItemForm,
                                          item_type: e.target.value,
                                        })
                                      }
                                      className="w-full rounded border px-2 py-1 text-sm"
                                    >
                                      {pricingItemTypeOptions.map((type) => (
                                        <option key={type} value={type}>
                                          {type}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                      {item.item_type || 'Otro'}
                                    </span>
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {item.supplier || 'N/A'}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <input
                                      type="number" inputMode="decimal"
                                      value={editingPricingItemForm?.quantity || ''}
                                      onChange={(e) =>
                                        setEditingPricingItemForm({
                                          ...editingPricingItemForm,
                                          quantity: e.target.value,
                                        })
                                      }
                                      className="border rounded px-2 py-1 text-sm w-20"
                                    />
                                  ) : (
                                    item.quantity
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <input
                                      type="number" inputMode="decimal"
                                      step="0.01"
                                      value={editingPricingItemForm?.cost_amount || ''}
                                      onChange={(e) =>
                                        setEditingPricingItemForm({
                                          ...editingPricingItemForm,
                                          cost_amount: e.target.value,
                                        })
                                      }
                                      className="border rounded px-2 py-1 text-sm w-full"
                                    />
                                  ) : (
                                    `${currency} ${formatCurrency(item.cost_amount || 0)}`
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {currency} {formatCurrency(displayCostSubtotal)}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <input
                                      type="number" inputMode="decimal"
                                      step="0.01"
                                      value={editingPricingItemForm?.sale_amount || ''}
                                      onChange={(e) =>
                                        setEditingPricingItemForm({
                                          ...editingPricingItemForm,
                                          sale_amount: e.target.value,
                                        })
                                      }
                                      className="border rounded px-2 py-1 text-sm w-full"
                                    />
                                  ) : (
                                    `${currency} ${formatCurrency(item.sale_amount)}`
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(
                                          editingPricingItemForm?.taxable
                                        )}
                                        onChange={(e) =>
                                          setEditingPricingItemForm({
                                            ...editingPricingItemForm,
                                            taxable: e.target.checked,
                                          })
                                        }
                                        className="h-4 w-4 rounded border-slate-300"
                                      />
                                      {currency} {displayTax.toFixed(2)}
                                    </label>
                                  ) : (
                                    `${currency} ${tax.toFixed(2)}`
                                  )}
                                </td>

                                <td className="p-2 text-sm font-bold">
                                  {editingPricingItemId === item.id
                                    ? `${currency} ${formatCurrency(displaySaleTotal)}`
                                    : `${currency} ${formatCurrency(persistedTotal)}`
                                  }
                                </td>

                                <td className="p-2 text-sm font-semibold">
                                  <span
                                    className={`font-semibold ${
                                      margin > 0
                                        ? 'text-green-600'
                                        : margin < 0
                                        ? 'text-red-600'
                                        : 'text-yellow-600'
                                    }`}
                                  >
                                    {currency} {formatCurrency(margin)}
                                  </span>
                                  {displaySaleSubtotal > 0 && (
                                    <span className="block text-xs text-slate-400 dark:text-slate-500">
                                      {((margin / displaySaleSubtotal) * 100).toFixed(1)}%
                                    </span>
                                  )}
                                </td>

                                <td className="p-2 text-sm">
                                  {editingPricingItemId === item.id ? (
                                    <div className="flex gap-2">
                                      <button
                                        onClick={() => updatePricingItem(item)}
                                        disabled={isPricingActionDisabled || isBusy('pricing-item-update')}
                                        className="text-green-600 font-medium disabled:opacity-50"
                                      >
                                        {isBusy('pricing-item-update') ? 'Guardando…' : 'Guardar'}
                                      </button>

                                      <button
                                        onClick={cancelEditingPricingItem}
                                        className="text-gray-500 font-medium"
                                      >
                                        Cancelar
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex gap-3">
                                      <button
                                        onClick={() => startEditingPricingItem(item)}
                                        disabled={isPricingActionDisabled}
                                        className="text-blue-600 font-medium"
                                      >
                                        Modificar
                                      </button>

                                      <button
                                        onClick={() => setDeletePricingItemId(item.id)}
                                        disabled={isPricingActionDisabled}
                                        className="text-red-600 font-medium"
                                      >
                                        Eliminar
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <div id="pricing-options" className="scroll-mt-28">
                  <QuotationOptionsPanel
                    options={commercialOptions}
                    disabled={isPricingActionDisabled}
                    saving={savingCommercialOption}
                    formatCurrency={formatCurrency}
                    onSave={saveCurrentPricingAsOption}
                    onEdit={updateDraftCommercialOptionDetails}
                    onDelete={deleteDraftCommercialOption}
                    onViewSource={viewSourceAgentQuote}
                    onPreview={previewQuotationPdf}
                    onPrintOption={printCommercialOption}
                  />
                </div>

                <div
                  id="pricing-close"
                  className={cn(cardClass, 'scroll-mt-28 p-6')}
                >
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                    Observaciones generales para Cliente (PDF)
                  </h3>

                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Se mostrarán en todas las opciones. Las condiciones exclusivas se
                    editan dentro de cada opción comercial.
                  </p>

                  <textarea
                    value={clientNotes}
                    onChange={(e) => setClientNotes(e.target.value)}
                    className={cn(fieldClass, 'mt-4 h-auto min-h-[140px] w-full max-w-2xl resize-y py-3')}
                    placeholder="Ej: Tarifas sujetas a espacio con naviera..."
                  />

                  <div className="mt-4 flex max-w-2xl items-center justify-end gap-3">
                    {clientNotesDirty && (
                      <span role="status" className="text-xs font-medium text-amber-700 dark:text-amber-300">
                        Cambios sin guardar
                      </span>
                    )}
                    <button
                      type="button"
                      className={primaryButtonClass}
                      onClick={saveClientNotes}
                      disabled={isPricingActionDisabled || !clientNotesDirty || isBusy('client-notes')}
                    >
                      {isBusy('client-notes') ? 'Guardando…' : 'Guardar observaciones'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col justify-end gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={previewQuotationPdf}
                    disabled={selectedQuoteLoading}
                    className={cn(
                      secondaryButtonClass,
                      'inline-flex items-center justify-center gap-2'
                    )}
                  >
                    <FileText className="h-4 w-4" />
                    Previsualizar PDF
                  </button>

                  <button
                    onClick={approvePricing}
                    disabled={isPricingActionDisabled || isBusy('approve')}
                    className="rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
                  >
                    {isWonRepricing(selectedQuote.status, selectedQuote.repricing_return_status) &&
                      !requiresNewCommercialOptionSelection(commercialOptions, agentQuotes.find((agent) => agent.is_selected)?.id)
                      ? 'Aprobar ajuste y volver a Ganada' : 'Aprobar Pricing'}
                  </button>

                  <button
                    onClick={markAsSentToClient}
                    disabled={isPricingActionDisabled || isBusy('send')}
                    className="rounded-xl bg-green-600 px-8 py-3 text-sm font-bold text-white transition hover:bg-green-700 disabled:opacity-50"
                  >
                    {isBusy('send') ? 'Registrando envío…' : 'Marcar como Enviada al Cliente'}
                  </button>
                </div>

                <Card className={cardClass}>
                  <CardHeader>
                    <CardTitle>Resumen Comercial</CardTitle>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {hasMixedCurrencies && (
                      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
                        <p className="font-semibold">
                          Las líneas mezclan monedas ({pricingCurrencies.join(', ')}). No se pueden sumar ni aprobar así.
                        </p>
                        <p className="mt-1">Deja todas las líneas en una sola moneda. Totales por moneda:</p>
                        <ul className="mt-2 space-y-1">
                          {totalsByCurrency.map((row) => (
                            <li key={row.currency} className="tabular-nums">
                              {row.currency}: costo {formatCurrency(row.cost)} · venta con ISV {formatCurrency(row.saleWithTax)} · profit {formatCurrency(row.profit)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {!hasMixedCurrencies && (
                    <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-gray-500 dark:text-slate-400">Costo Base Sari</p>
                      <p className="text-xl font-bold dark:text-white">
                        {summaryCurrency} {formatCurrency(totalCost)}
                      </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-gray-500 dark:text-slate-400">Venta Cliente (con ISV)</p>
                      <p className="text-xl font-bold dark:text-white">
                        {summaryCurrency} {formatCurrency(totalSaleWithTax)}
                      </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-gray-500 dark:text-slate-400">Profit</p>
                      <p
                        className={`text-xl font-bold ${
                          profit >= 0 ? 'text-green-600' : 'text-red-600'
                        }`}
                      >
                        {summaryCurrency} {formatCurrency(profit)}
                      </p>
                      </div>

                      <div
                      className={`rounded-xl border p-4 ${
                        gpPercentage >= 15
                          ? 'border-green-200 bg-green-50 dark:border-green-800/50 dark:bg-green-950/30'
                          : gpPercentage >= 8
                          ? 'border-orange-200 bg-orange-50 dark:border-orange-800/50 dark:bg-orange-950/30'
                          : 'border-red-200 bg-red-50 dark:border-red-800/50 dark:bg-red-950/30'
                      }`}
                    >
                      <p className="text-xs text-gray-500 dark:text-slate-400">GP %</p>
                      <p
                        className={`text-xl font-bold ${
                          gpPercentage >= 15
                            ? 'text-green-700 dark:text-green-400'
                            : gpPercentage >= 8
                            ? 'text-orange-600 dark:text-orange-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {gpPercentage.toFixed(2)}%
                      </p>
                      <p
                        className={`mt-0.5 text-[10px] font-semibold ${
                          gpPercentage >= 15
                            ? 'text-green-600 dark:text-green-500'
                            : gpPercentage >= 8
                            ? 'text-orange-500 dark:text-orange-400'
                            : 'text-red-500 dark:text-red-400'
                        }`}
                      >
                        {profitabilityStatus}
                      </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-gray-500 dark:text-slate-400">Target Cliente (con ISV)</p>
                      <p className="text-xl font-bold dark:text-white">
                        {targetRate > 0
                          ? `USD ${formatCurrency(targetRate)}`
                          : 'N/A'}
                      </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-gray-500 dark:text-slate-400">Vs Target</p>

                      {targetRate > 0 ? (
                        <>
                          <p
                            className={`text-xl font-bold ${
                              targetRateDifference <= 0
                                ? 'text-green-700 dark:text-green-300'
                                : 'text-red-700 dark:text-red-300'
                            }`}
                          >
                            {targetRateDifference <= 0 ? '-' : '+'} USD{' '}
                            {formatCurrency(Math.abs(targetRateDifference))}
                          </p>

                          <p className="text-xs text-gray-500 mt-1">
                            {targetRateDifference <= 0
                              ? `${Math.abs(targetRateDifferencePercentage).toFixed(2)}% abajo`
                              : `${targetRateDifferencePercentage.toFixed(2)}% arriba`}
                          </p>
                        </>
                      ) : (
                        <p className="text-xl font-bold">N/A</p>
                      )}
                      </div>
                    </div>
                    )}

                    {fclContainerCommercialBreakdown.length > 0 && !hasMixedCurrencies && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900/60 dark:bg-blue-950/20">
                        <div className="mb-3">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Resumen por contenedor
                          </h3>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Valores unitarios según los tipos y cantidades de la cotización.
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-3">
                          {fclContainerCommercialBreakdown.map((container) => (
                            <div
                              key={container.key}
                              className="w-full max-w-md flex-none rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
                            >
                              <div className="mb-3 flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {container.containerType}
                                </p>
                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {container.quantity}{' '}
                                  {container.quantity === 1
                                    ? 'contenedor'
                                    : 'contenedores'}
                                </span>
                              </div>

                              <div className="grid gap-3 sm:grid-cols-3">
                                <div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Costo Base Sari / cont.
                                  </p>
                                  <p className="mt-1 font-bold text-slate-900 dark:text-white">
                                    USD {formatCurrency(container.costPerContainer)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Venta Cliente / cont.
                                  </p>
                                  <p className="mt-1 font-bold text-slate-900 dark:text-white">
                                    USD {formatCurrency(container.salePerContainer)}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-slate-400">
                                    Con ISV
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Profit / cont.
                                  </p>
                                  <p
                                    className={`mt-1 font-bold ${
                                      container.profitPerContainer >= 0
                                        ? 'text-green-600'
                                        : 'text-red-600'
                                    }`}
                                  >
                                    USD {formatCurrency(container.profitPerContainer)}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-slate-400">
                                    Sin ISV
                                  </p>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
                          El flete se asigna a su tipo de contenedor. Los cargos
                          generales se distribuyen entre el total de contenedores.
                        </p>
                      </div>
                    )}

                  </CardContent>
                </Card>
              </>
            )}
        </div>
      </div>

      <Dialog
        open={showAddChargeModal}
        onOpenChange={(open) => {
          setShowAddChargeModal(open)

          if (!open) {
            resetMiamiChargeForm()
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Agregar cargo</DialogTitle>
            <DialogDescription>
              Registra un cargo operativo o ajuste comercial para esta cotización Miami.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <label htmlFor="pricing-comparison-descripcion" className={labelClass}>Descripción</label>
              <input id="pricing-comparison-descripcion"
                value={miamiChargeForm.description}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    description: e.target.value,
                  })
                }
                className={cn(fieldClass, 'mt-1')}
              />
            </div>

            <div>
              <label htmlFor="pricing-comparison-categoria" className={labelClass}>Categoría</label>
              <select id="pricing-comparison-categoria"
                value={miamiChargeForm.category}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    category: e.target.value,
                  })
                }
                className={cn(fieldClass, 'mt-1')}
              >
                <option value="freight">Flete</option>
                <option value="origin_charge">Gasto origen</option>
                <option value="destination_charge">Gasto destino</option>
                <option value="other_charge">Otro</option>
              </select>
            </div>

            <div>
              <label htmlFor="pricing-comparison-venta-usd" className={labelClass}>Venta USD</label>
              <input id="pricing-comparison-venta-usd"
                type="number" inputMode="decimal"
                min="0"
                step="0.01"
                value={miamiChargeForm.sale_amount}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    sale_amount: e.target.value,
                  })
                }
                className={cn(fieldClass, 'mt-1')}
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={miamiChargeForm.taxable}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    taxable: e.target.checked,
                  })
                }
              />
              Gravable ISV {defaultTaxRate}%
            </label>

            <div>
              <label htmlFor="pricing-comparison-proveedor" className={labelClass}>Proveedor</label>
              <input id="pricing-comparison-proveedor"
                value={miamiChargeForm.supplier}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    supplier: e.target.value,
                  })
                }
                className={cn(fieldClass, 'mt-1')}
              />
            </div>

            <div>
              <label htmlFor="pricing-comparison-notas" className={labelClass}>Notas</label>
              <textarea id="pricing-comparison-notas"
                value={miamiChargeForm.notes}
                onChange={(e) =>
                  setMiamiChargeForm({
                    ...miamiChargeForm,
                    notes: e.target.value,
                  })
                }
                rows={3}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#111827] dark:text-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddChargeModal(false)
                resetMiamiChargeForm()
              }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={isPricingActionDisabled || savingMiamiCharge}
              onClick={saveMiamiCharge}
              className={primaryButtonClass}
            >
              {savingMiamiCharge ? 'Guardando...' : 'Guardar cargo'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmSelectRateOpen}
        onOpenChange={(open) => {
          setConfirmSelectRateOpen(open)

          if (!open) {
            setSelectedRateForConfirm(null)
            setReplaceManualDthc(false)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Seleccionar tarifa de agente</DialogTitle>
            <DialogDescription>
              {normalizeText(selectedQuote?.quote_type) === 'fcl' && pricingItems.length > 0
                ? 'Se seleccionará esta tarifa y se actualizarán los costos de flete y EXW existentes. Se conservarán los precios de venta, impuestos y demás cargos.'
                : 'Esta acción marcará esta tarifa como la opción seleccionada para pricing.'}
            </DialogDescription>
          </DialogHeader>

          {selectedRateForConfirm && (
            <div className={cn(mutedCardClass, 'border border-slate-200 p-4 text-sm dark:border-slate-700')}>
              <p className="font-semibold text-slate-900 dark:text-white">
                {selectedRateForConfirm.agent_name ||
                  selectedRateForConfirm.agente_nombre ||
                  selectedRateForConfirm.agent ||
                  'Agente'}
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Costo final: {selectedRateForConfirm.moneda || 'USD'}{' '}
                {formatCurrency(getAgentQuoteFinalCost(selectedRateForConfirm))}
              </p>
            </div>
          )}

          {isFclQuote && selectedRateForConfirm?.carrier && pricingItems.some((item) =>
            item.item_type === 'Destino' && /dthc|destination thc|thc destino/i.test(item.description || '')
          ) && (
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
              <input
                type="checkbox"
                className="mt-1"
                checked={replaceManualDthc}
                disabled={selectingRate}
                onChange={(event) => setReplaceManualDthc(event.target.checked)}
              />
              <span>
                <span className="block font-medium">Reemplazar DTHC manual por el de {selectedRateForConfirm.carrier}</span>
                <span className="mt-1 block text-slate-500 dark:text-slate-400">
                  El cargo anterior, incluida su venta, ISV y notas, se sustituirá por el del catálogo. La venta nueva será igual al costo.
                </span>
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmSelectRateOpen(false)
                setSelectedRateForConfirm(null)
                setReplaceManualDthc(false)
              }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={isPricingActionDisabled || selectingRate}
              onClick={confirmSelectRate}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {selectingRate ? 'Seleccionando...' : 'Si, seleccionar tarifa'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={costReviewDialogOpen}
        onOpenChange={setCostReviewDialogOpen}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle>Revisión de costos antes de aprobar</DialogTitle>
            <DialogDescription>
              Confirma cantidades, venta sin ISV, impuesto y total final para el cliente.
            </DialogDescription>
          </DialogHeader>

          {isFclQuote && totalFclContainers > 0 && (
            <div
              className={cn(
                'rounded-xl border p-4',
                fclQuantityReview.length > 0
                  ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30'
                  : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30'
              )}
            >
              <div className="flex items-start gap-3">
                {fclQuantityReview.length > 0 ? (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
                )}
                <div>
                  <p className="font-semibold text-slate-950 dark:text-white">
                    Esta cotización tiene {totalFclContainers}{' '}
                    {totalFclContainers === 1 ? 'contenedor' : 'contenedores'}.
                  </p>
                  {fclQuantityReview.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-sm text-amber-900 dark:text-amber-100">
                      {fclQuantityReview.map((review) => (
                        <li key={review.itemId}>
                          {review.description}: cantidad {review.actualQuantity}; debe ser{' '}
                          {review.expectedQuantity} (una por contenedor).
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-100">
                      Las líneas DTHC y Entrega Local presentes tienen una unidad por contenedor.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-slate-950 text-white dark:bg-slate-900">
                <tr>
                  <th className="px-3 py-2">Descripción</th>
                  <th className="px-3 py-2">Proveedor</th>
                  <th className="px-3 py-2 text-right">QTY</th>
                  <th className="px-3 py-2 text-right">Costo unit.</th>
                  <th className="px-3 py-2 text-right">Costo total</th>
                  <th className="px-3 py-2 text-right">Venta sin ISV</th>
                  <th className="px-3 py-2 text-right">ISV</th>
                  <th className="px-3 py-2 text-right">Total cliente</th>
                </tr>
              </thead>
              <tbody>
                {pricingItems.map((item) => {
                  const quantity = Number(item.quantity || 0)
                  const saleSubtotal = Number(item.sale_amount || 0) * quantity
                  const tax = Number(item.tax_amount || 0)
                  const clientTotal = Number(item.total_amount || saleSubtotal + tax)
                  const hasQuantityIssue = fclQuantityReview.some(
                    (review) => review.itemId === String(item.id)
                  )

                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        'border-t border-slate-200 dark:border-slate-800',
                        hasQuantityIssue && 'bg-amber-50 dark:bg-amber-950/30'
                      )}
                    >
                      <td className="px-3 py-2 font-medium">
                        {item.description || 'Sin descripción'}
                      </td>
                      <td className="px-3 py-2">{item.supplier || 'N/A'}</td>
                      <td className={cn('px-3 py-2 text-right', hasQuantityIssue && 'font-bold text-amber-800 dark:text-amber-200')}>
                        {quantity}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {item.currency || 'USD'} {formatCurrency(Number(item.cost_amount || 0))}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {item.currency || 'USD'} {formatCurrency(Number(item.cost_amount || 0) * quantity)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {item.currency || 'USD'} {formatCurrency(saleSubtotal)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {item.currency || 'USD'} {formatCurrency(tax)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {item.currency || 'USD'} {formatCurrency(clientTotal)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold dark:border-slate-700 dark:bg-slate-900">
                <tr>
                  <td colSpan={4} className="px-3 py-2 text-right">Totales</td>
                  {hasMixedCurrencies ? (
                    <td colSpan={4} className="px-3 py-2 text-right text-rose-700 dark:text-rose-300">
                      Monedas mezcladas ({pricingCurrencies.join(', ')}): no se suman
                    </td>
                  ) : (
                    <>
                      <td className="px-3 py-2 text-right">{summaryCurrency} {formatCurrency(totalCost)}</td>
                      <td className="px-3 py-2 text-right">{summaryCurrency} {formatCurrency(totalSale)}</td>
                      <td className="px-3 py-2 text-right">{summaryCurrency} {formatCurrency(totalTax)}</td>
                      <td className="px-3 py-2 text-right">{summaryCurrency} {formatCurrency(totalSaleWithTax)}</td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setCostReviewDialogOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold dark:border-slate-700"
            >
              Volver a editar
            </button>
            <button
              type="button"
              disabled={fclQuantityReview.length > 0 || isBusy('approve')}
              onClick={async () => {
                setCostReviewDialogOpen(false)
                await approvePricingAfterCostReview()
              }}
              className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-slate-950"
            >
              Confirmar y aprobar Pricing
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pricingValidationDialogOpen}
        onOpenChange={setPricingValidationDialogOpen}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>No se puede aprobar Pricing</DialogTitle>
            <DialogDescription>
              Hay información pendiente o inconsistente antes de aprobar esta cotización.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
            <ul className="space-y-2">
              {pricingValidationErrors.map((error) => (
                <li
                  key={error}
                  className="flex gap-2 text-sm text-amber-900 dark:text-amber-100"
                >
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-amber-600 dark:bg-amber-300" />
                  <span>{error}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setPricingValidationDialogOpen(false)}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              Entendido
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={profitabilityDialogOpen}
        onOpenChange={setProfitabilityDialogOpen}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Aprobación con margen sensible</DialogTitle>
            <DialogDescription>
              Esta cotización tiene condiciones comerciales que requieren justificación.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/30">
            <ul className="space-y-2">
              {profitabilityWarnings.map((warning) => (
                <li
                  key={warning}
                  className="text-sm text-red-800 dark:text-red-100"
                >
                  • {warning}
                </li>
              ))}
            </ul>
          </div>

          <textarea
            value={profitabilityReason}
            onChange={(e) => {
              setProfitabilityReason(e.target.value)
              profitabilityReasonRef.current = e.target.value
            }}
            placeholder="Justifica por qué se aprueba esta cotización..."
            rows={4}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setProfitabilityDialogOpen(false)
                setProfitabilityReason('')
                profitabilityReasonRef.current = ''
                setPendingApprovePricing(null)
              }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm dark:border-slate-700"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={!profitabilityReason.trim() || isBusy('approve')}
              onClick={() => runExclusive('approve', async () => {
                if (!pendingApprovePricing) return
                await pendingApprovePricing()
                setProfitabilityDialogOpen(false)
                setProfitabilityReason('')
                profitabilityReasonRef.current = ''
                setPendingApprovePricing(null)
              })}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Aprobar con justificación
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={operationalImpactDialogOpen}
        onOpenChange={(open) => {
          if (!open && !processingOperationalApproval) {
            setOperationalImpactDialogOpen(false)
            setOperationalImpact(null)
            setPendingOperationalApproval(null)
            return
          }

          setOperationalImpactDialogOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Impacto operativo detectado</DialogTitle>
            <DialogDescription>
              Esta cotización tiene operación asociada. Elige cómo cerrar la aprobación de repricing.
            </DialogDescription>
          </DialogHeader>

          {operationalImpact && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Shipping Instruction
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                    {operationalImpact.shippingInstruction?.routing_number ||
                      operationalImpact.shippingInstruction?.id ||
                      'No encontrada'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Total bookings
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                    {operationalImpact.bookings.length}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-950">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Bookings confirmados
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                    {operationalImpact.confirmedBookings.length > 0 ? 'Sí' : 'No'}
                  </p>
                </div>
              </div>

              {operationalImpact.confirmedBookings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  Los bookings confirmados no serán modificados.
                </div>
              )}

              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-700">
                  <thead className="bg-slate-50 dark:bg-slate-900">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600 dark:text-slate-300">
                        Campo
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600 dark:text-slate-300">
                        Anterior
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600 dark:text-slate-300">
                        Nuevo
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {operationalImpact.changes.map((change) => (
                      <tr key={change.label}>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                          {change.label}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {change.previousValue}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {change.newValue}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setOperationalImpactDialogOpen(false)
                    setOperationalImpact(null)
                    setPendingOperationalApproval(null)
                  }}
                  disabled={processingOperationalApproval}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={() => approveOperationalImpact('skip')}
                  disabled={processingOperationalApproval}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Aprobar sin actualizar operación
                </button>

                <button
                  type="button"
                  onClick={() => approveOperationalImpact('sync')}
                  disabled={processingOperationalApproval}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                >
                  {processingOperationalApproval
                    ? 'Procesando...'
                    : 'Aprobar y propagar'}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {selectedQuote && insuranceCertificatesOpen && <InsuranceCertificatesDialog
        key={selectedQuote.id}
        open={insuranceCertificatesOpen}
        onOpenChange={setInsuranceCertificatesOpen}
        quotationId={selectedQuote.id}
        invoiceTotal={Number(selectedQuote.commercial_value || selectedQuote.fob_value || 0)}
        costRate={Number(selectedQuote.insurance_cost_rate_percent || insuranceCostRatePercent)}
        saleRate={Number(selectedQuote.clientes?.seguro_porcentaje || 0)}
        taxRate={defaultTaxRate}
        defaultTaxable={insuranceTaxable}
        pricingItems={pricingItems}
        coveredItemIds={partitionInsuranceCoverage(pricingItems, insuranceExclusionPatterns, insuranceInclusionPatterns).included.map(item => item.id)}
        freightCost={partitionInsuranceCoverage(pricingItems, insuranceExclusionPatterns, insuranceInclusionPatterns).included.reduce((sum, item) => sum + Number(item.cost_amount || 0) * Number(item.quantity || 1), 0)}
        freightSale={partitionInsuranceCoverage(pricingItems, insuranceExclusionPatterns, insuranceInclusionPatterns).included.reduce((sum, item) => sum + Number(item.sale_amount || 0) * Number(item.quantity || 1), 0)}
        onSaved={async () => {
          const quoteId = selectedQuote.id
          await fetchPricingItems(quoteId)
          const { data, error } = await supabase.from('quotations').select('*').eq('id', quoteId).single()
          if (error) throw new Error(error.message)
          if (data) patchOpenQuote(quoteId, data)
        }}
      />}

      <Dialog
        open={insuranceCoverageDialogOpen}
        onOpenChange={(open) => {
          if (!applyingCargoInsurance) setInsuranceCoverageDialogOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-2xl" showCloseButton={!applyingCargoInsurance}>
          <DialogHeader>
            <DialogTitle>Definir cobertura del seguro</DialogTitle>
            <DialogDescription>
              La regla general incluye FOB, flete marítimo, terrestre o aéreo,
              y gastos de origen.
              Marca cargos adicionales solo cuando el cliente solicite incluirlos.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 dark:border-blue-900/60 dark:bg-blue-950/30">
              <label className="flex min-w-0 flex-col gap-1.5 text-sm text-blue-950 dark:text-blue-100">
                <span className={fieldLabelClass}>Porcentaje de costo de la aseguradora (%)</span>
                <input
                  type="number" inputMode="decimal"
                  min="0.0001"
                  max="5"
                  step="0.01"
                  value={quotationInsuranceCostRate}
                  onChange={(event) => setQuotationInsuranceCostRate(event.target.value)}
                  disabled={applyingCargoInsurance}
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-slate-950 dark:border-blue-800 dark:bg-slate-950 dark:text-white"
                />
              </label>
              <p className="mt-2 text-xs text-blue-800 dark:text-blue-200">
                Predeterminado corporativo: {insuranceCostRatePercent}%. Ajusta este valor únicamente cuando la aseguradora aplique una tasa especial para esta cotización.
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100">
              <p className="font-semibold">Incluidos por la regla general</p>
              <ul className="mt-1 list-inside list-disc text-xs">
                {generalInsuranceCoverage.included.map((item) => (
                  <li key={item.id}>{item.description || item.rate_code || 'Servicio'}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Inclusiones excepcionales para esta cotización
                </p>
                {exceptionalInsuranceCandidates.length > 0 && (
                  <div className="flex gap-3 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        setInsuranceAdditionalItemIds(
                          exceptionalInsuranceCandidates.map(({ item }) => item.id)
                        )
                      }
                      className="text-blue-700 hover:underline dark:text-blue-300"
                    >
                      Incluir todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsuranceAdditionalItemIds([])}
                      className="text-slate-500 hover:underline"
                    >
                      Limpiar
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-2 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                {exceptionalInsuranceCandidates.length > 0 ? (
                  exceptionalInsuranceCandidates.map(({ item, matchedPattern }) => {
                    const checked = insuranceAdditionalItemIds.includes(item.id)
                    return (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-slate-50 dark:hover:bg-slate-900"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) =>
                            setInsuranceAdditionalItemIds((current) =>
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id)
                            )
                          }
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 dark:text-blue-300"
                        />
                        <span className="min-w-0 text-sm">
                          <span className="block font-medium text-slate-900 dark:text-white">
                            {item.description || item.rate_code || 'Servicio'}
                          </span>
                          <span className="block text-xs text-slate-500">
                            Fuera por defecto: {matchedPattern}. Venta USD{' '}
                            {formatCurrency(
                              Number(item.sale_amount || 0) * Number(item.quantity || 1)
                            )}
                          </span>
                        </span>
                      </label>
                    )
                  })
                ) : (
                  <p className="p-2 text-sm text-slate-500">
                    No hay otros cargos disponibles.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={applyingCargoInsurance}
              onClick={() => setInsuranceCoverageDialogOpen(false)}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={applyingCargoInsurance}
              onClick={applyCargoInsurance}
              className={primaryButtonClass}
            >
              {applyingCargoInsurance ? 'Calculando...' : 'Calcular y guardar seguro'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={postApprovalDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            cancelPostApprovalChange()
            return
          }

          setPostApprovalDialogOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{postApprovalDialogCopy.title}</DialogTitle>

            <DialogDescription>
              {postApprovalDialogCopy.description}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
              El motivo quedará registrado en el historial cuando el cambio se
              aplique correctamente.
            </div>

            <textarea
              value={postApprovalReason}
              onChange={(event) => {
                setPostApprovalReason(event.target.value)
                postApprovalReasonRef.current = event.target.value
              }}
              placeholder="Describe el motivo del cambio..."
              rows={4}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-400"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={cancelPostApprovalChange}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={!postApprovalReason.trim()}
              onClick={confirmPostApprovalChange}
              className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Continuar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deletePricingItemId)}
        onOpenChange={(open) => {
          if (!open && !deletingPricingItem) {
            setDeletePricingItemId(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton={!deletingPricingItem}>
          <DialogHeader>
            <DialogTitle>Eliminar línea de cotización</DialogTitle>
            <DialogDescription>
              Esta línea se eliminará permanentemente del cálculo comercial.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/60 dark:bg-red-950/20">
            <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
              Línea seleccionada
            </p>
            <p className="mt-1 font-semibold text-slate-950 dark:text-white">
              {pricingItemPendingDelete?.description || 'Sin descripción'}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <span>Tipo: {pricingItemPendingDelete?.item_type || 'N/A'}</span>
              <span>
                Total: USD{' '}
                {formatCurrency(Number(pricingItemPendingDelete?.total_amount || 0))}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Esta acción no se puede deshacer.
          </p>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deletingPricingItem}
              onClick={() => setDeletePricingItemId(null)}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={deletingPricingItem}
              onClick={confirmDeletePricingItem}
              className="rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deletingPricingItem ? 'Eliminando...' : 'Sí, eliminar línea'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={cargoLinePendingRemoval !== null}
        onOpenChange={(open) => { if (!open) setCargoLinePendingRemoval(null) }}
        title="Quitar línea de carga"
        description={cargoLinePendingRemoval
          ? `¿Deseas quitar ${cargoLinePendingRemoval.quantity || 0} ${cargoLinePendingRemoval.package_type || 'bultos'} del detalle? La eliminación será definitiva al guardar la carga.`
          : undefined}
        confirmLabel="Quitar línea"
        danger
        onConfirm={() => {
          if (cargoLinePendingRemoval) {
            setCargoLines((prev) => prev.filter((item) => item.id !== cargoLinePendingRemoval.id))
          }
          setCargoLinePendingRemoval(null)
        }}
      />

      <ConfirmDialog
        open={deleteAgentQuoteId !== null}
        onOpenChange={(open) => { if (!open) setDeleteAgentQuoteId(null) }}
        title="Eliminar tarifa de agente"
        description={`Se eliminará permanentemente la tarifa de ${
          agentQuotePendingDelete?.agente_nombre ||
          agentQuotePendingDelete?.agent_name ||
          agentQuotePendingDelete?.agent ||
          'proveedor sin nombre'
        }. Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar tarifa"
        danger
        onConfirm={() => {
          if (deleteAgentQuoteId) void handleDeleteAgentQuote(deleteAgentQuoteId)
        }}
      />
    </>
  )
}

export default function PricingComparisonPage() {
  return (
    <Suspense fallback={<p className="p-8">Cargando pricing...</p>}>
      <PricingComparisonContent />
    </Suspense>
  )
}
