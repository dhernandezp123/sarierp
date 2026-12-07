'use client'

import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { SidePanel } from '@/src/components/ui/side-panel'
import { BillOfLadingEditor } from '@/src/components/operations/BillOfLadingEditor'
import { OperationDialogContent } from '@/src/components/operations/OperationDialog'
import { ArrowLeft, Download, FileText, Lock, Package, Ship, Trash2, Upload } from 'lucide-react'
import { FinancePageHeader, financeActionClass } from '@/src/components/invoicing/FinanceWorkspace'
import {
  OperationSaveBar,
  OperationStatusBadge,
  operationDangerSolidButtonClass,
  operationPrimaryButtonClass,
  operationSecondaryButtonClass,
} from '@/src/components/operations/OperationsWorkspace'
import { UnsavedChangesGuard, requestFormNavigation } from '@/src/components/ui/UnsavedChangesGuard'
import { formatDate } from '@/src/lib/format'
import { effectiveRemainingFreeDays, lastFreeDay, realTransitDays } from '@/src/lib/booking-transit'
import { PdfDownloadButton } from '@/src/components/pdf/PdfDownloadButton'
import { toast } from 'sonner'
import { useUser } from '@/src/hooks/useUser'
import { buildTenantStoragePath } from '@/src/lib/storage-paths'
import { createActivityLog } from '@/src/lib/activity-logger'
import { supabase } from '@/src/lib/supabase/client'
import ArrivalNoticePdf, { type ArrivalNoticeData } from '@/src/components/pdf/arrival-notice-pdf'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog'
import {
  BookingTimeline,
  type BookingTimelineEvent,
} from '@/src/components/operations/BookingTimeline'
import {
  BookingScheduleManager,
  type ScheduleBooking,
} from '@/src/components/operations/BookingScheduleManager'
import {
  BookingReadinessPanel,
  type BookingReadinessEvaluation,
  type ReadinessRequirement,
} from '@/src/components/operations/BookingReadinessPanel'
import { DocumentationWorkspace } from '@/src/components/operations/DocumentationWorkspace'
import {
  cardClass,
  fieldClass,
  secondaryButtonClass,
  fieldLabelClass,
} from '@/src/lib/ui-classes'
import { cn } from '@/src/lib/utils'
import { PageSkeleton } from '@/src/components/ui/page-skeleton'
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog'
import { loadCurrentCompanySettings } from '@/src/lib/company-settings'
import {
  type CompanyBranding,
  normalizeCompanyBranding,
} from '@/src/lib/company-branding'
import { buildDocumentationWorkspace } from '@/src/lib/documentation-workspace'
import { deriveBookingOperationalState } from '@/src/lib/booking-operational-state'
import { operationsReturnHref } from '@/src/lib/operations-navigation'

type ClienteJoin = {
  nombre: string | null
  direccion: string | null
  ciudad: string | null
  pais: string | null
  telefono: string | null
  email_1: string | null
  rtn: string | null
  contacto: string | null
}

type QuotationJoin = {
  id: string
  incoterm: string | null
  transit_time: string | null
  preferred_carrier: string | null
  origen: string | null
  destino: string | null
  tipo_transporte: string | null
  quote_type: string | null
  cliente: ClienteJoin | ClienteJoin[] | null
}

type ContainerAllocation = {
  container_type: string
  quantity: number
}

type BookingContainerRow = {
  id?: string
  container_type: string
  quantity: number | ''
  notes: string
}

type QuotationContainerData = {
  container_type_name: string | null
  quantity: number | string | null
}

type StoredBookingContainerData = {
  id: string
  container_type: string | null
  quantity: number | string | null
  notes: string | null
  created_at: string | null
}

type BookingDocument = {
  id: string
  booking_id: string
  document_type: string
  file_name: string
  file_url: string
  notes: string | null
  uploaded_by: string | null
  created_at: string | null
}

type ProfileRow = {
  id: string
  nombre: string | null
  apellido: string | null
  email: string | null
}

type RoutingData = {
  id: string
  quotation_id: string | null
  routing_number: string
  operations_assigned_to: string | null
  container_type: string | null
  container_qty: number | null
  supplier_name: string | null
  supplier_contact: string | null
  supplier_email: string | null
  quotation: QuotationJoin | QuotationJoin[] | null
}

type BookingData = {
  id: string
  tenant_id: string
  shipping_instruction_id: string
  shipment_id: string | null
  booking_number: string | null
  carrier_booking: string | null
  master_bl: string | null
  house_bl: string | null
  carrier: string | null
  vessel_name: string | null
  voyage: string | null
  etd: string | null
  eta: string | null
  original_etd: string | null
  original_eta: string | null
  actual_etd: string | null
  actual_eta: string | null
  tracking_url: string | null
  shipment_status: string | null
  estimated_transit_days: number | null
  real_transit_days: number | null
  free_days: number | null
  remaining_free_days: number | null
  freight_terms: string | null
  release_type: string | null
  hbl_freight_visibility: string | null
  printed_at_destination: boolean | null
  operational_comments: string | null
  routing_summary: string | null
  booking_lifecycle_status: 'ACTIVE' | 'CANCELLED' | 'REPLACED'
  supersedes_booking_id: string | null
  replaced_by_booking_id: string | null
  cancellation_reason: string | null
  cancelled_at: string | null
  updated_at: string | null
}

type SelectedAgentQuote = {
  carrier?: string | null
  transit_time?: string | number | null
  transit?: string | number | null
  free_days_destination?: string | number | null
  free_days?: string | number | null
  dias_libres?: string | number | null
}

type BillOfLading = {
  id: string
  bl_type: 'MBL' | 'HBL'
  parent_bl_id: string | null
  bl_number: string | null
  status: string
  release_type: string | null
  carrier: string | null
  vessel_name: string | null
  etd: string | null
  created_at: string | null
}

type BookingFlowStep = 'confirm' | 'ready' | 'departure' | 'arrival' | 'deliver_finalize'

type BookingAction = {
  step: BookingFlowStep
  label: string
  description: string
  /** Salida, arribo y entrega piden fecha, ubicación y notas; el resto es un clic. */
  physical: boolean
  successMessage: string
}

const bookingFlowActions: Record<BookingFlowStep, BookingAction> = {
  confirm: {
    step: 'confirm',
    label: 'Confirmar booking',
    description: 'Valida referencia, naviera, ETD/ETA y contenedores, y confirma el booking.',
    physical: false,
    successMessage: 'Booking confirmado',
  },
  ready: {
    step: 'ready',
    label: 'Marcar listo para embarque',
    description: 'Valida buque, viaje, contenedores, documentos mínimos y readiness.',
    physical: false,
    successMessage: 'Booking listo para embarque',
  },
  departure: {
    step: 'departure',
    label: 'Registrar salida',
    description: 'Registra la salida real del buque: el booking queda embarcado y en tránsito.',
    physical: true,
    successMessage: 'Salida registrada; booking en tránsito',
  },
  arrival: {
    step: 'arrival',
    label: 'Registrar arribo',
    description: 'Registra el arribo real de este booking.',
    physical: true,
    successMessage: 'Arribo registrado',
  },
  deliver_finalize: {
    step: 'deliver_finalize',
    label: 'Registrar entrega y finalizar',
    description: 'Registra la entrega y cierra el booking. Si es el último booking activo, también cierra la operación.',
    physical: true,
    successMessage: 'Entrega registrada y booking finalizado',
  },
}

const bookingStepByStatus: Record<string, BookingFlowStep> = {
  'Pendiente Validación': 'confirm',
  'Listo para Booking': 'confirm',
  'Booking Solicitado': 'confirm',
  'Booking Confirmado': 'ready',
  'Documentación Pendiente': 'ready',
  'Listo para Embarque': 'departure',
  Embarcado: 'departure',
  'En Tránsito': 'arrival',
  Arribado: 'deliver_finalize',
}

const BOOKING_DOCUMENT_BUCKET = 'booking-documents'

const bookingDocumentTypes = [
  'Booking Confirmation',
  'Master BL',
  'House BL',
  'Arrival Notice',
  'Packing List',
  'Commercial Invoice',
  'Carrier Invoice',
  'Supplier Invoice',
  'Other',
]

const readonlyFieldClass = cn(
  fieldClass,
  'cursor-default border-slate-200 bg-slate-100 text-slate-700 focus:border-slate-200 focus:ring-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
)

const fieldHintClass = {
  cotizacion:
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  shipping:
    'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  referencia:
    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  calculado:
    'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
} as const

type FieldHint = keyof typeof fieldHintClass
const fieldHintLabel: Record<FieldHint, string> = {
  cotizacion: 'Cotización',
  shipping: 'SI',
  referencia: 'Referencia',
  calculado: 'Calculado',
}

// Campos editables del booking; definen "cambios sin guardar" junto con los contenedores.
const editableBookingFields = [
  'master_bl', 'house_bl', 'tracking_url', 'estimated_transit_days',
  'real_transit_days', 'free_days', 'remaining_free_days', 'freight_terms',
  'release_type', 'hbl_freight_visibility', 'printed_at_destination',
  'operational_comments',
] as const

function bookingSnapshot(booking: object | null) {
  if (!booking) return ''
  const values = booking as Record<string, unknown>
  return JSON.stringify(editableBookingFields.map((field) => values[field] ?? null))
}

function containersSnapshot(rows: Array<{ container_type: string; quantity: number | ''; notes: string }>) {
  return JSON.stringify(rows.map((row) => [row.container_type, Number(row.quantity || 0), row.notes]))
}

function resolveJoin<T>(value: T | T[] | null): T | null {
  if (!value) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

function SectionCard({
  title,
  children,
  gridClassName = 'md:grid-cols-2',
}: {
  title: string
  children: React.ReactNode
  gridClassName?: string
}) {
  return (
    <section className={cardClass}>
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
        {title}
      </h2>
      <div className={`mt-5 grid gap-4 ${gridClassName}`}>{children}</div>
    </section>
  )
}

function Field({
  label,
  children,
  readonlySource,
}: {
  label: string
  children: React.ReactNode
  readonlySource?: FieldHint
}) {
  return (
    <div>
      <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
        {label}
        {readonlySource && <Lock className="h-3 w-3" />}
        {readonlySource && (
          <span
            className={cn(
              'rounded px-1.5 py-0.5 text-[10px] font-semibold',
              fieldHintClass[readonlySource]
            )}
          >
            {fieldHintLabel[readonlySource]}
          </span>
        )}
      </label>
      {children}
    </div>
  )
}

function clientAddress(client: ClienteJoin | null) {
  if (!client) return ''
  return [client.direccion, client.ciudad, client.pais].filter(Boolean).join(', ')
}

function normalizeContainerType(value: string) {
  return value.trim().toLowerCase()
}

function groupContainers(containers: ContainerAllocation[]) {
  return containers.reduce<Record<string, ContainerAllocation>>((acc, container) => {
    const type = container.container_type.trim()
    if (!type) return acc

    const key = normalizeContainerType(type)
    acc[key] = {
      container_type: acc[key]?.container_type || type,
      quantity: (acc[key]?.quantity || 0) + Number(container.quantity || 0),
    }

    return acc
  }, {})
}

function containerQuantityFor(containers: ContainerAllocation[], type: string) {
  const grouped = groupContainers(containers)
  return grouped[normalizeContainerType(type)]?.quantity || 0
}

function formatContainerSummary(containers: ContainerAllocation[]) {
  const grouped = Object.values(groupContainers(containers))
  if (grouped.length === 0) return 'Sin asignar'

  return grouped
    .map((container) => `${container.quantity} x ${container.container_type}`)
    .join(', ')
}

function formatDisplayDate(value: string | null) {
  if (!value) return 'N/A'

  return new Intl.DateTimeFormat('es-HN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

function toLocalDateTimeInput(value = new Date()) {
  const offset = value.getTimezoneOffset() * 60_000
  return new Date(value.getTime() - offset).toISOString().slice(0, 16)
}

function sanitizeFileName(fileName: string) {
  return fileName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
}

function profileDisplayName(profile: ProfileRow | undefined) {
  if (!profile) return 'N/A'

  const fullName = `${profile.nombre || ''} ${profile.apellido || ''}`.trim()
  return fullName || profile.email || 'N/A'
}

export default function RoutingBookingChildPage() {
  const params = useParams<{ id: string; bookingId: string }>()
  const router = useRouter()
  const { profile } = useUser()
  const id = params.id
  const bookingId = params.bookingId
  const searchParams = useSearchParams()
  // El BL abierto vive en la URL (?bl=...): Atrás lo cierra y el enlace se puede compartir.
  const blPanelId = searchParams.get('bl')
  const blPanelType = searchParams.get('blType') === 'HBL' ? 'HBL' : 'MBL'
  const blPanelParent = searchParams.get('parentBlId')
  const blPanelPushed = useRef(false)
  const returnHref = typeof window === 'undefined'
    ? '/operations/shipping-instructions'
    : operationsReturnHref(
        new URLSearchParams(window.location.search).get('returnTo')
      )
  const canManageBookingDocuments =
    profile?.rol === 'Admin' || profile?.rol === 'Operaciones'

  const [routing, setRouting] = useState<RoutingData | null>(null)
  const [booking, setBooking] = useState<BookingData | null>(null)
  const [selectedAgent, setSelectedAgent] = useState<SelectedAgentQuote | null>(null)
  const [availableContainers, setAvailableContainers] = useState<ContainerAllocation[]>([])
  const [assignedInOtherBookings, setAssignedInOtherBookings] = useState<ContainerAllocation[]>([])
  const [containerRows, setContainerRows] = useState<BookingContainerRow[]>([])
  const [containerPendingRemoval, setContainerPendingRemoval] = useState<{
    index: number
    row: BookingContainerRow
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingContainers, setSavingContainers] = useState(false)
  const [savedBookingSnapshot, setSavedBookingSnapshot] = useState('')
  const [savedContainersSnapshot, setSavedContainersSnapshot] = useState('')
  const [bookingDocuments, setBookingDocuments] = useState<BookingDocument[]>([])
  const [documentUserNames, setDocumentUserNames] = useState<Record<string, string>>({})
  const [documentType, setDocumentType] = useState(bookingDocumentTypes[0])
  const [documentNotes, setDocumentNotes] = useState('')
  const [uploadingDocument, setUploadingDocument] = useState(false)
  const [downloadingDocumentId, setDownloadingDocumentId] = useState<string | null>(null)
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null)
  const [documentPendingDelete, setDocumentPendingDelete] =
    useState<BookingDocument | null>(null)
  const [billsOfLading, setBillsOfLading] = useState<BillOfLading[]>([])
  const [loadingBLs, setLoadingBLs] = useState(false)
  const [timelineEvents, setTimelineEvents] = useState<BookingTimelineEvent[]>([])
  const [loadingTimeline, setLoadingTimeline] = useState(false)
  const [addingTimelineNote, setAddingTimelineNote] = useState(false)
  const [pendingAction, setPendingAction] = useState<BookingAction | null>(null)
  const [actionOccurredAt, setActionOccurredAt] = useState(toLocalDateTimeInput())
  const [actionLocation, setActionLocation] = useState('')
  const [actionNotes, setActionNotes] = useState('')
  const [actionError, setActionError] = useState('')
  const [runningAction, setRunningAction] = useState(false)
  const [readinessEvaluation, setReadinessEvaluation] =
    useState<BookingReadinessEvaluation | null>(null)
  const [actionReadiness, setActionReadiness] =
    useState<BookingReadinessEvaluation | null>(null)
  const [companyBranding, setCompanyBranding] =
    useState<CompanyBranding>(normalizeCompanyBranding(null))

  const loadTimeline = async (targetBookingId = bookingId) => {
    setLoadingTimeline(true)
    const { data, error } = await supabase.rpc(
      'get_booking_operational_timeline',
      { p_booking_id: targetBookingId }
    )
    setLoadingTimeline(false)

    if (error) {
      toast.error('No se pudo cargar el timeline operativo', {
        description: error.message,
      })
      setTimelineEvents([])
      return
    }

    setTimelineEvents((data || []) as BookingTimelineEvent[])
  }

  const loadBillsOfLading = async (targetBookingId = bookingId) => {
    setLoadingBLs(true)
    const { data, error } = await supabase
      .from('bills_of_lading')
      .select('id, bl_type, parent_bl_id, bl_number, status, release_type, carrier, vessel_name, etd, created_at')
      .eq('booking_id', targetBookingId)
      .order('created_at', { ascending: true })

    setLoadingBLs(false)

    if (error) {
      toast.error('No se pudieron cargar los BLs')
      return
    }

    setBillsOfLading((data || []) as BillOfLading[])
  }

  const loadBookingDocuments = async (targetBookingId = bookingId) => {
    const { data, error } = await supabase
      .from('booking_documents')
      .select('*')
      .eq('booking_id', targetBookingId)
      .order('created_at', { ascending: false })

    if (error) {
      toast.error('No se pudieron cargar los documentos del booking')
      setBookingDocuments([])
      setDocumentUserNames({})
      return
    }

    const documents = (data || []) as BookingDocument[]
    setBookingDocuments(documents)

    const userIds = Array.from(
      new Set(
        documents
          .map((document) => document.uploaded_by)
          .filter((userId): userId is string => Boolean(userId))
      )
    )

    if (userIds.length === 0) {
      setDocumentUserNames({})
      return
    }

    const { data: profilesData, error: profilesError } = await supabase
      .from('profiles')
      .select('id, nombre, apellido, email')
      .in('id', userIds)

    if (profilesError) {
      setDocumentUserNames({})
      return
    }

    const namesById = ((profilesData || []) as ProfileRow[]).reduce<Record<string, string>>(
      (acc, profile) => {
        acc[profile.id] = profileDisplayName(profile)
        return acc
      },
      {}
    )

    setDocumentUserNames(namesById)
  }

  const loadData = async () => {
    setLoading(true)

    const { data: routingData, error: routingError } = await supabase
      .from('shipping_instructions')
      .select(`
        id,
        quotation_id,
        routing_number,
        operations_assigned_to,
        container_type,
        container_qty,
        supplier_name,
        supplier_contact,
        supplier_email,
        quotation:quotations (
          id,
          incoterm,
          transit_time,
          preferred_carrier,
          origen,
          destino,
          tipo_transporte,
          quote_type,
          cliente:clientes (
            nombre,
            direccion,
            ciudad,
            pais,
            telefono,
            email_1,
            rtn,
            contacto
          )
        )
      `)
      .eq('id', id)
      .single()

    if (routingError || !routingData) {
      toast.error(routingError?.message || 'Shipping Instruction no encontrada')
      setLoading(false)
      return
    }

    const { data: bookingData, error: bookingError } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .eq('shipping_instruction_id', id)
      .single()

    if (bookingError || !bookingData) {
      toast.error(bookingError?.message || 'Booking no encontrado')
      setRouting(routingData as RoutingData)
      setBooking(null)
      setBookingDocuments([])
      setDocumentUserNames({})
      setLoading(false)
      return
    }

    const { data: companyData } = await loadCurrentCompanySettings(supabase)

    setCompanyBranding(normalizeCompanyBranding(companyData))

    const quotation = resolveJoin((routingData as RoutingData).quotation)
    const quotationId = (routingData as RoutingData).quotation_id || quotation?.id
    let quotedContainers: ContainerAllocation[] = []

    if (quotationId) {
      const { data: agentQuoteData, error: agentQuoteError } = await supabase
        .from('agent_quotes')
        .select('*')
        .eq('quotation_id', quotationId)
        .eq('is_selected', true)
        .maybeSingle()
      if (agentQuoteError) toast.warning('No se pudo cargar la tarifa seleccionada del agente; los datos del carrier pueden faltar. Recarga para reintentar.')

      setSelectedAgent(agentQuoteData)

      const { data: quotationContainersData, error: quotationContainersError } = await supabase
        .from('quotation_containers')
        .select('container_type_name, quantity')
        .eq('quotation_id', quotationId)

      if (quotationContainersError) toast.warning('No se pudieron cargar los contenedores cotizados; el total mostrado puede estar incompleto.')

      quotedContainers = (
        (quotationContainersData || []) as QuotationContainerData[]
      )
        .map((container) => ({
          container_type: container.container_type_name || '',
          quantity: Number(container.quantity || 0),
        }))
        .filter((container) => container.container_type && container.quantity > 0)
    } else {
      setSelectedAgent(null)
    }

    if (quotedContainers.length === 0) {
      const routingContainerType = (routingData as RoutingData).container_type?.trim()
      const routingContainerQty = Number((routingData as RoutingData).container_qty || 0)

      if (routingContainerType && routingContainerQty > 0) {
        quotedContainers = [{
          container_type: routingContainerType,
          quantity: routingContainerQty,
        }]
      }
    }

    const { data: currentContainersData, error: currentContainersError } = await supabase
      .from('booking_containers')
      .select('id, container_type, quantity, notes, created_at')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: true })

    if (currentContainersError) {
      toast.error('No se pudieron cargar los contenedores del booking')
    }

    const { data: siblingBookingsData, error: siblingBookingsError } = await supabase
      .from('bookings')
      .select('id')
      .eq('shipping_instruction_id', id)
      .neq('id', bookingId)

    if (siblingBookingsError) {
      toast.error('No se pudieron cargar los bookings relacionados')
    }

    const siblingBookingIds = (siblingBookingsData || []).map((item) => item.id)
    let assignedByOthers: ContainerAllocation[] = []

    if (siblingBookingIds.length > 0) {
      const { data: otherContainersData, error: otherContainersError } = await supabase
        .from('booking_containers')
        .select('container_type, quantity')
        .in('booking_id', siblingBookingIds)

      if (otherContainersError) {
        toast.error('No se pudieron cargar los contenedores asignados en otros bookings')
      }

      assignedByOthers = (otherContainersData || [])
        .map((container) => ({
          container_type: container.container_type || '',
          quantity: Number(container.quantity || 0),
        }))
        .filter((container) => container.container_type && container.quantity > 0)
    }

    setRouting(routingData as RoutingData)
    setBooking(bookingData as BookingData)
    setSavedBookingSnapshot(bookingSnapshot(bookingData))
    setAvailableContainers(quotedContainers)
    setAssignedInOtherBookings(Object.values(groupContainers(assignedByOthers)))
    const loadedContainerRows = (
      ((currentContainersData || []) as StoredBookingContainerData[]).map(
        (container) => ({
          id: container.id,
          container_type: container.container_type || '',
          quantity: Number(container.quantity || 0),
          notes: container.notes || '',
        })
      )
    )
    setContainerRows(loadedContainerRows)
    setSavedContainersSnapshot(containersSnapshot(loadedContainerRows))
    await loadBookingDocuments((bookingData as BookingData).id)
    await loadBillsOfLading((bookingData as BookingData).id)
    await loadTimeline((bookingData as BookingData).id)
    setLoading(false)
  }

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timeout)
    // loadData se reinicia cuando cambia la identidad canónica de la ruta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, bookingId])

  const recordBookingActivity = async ({
    action,
    description,
    metadata,
  }: {
    action: string
    description: string
    metadata?: Record<string, unknown>
  }) => {
    if (!booking) return

    try {
      await createActivityLog({
        module: 'operations_booking',
        action,
        entityType: 'booking',
        entityId: booking.id,
        description,
        metadata: {
          shipping_instruction_id: id,
          routing_number: routing?.routing_number,
          booking_id: booking.id,
          booking_number: booking.booking_number,
          ...metadata,
        },
      })
    } catch {
    }
  }

  const saveBooking = async (notify = true) => {
    if (!booking) return false

    setSaving(true)

    const { data, error } = await supabase.rpc('update_booking_canonical', {
      p_booking_id: booking.id,
      p_shipping_instruction_id: id,
      p_expected_updated_at: booking.updated_at,
      p_changes: {
        master_bl: booking.master_bl,
        house_bl: booking.house_bl,
        tracking_url: booking.tracking_url,
        estimated_transit_days: booking.estimated_transit_days,
        // Con salida y arribo reales el dato se calcula; sin ellos se respeta la captura manual.
        real_transit_days: realTransitDays(booking.actual_etd, booking.actual_eta) ?? booking.real_transit_days,
        free_days: booking.free_days,
        // Con arribo real y días libres se guarda el valor calculado del día.
        remaining_free_days: effectiveRemainingFreeDays(booking),
        freight_terms: booking.freight_terms,
        release_type: booking.release_type,
        hbl_freight_visibility: booking.hbl_freight_visibility,
        printed_at_destination: booking.printed_at_destination,
        operational_comments: booking.operational_comments,
      },
    })

    setSaving(false)

    if (error) {
      if (error.code === '40001') {
        toast.error(
          'Este booking fue modificado por otro usuario. Recarga la página antes de guardar nuevamente.'
        )
        return false
      }

      toast.error(error.message || 'No se pudo guardar el booking')
      return false
    }

    const updatedBooking = Array.isArray(data) ? data[0] : data
    if (updatedBooking) {
      setBooking(updatedBooking as BookingData)
      setSavedBookingSnapshot(bookingSnapshot(updatedBooking))
    }

    if (notify) toast.success('Booking actualizado')
    return true
  }

  const bookingDirty = Boolean(booking && savedBookingSnapshot) && bookingSnapshot(booking) !== savedBookingSnapshot
  const containersDirty = Boolean(booking) && containersSnapshot(containerRows) !== savedContainersSnapshot
  const isDirty = bookingDirty || containersDirty

  // Un solo guardado para los datos del booking y sus contenedores.
  const saveAllChanges = async () => {
    if (bookingDirty && !(await saveBooking(false))) return false
    if (containersDirty && !(await saveBookingContainers(false))) return false
    toast.success('Cambios guardados')
    return true
  }

  const openBookingAction = async (action: BookingAction) => {
    // Los pasos validan los datos guardados: se guarda primero lo editado.
    let expectedUpdatedAt = booking?.updated_at || null
    if (isDirty) {
      if (!(await saveAllChanges())) return
      const { data: current } = await supabase.from('bookings').select('updated_at').eq('id', bookingId).single()
      expectedUpdatedAt = current?.updated_at || expectedUpdatedAt
    }

    if (!action.physical) {
      await runBookingStep(action, { expectedUpdatedAt })
      return
    }

    setPendingAction(action)
    setActionOccurredAt(toLocalDateTimeInput())
    setActionLocation('')
    setActionNotes('')
    setActionError('')
    setActionReadiness(null)

    if (action.step === 'departure') {
      const { data, error } = await supabase.rpc('evaluate_booking_readiness', { p_booking_id: bookingId })
      if (!error && data) {
        const current = data as BookingReadinessEvaluation
        setActionReadiness(current)
        setReadinessEvaluation(current)
      }
    }
  }

  const runBookingAction = async () => {
    if (!pendingAction) return
    const parsedOccurredAt = new Date(actionOccurredAt)
    if (Number.isNaN(parsedOccurredAt.getTime())) {
      setActionError('Indica una fecha y hora de ocurrencia válida.')
      return
    }
    await runBookingStep(pendingAction, {
      occurredAt: parsedOccurredAt.toISOString(),
      location: actionLocation.trim() || null,
      notes: actionNotes.trim() || null,
    })
  }

  // Confirmar la referencia confirma el booking si ya cumple naviera, ETD/ETA y
  // contenedores; si falta algo, se informa sin tratarlo como error.
  const confirmAfterReference = async () => {
    const { data: current } = await supabase
      .from('bookings')
      .select('shipment_status, updated_at')
      .eq('id', bookingId)
      .single()
    if (!current || bookingStepByStatus[current.shipment_status || 'Booking Solicitado'] !== 'confirm') {
      await loadData()
      return
    }
    await runBookingStep(bookingFlowActions.confirm, { expectedUpdatedAt: current.updated_at, softFailure: true })
    await loadData()
  }

  // Un paso de negocio puede aplicar varias transiciones (todas con sus validaciones).
  const runBookingStep = async (
    action: BookingAction,
    options: { expectedUpdatedAt?: string | null; occurredAt?: string; location?: string | null; notes?: string | null; softFailure?: boolean } = {}
  ) => {
    if (!booking) return
    setRunningAction(true)
    setActionError('')

    const { data, error } = await supabase.rpc('advance_booking_flow', {
      p_booking_id: booking.id,
      p_expected_updated_at: options.expectedUpdatedAt ?? booking.updated_at,
      p_step: action.step,
      p_occurred_at: options.occurredAt || new Date().toISOString(),
      p_location: options.location ?? null,
      p_notes: options.notes ?? null,
    })

    setRunningAction(false)

    if (error) {
      const conflict = error.code === '40001' || error.message?.includes('BOOKING_VERSION_CONFLICT')
      const message = conflict
        ? 'Este booking cambió en otra sesión. Recarga la página antes de continuar.'
        : error.message || 'No se pudo avanzar el booking.'
      if (action.physical) setActionError(message)
      else if (options.softFailure) toast.info('Referencia confirmada; el booking se confirmará cuando esté completo', { description: message })
      else toast.error(`No se pudo: ${action.label.toLowerCase()}`, { description: message })
      return
    }

    const result = data as {
      booking?: BookingData
      warnings?: string[]
      transitioned?: boolean
      readiness?: BookingReadinessEvaluation
      error?: {
        code?: string
        missing_requirements?: ReadinessRequirement[]
        overdue_cutoffs?: Array<{ label?: string }>
        missing_vgm_containers?: Array<{ container_reference?: string }>
      }
    } | null

    if (result?.transitioned === false) {
      const blockers = [
        ...(result.error?.missing_requirements || [])
          .filter((requirement) => requirement.blocking)
          .map((requirement) => requirement.label),
        ...(result.error?.overdue_cutoffs || []).map(
          (cutoff) => `Cut-off vencido: ${cutoff.label || 'sin etiqueta'}`
        ),
        ...(result.error?.missing_vgm_containers || []).map(
          (container) => `VGM pendiente: ${container.container_reference || 'contenedor sin referencia'}`
        ),
      ]
      const message = blockers.length > 0 ? blockers.join(' · ') : 'El booking no cumple los requisitos de readiness.'
      setActionReadiness(result.readiness || null)
      setReadinessEvaluation(result.readiness || null)
      if (action.physical) setActionError(message)
      else {
        toast.error('Faltan requisitos para avanzar', { description: message })
        document.getElementById('booking-readiness')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      await loadData()
      return
    }

    if (result?.booking) {
      setBooking(result.booking)
      setSavedBookingSnapshot(bookingSnapshot(result.booking))
    }
    setPendingAction(null)
    toast.success(action.successMessage)
    if (result?.warnings?.length) {
      toast.warning('Avance completado con advertencias', { description: result.warnings.join(' ') })
    }
    if (action.step === 'deliver_finalize') await closeOperationIfComplete()
    await loadTimeline(booking.id)
  }

  // Cierre único: al finalizar el último booking activo se cierra la operación
  // con la misma RPC de la SI (que vuelve a validar bookings y contenedores).
  const closeOperationIfComplete = async () => {
    const { data: siblings, error: siblingsError } = await supabase
      .from('bookings')
      .select('shipment_status')
      .eq('shipping_instruction_id', id)
    if (siblingsError) { toast.warning('El booking se finalizó, pero no se pudo verificar el cierre de la operación', { description: 'Ciérrala desde la Shipping Instruction.' }); return }
    const active = (siblings || []).filter((item) => item.shipment_status !== 'Cancelada')
    if (active.length === 0 || active.some((item) => item.shipment_status !== 'Finalizado')) {
      toast.info('La operación se cerrará cuando se finalicen los demás bookings.')
      return
    }
    const { data: current, error: currentError } = await supabase
      .from('shipping_instructions')
      .select('updated_at, operational_status')
      .eq('id', id)
      .single()
    if (currentError) { toast.warning('El booking se finalizó, pero no se pudo verificar el cierre de la operación', { description: 'Ciérrala desde la Shipping Instruction.' }); return }
    if (!current || current.operational_status === 'Finalizado') return
    const { error } = await supabase.rpc('finalize_shipping_instruction_canonical', {
      p_shipping_instruction_id: id,
      p_expected_updated_at: current.updated_at,
    })
    if (error) {
      toast.warning('El booking se finalizó, pero la operación no se pudo cerrar', {
        description: `${error.message}. Ciérrala desde la Shipping Instruction.`,
      })
      return
    }
    toast.success('Operación cerrada; Finanzas ya puede revisar los costos')
  }

  const addOperationalNote = async ({
    eventLabel,
    occurredAt,
    location,
    notes,
  }: {
    eventLabel: string
    occurredAt: string
    location: string
    notes: string
  }) => {
    if (!booking) return false

    if (!eventLabel.trim() || !notes.trim()) {
      toast.error('La etiqueta y las notas son obligatorias.')
      return false
    }

    const parsedOccurredAt = new Date(occurredAt)
    if (Number.isNaN(parsedOccurredAt.getTime())) {
      toast.error('Indica una fecha y hora de ocurrencia válida.')
      return false
    }

    setAddingTimelineNote(true)
    const { error } = await supabase.rpc('record_operational_event', {
      p_shipping_instruction_id: id,
      p_booking_id: booking.id,
      p_booking_container_id: null,
      p_event_code: 'OPERATIONAL_NOTE',
      p_event_label: eventLabel.trim(),
      p_occurred_at: parsedOccurredAt.toISOString(),
      p_location: location.trim() || null,
      p_notes: notes.trim(),
      p_metadata: {},
    })
    setAddingTimelineNote(false)

    if (error) {
      toast.error('No se pudo registrar la nota operativa', {
        description: error.message,
      })
      return false
    }

    toast.success('Nota operativa registrada')
    await loadTimeline(booking.id)
    return true
  }

  const addContainerRow = () => {
    setContainerRows([
      ...containerRows,
      {
        container_type: availableContainers[0]?.container_type || '',
        quantity: 1,
        notes: '',
      },
    ])
  }

  const updateContainerRow = (
    index: number,
    field: keyof BookingContainerRow,
    value: string
  ) => {
    setContainerRows((currentRows) =>
      currentRows.map((row, rowIndex) => {
        if (rowIndex !== index) return row

        return {
          ...row,
          [field]: field === 'quantity' ? (value ? Number(value) : '') : value,
        }
      })
    )
  }

  const removeContainerRow = (index: number) => {
    setContainerRows((currentRows) =>
      currentRows.filter((_, rowIndex) => rowIndex !== index)
    )
  }

  const requestContainerRemoval = (row: BookingContainerRow, index: number) => {
    const hasMeaningfulData = Boolean(
      row.id || row.container_type.trim() || Number(row.quantity || 0) > 0 || row.notes.trim()
    )
    if (!hasMeaningfulData) {
      removeContainerRow(index)
      return
    }
    setContainerPendingRemoval({ index, row })
  }

  const validateContainerRows = () => {
    const currentAllocations = containerRows
      .map((row) => ({
        container_type: row.container_type,
        quantity: Number(row.quantity || 0),
      }))
      .filter((row) => row.container_type.trim() && row.quantity > 0)
    const groupedCurrent = Object.values(groupContainers(currentAllocations))

    for (const allocation of groupedCurrent) {
      const totalQuoted = containerQuantityFor(availableContainers, allocation.container_type)
      const assignedElsewhere = containerQuantityFor(
        assignedInOtherBookings,
        allocation.container_type
      )
      const availableForThisBooking = Math.max(totalQuoted - assignedElsewhere, 0)

      if (totalQuoted <= 0) {
        toast.error(`El tipo ${allocation.container_type} no existe en la cotizacion/SI`)
        return false
      }

      if (allocation.quantity > availableForThisBooking) {
        toast.error(
          `No puedes asignar mas de ${availableForThisBooking} x ${allocation.container_type}`
        )
        return false
      }
    }

    return true
  }

  const saveBookingContainers = async (notify = true) => {
    if (!booking) return false
    if (!validateContainerRows()) return false

    setSavingContainers(true)

    const rowsToInsert = containerRows
      .map((row) => ({
        container_type: row.container_type.trim(),
        quantity: Number(row.quantity || 0),
        notes: row.notes.trim() || null,
      }))
      .filter((row) => row.container_type && row.quantity > 0)

    const { error: replaceError } = await supabase.rpc('replace_booking_containers', {
      p_booking_id: booking.id,
      p_containers: rowsToInsert,
    })

    if (replaceError) {
      setSavingContainers(false)
      toast.error(replaceError.message || 'No se pudieron guardar los contenedores del booking')
      return false
    }

    setSavingContainers(false)
    await recordBookingActivity({
      action: 'booking_containers_assigned',
      description: `Contenedores asignados para ${routing?.routing_number || id}`,
      metadata: {
        containers: rowsToInsert.map((row) => ({
          container_type: row.container_type,
          quantity: row.quantity,
        })),
        total_containers: rowsToInsert.reduce(
          (total, row) => total + Number(row.quantity || 0),
          0
        ),
      },
    })
    if (notify) toast.success('Contenedores del booking guardados')
    await loadData()
    return true
  }

  const uploadBookingDocument = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!booking) return

    if (!canManageBookingDocuments) {
      toast.error('No tienes permisos para adjuntar documentos al booking')
      return
    }

    const fileInput = event.currentTarget.elements.namedItem('documentFile') as HTMLInputElement | null
    const file = fileInput?.files?.[0]

    if (!file) {
      toast.error('Selecciona un archivo para subir')
      return
    }

    setUploadingDocument(true)

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      setUploadingDocument(false)
      toast.error('Sesión no válida. Vuelve a iniciar sesión.')
      return
    }

    const filePath = buildTenantStoragePath(
      booking.tenant_id,
      booking.id,
      `${Date.now()}-${sanitizeFileName(file.name)}`,
    )

    const { error: uploadError } = await supabase.storage
      .from(BOOKING_DOCUMENT_BUCKET)
      .upload(filePath, file, { upsert: false })

    if (uploadError) {
      setUploadingDocument(false)
      toast.error(uploadError.message || 'No se pudo subir el documento')
      return
    }

    const { error: insertError } = await supabase
      .from('booking_documents')
      .insert({
        booking_id: booking.id,
        document_type: documentType,
        file_name: file.name,
        file_url: filePath,
        notes: documentNotes.trim() || null,
        uploaded_by: user.id,
      })

    setUploadingDocument(false)

    if (insertError) {
      const { error: cleanupError } = await supabase.storage
        .from(BOOKING_DOCUMENT_BUCKET)
        .remove([filePath])

      if (cleanupError) {
      }

      toast.error(insertError.message || 'No se pudo registrar el documento')
      return
    }

    setDocumentType(bookingDocumentTypes[0])
    setDocumentNotes('')
    if (fileInput) fileInput.value = ''

    await recordBookingActivity({
      action: 'booking_document_uploaded',
      description: `Documento ${documentType} adjuntado al booking`,
      metadata: {
        document_type: documentType,
        file_name: file.name,
      },
    })

    toast.success('Documento adjuntado')
    await loadBookingDocuments(booking.id)
  }

  const downloadBookingDocument = async (document: BookingDocument) => {
    setDownloadingDocumentId(document.id)

    const { data, error } = await supabase.storage
      .from(BOOKING_DOCUMENT_BUCKET)
      .createSignedUrl(document.file_url, 60)

    setDownloadingDocumentId(null)

    if (error || !data?.signedUrl) {
      toast.error('No se pudo descargar el documento', {
        description: error?.message,
      })
      return
    }

    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const deleteBookingDocument = async (document: BookingDocument) => {
    if (!canManageBookingDocuments) {
      setDocumentPendingDelete(null)
      toast.error('No tienes permisos para eliminar documentos del booking')
      return
    }

    setDeletingDocumentId(document.id)

    const { data: deletedDocument, error: deleteError } = await supabase
      .from('booking_documents')
      .delete()
      .eq('id', document.id)
      .eq('booking_id', document.booking_id)
      .select('id')
      .maybeSingle()

    if (deleteError || !deletedDocument) {
      setDeletingDocumentId(null)
      toast.error('No se pudo eliminar el documento', {
        description:
          deleteError?.message ||
          'El documento no existe, está relacionado con otro registro o no tienes permisos.',
      })
      return
    }

    const { error: removeError } = await supabase.storage
      .from(BOOKING_DOCUMENT_BUCKET)
      .remove([document.file_url])

    setDeletingDocumentId(null)
    setDocumentPendingDelete(null)

    await recordBookingActivity({
      action: removeError
        ? 'booking_document_storage_cleanup_failed'
        : 'booking_document_deleted',
      description: `Documento ${document.document_type} eliminado del booking`,
      metadata: {
        document_type: document.document_type,
        file_name: document.file_name,
        storage_cleanup_pending: Boolean(removeError),
      },
    })

    if (removeError) {
      toast.warning('Documento eliminado del booking', {
        description:
          'El archivo privado quedó pendiente de limpieza en Storage. Contacta a un administrador.',
      })
    } else {
      toast.success('Documento eliminado')
    }

    await loadBookingDocuments(document.booking_id)
  }

  if (loading) return <PageSkeleton cards={4} rows={4} />

  if (!routing) {
    return <p className="text-sm text-red-500">Shipping Instruction no encontrada.</p>
  }

  if (!booking) {
    return (
      <div>
        <p className="text-sm text-red-500">Booking no encontrado.</p>
        <button
          type="button"
          onClick={() => router.push(returnHref)}
          className={`${secondaryButtonClass} mt-4`}
        >
          {returnHref.startsWith('/operations/dashboard')
            ? 'Volver al Control Tower'
            : 'Volver a Shipping Instruction'}
        </button>
      </div>
    )
  }

  const quotation = resolveJoin(routing.quotation)
  const client = quotation ? resolveJoin(quotation.cliente) : null
  const normalizedTransport = `${quotation?.tipo_transporte || ''} ${quotation?.quote_type || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const houseDocumentLabel = normalizedTransport.includes('aereo')
    ? 'AWB'
    : normalizedTransport.includes('terrestre') || normalizedTransport.includes('ftl')
      ? 'Carta Porte'
      : 'HBL'
  const consigneeName = client?.nombre || ''
  const consigneeTaxId = client?.rtn || ''
  const consigneeAddress = clientAddress(client)
  const consigneeContact = client?.contacto || ''
  const consigneeEmail = client?.email_1 || ''
  const consigneePhone = client?.telefono || ''
  const shipperName = routing.supplier_name || ''
  const shipperContact = routing.supplier_contact || ''
  const shipperEmail = routing.supplier_email || ''
  const incotermReference = quotation?.incoterm || ''
  const selectedAgentTransit =
    selectedAgent?.transit_time || selectedAgent?.transit || quotation?.transit_time || ''
  const bookingReference = booking.booking_number || booking.carrier_booking
  const hasBookingReference = Boolean(bookingReference)
  const bookingTitle = bookingReference
    ? `Booking ${bookingReference}`
    : 'Nuevo Booking'
  const availableForThisBooking = Object.values(groupContainers(availableContainers))
    .map((container) => ({
      container_type: container.container_type,
      quantity: Math.max(
        container.quantity - containerQuantityFor(assignedInOtherBookings, container.container_type),
        0
      ),
    }))
    .filter((container) => container.quantity > 0)
  const hasDeliveredEvent = timelineEvents.some(
    (event) => event.booking_id === booking.id && event.event_code === 'DELIVERED'
  )
  const contextualStep = booking.booking_lifecycle_status === 'ACTIVE'
    ? bookingStepByStatus[booking.shipment_status || 'Booking Solicitado']
    : undefined
  const contextualAction = contextualStep
    ? contextualStep === 'deliver_finalize' && hasDeliveredEvent
      ? { ...bookingFlowActions.deliver_finalize, label: 'Finalizar booking' }
      : bookingFlowActions[contextualStep]
    : undefined
  const computedTransitDays = realTransitDays(booking.actual_etd, booking.actual_eta)
  const freeDaysComputed = booking.free_days !== null && booking.free_days !== undefined && Boolean(booking.actual_eta)
  const remainingFreeDaysValue = effectiveRemainingFreeDays(booking)
  const lastFreeDayDate = lastFreeDay(booking)
  const isArrived = ['Arribado', 'Finalizado'].includes(booking.shipment_status || '')
  const documentationItems = buildDocumentationWorkspace({
    shippingInstructionId: id,
    bookingId,
    routingNumber: routing.routing_number,
    origin: quotation?.origen || null,
    destination: quotation?.destino || null,
    shipperName,
    consigneeName,
    bookingReference,
    carrier: booking.carrier,
    vesselName: booking.vessel_name,
    voyage: booking.voyage,
    transportMode: quotation?.tipo_transporte || quotation?.quote_type || null,
    containerCount: containerRows.reduce(
      (total, container) => total + Number(container.quantity || 0),
      0
    ),
    documentTypes: bookingDocuments.map((document) => document.document_type),
    bills: billsOfLading.map((bill) => ({
      id: bill.id,
      bl_type: bill.bl_type,
      parent_bl_id: bill.parent_bl_id,
      bl_number: bill.bl_number,
      status: bill.status,
    })),
    readiness: readinessEvaluation,
    isArrived,
  })
  const operationalState = deriveBookingOperationalState({
    shipmentStatus: booking.shipment_status,
    bookingNumber: booking.booking_number,
    carrierBooking: booking.carrier_booking,
    etd: booking.etd,
    eta: booking.eta,
    actualEtd: booking.actual_etd,
    actualEta: booking.actual_eta,
    assignedTo: routing.operations_assigned_to,
    mode:
      readinessEvaluation?.mode ||
      quotation?.tipo_transporte ||
      quotation?.quote_type,
    documents: bookingDocuments,
    bills: billsOfLading,
    readiness: readinessEvaluation
      ? {
          ready: readinessEvaluation.ready,
          blocking_count: readinessEvaluation.blocking_count,
          warning_count: readinessEvaluation.warning_count,
          overdue_cutoff_count: readinessEvaluation.overdue_cutoffs.length,
          missing_vgm_count: readinessEvaluation.missing_vgm_containers.length,
        }
      : null,
  })
  const blPageHref = (targetBlId: string, type?: 'MBL' | 'HBL', parentBlId?: string | null) => {
    const query = new URLSearchParams()
    if (targetBlId === 'new') {
      query.set('type', type || 'MBL')
      if (parentBlId) query.set('parentBlId', parentBlId)
    }
    return `/operations/shipping-instructions/${id}/bookings/${bookingId}/bl/${targetBlId}${query.size ? `?${query}` : ''}`
  }
  const setBlPanelUrl = (mode: 'push' | 'replace', targetBlId: string | null, type?: 'MBL' | 'HBL', parentBlId?: string | null) => {
    const url = new URL(window.location.href)
    for (const key of ['bl', 'blType', 'parentBlId']) url.searchParams.delete(key)
    if (targetBlId) {
      url.searchParams.set('bl', targetBlId)
      if (targetBlId === 'new') {
        url.searchParams.set('blType', type || 'MBL')
        if (parentBlId) url.searchParams.set('parentBlId', parentBlId)
      }
    }
    const next = url.pathname + url.search + url.hash
    if (mode === 'push') window.history.pushState(null, '', next)
    else window.history.replaceState(null, '', next)
  }
  const openBlPanel = (targetBlId: string, type?: 'MBL' | 'HBL', parentBlId?: string | null) => {
    setBlPanelUrl(blPanelId ? 'replace' : 'push', targetBlId, type, parentBlId)
    blPanelPushed.current = blPanelPushed.current || !blPanelId
  }
  // Si el panel se abrió desde esta pantalla, cerrar equivale a Atrás; si se
  // llegó por enlace directo, solo se quita el parámetro. Con cambios sin
  // guardar en el Booking no se usa Atrás, para no disparar su aviso de salida.
  const closeBlPanel = () => {
    if (blPanelPushed.current && !isDirty) {
      blPanelPushed.current = false
      window.history.back()
    } else {
      blPanelPushed.current = false
      setBlPanelUrl('replace', null)
    }
    void refreshAfterBlChange()
  }
  // Enlaces del expediente documental hacia un BL se abren en el panel.
  const openBlFromHref = (href: string) => {
    const match = href.match(/\/bl\/([^/?#]+)(?:\?(.*))?$/)
    if (!match) return false
    const query = new URLSearchParams(match[2] || '')
    openBlPanel(match[1], query.get('type') === 'HBL' ? 'HBL' : 'MBL', query.get('parentBlId'))
    return true
  }
  // Al guardar en el panel se refresca la lista de BL; los números de BL del
  // booking los sincroniza el editor, así que se recarga la versión del booking.
  const refreshAfterBlChange = async () => {
    await loadBillsOfLading(bookingId)
    const { data } = await supabase
      .from('bookings')
      .select('master_bl, house_bl, updated_at')
      .eq('id', bookingId)
      .single()
    if (!data) return
    setBooking((current) => current ? { ...current, ...data } : current)
    if (!isDirty) setSavedBookingSnapshot(bookingSnapshot({ ...booking, ...data }))
  }

  const bookingPath = `/operations/shipping-instructions/${id}/bookings/${bookingId}`
  const returnQuery = returnHref.startsWith('/operations/dashboard')
    ? `?returnTo=${encodeURIComponent(returnHref)}`
    : ''
  const bookingContextPath = `${bookingPath}${returnQuery}`
  const operationalActionHref = (() => {
    switch (operationalState.nextAction?.target) {
      case 'shipping_instruction':
        return `/operations/shipping-instructions/${id}${returnQuery}`
      case 'booking_schedule':
        return `${bookingContextPath}#booking-schedule`
      case 'booking_readiness':
        return `${bookingContextPath}#booking-readiness`
      case 'booking_documents':
        return `${bookingContextPath}#booking-documents`
      default:
        return `${bookingContextPath}#booking-header`
    }
  })()

  return (
    <div id="booking-header" className="scroll-mt-24">
      {(() => {
        const issuedHBL = billsOfLading.find((bl) => bl.bl_type === 'HBL' && bl.status === 'Emitido')
        const arrivalNoticeData: ArrivalNoticeData = {
          si_number: routing.routing_number,
          booking_number: booking.booking_number,
          carrier_booking: booking.carrier_booking,
          master_bl: booking.master_bl,
          house_bl: issuedHBL?.bl_number || booking.house_bl,
          carrier: booking.carrier,
          vessel_name: booking.vessel_name,
          voyage: booking.voyage,
          etd: booking.etd,
          eta: booking.eta,
          actual_eta: booking.actual_eta,
          port_of_loading: quotation?.origen || null,
          port_of_discharge: quotation?.destino || null,
          free_days: booking.free_days,
          remaining_free_days: remainingFreeDaysValue,
          freight_terms: booking.freight_terms,
          release_type: booking.release_type,
          consignee: consigneeName,
          consignee_address: consigneeAddress,
          consignee_tax_id: consigneeTaxId,
          consignee_contact: consigneeContact,
          consignee_email: consigneeEmail,
          consignee_phone: consigneePhone,
          description_of_goods: null,
          number_of_packages: null,
          package_type: null,
          gross_weight_kg: null,
          measurement_cbm: null,
          containers: containerRows
            .filter((c) => c.container_type)
            .map((c) => ({
              container_number: null,
              seal_number: null,
              container_type: c.container_type,
              quantity: typeof c.quantity === 'number' ? c.quantity : null,
            })),
          issued_by_name: profile ? `${profile.nombre || ''} ${profile.apellido || ''}`.trim() : null,
        }
        return (
          <div className="mb-6">
            <UnsavedChangesGuard dirty={isDirty} />
            <FinancePageHeader
              eyebrow="Operaciones · Booking"
              icon={Ship}
              title={<span className="flex flex-wrap items-center gap-3">{bookingTitle}<OperationStatusBadge status={operationalState.displayStatus} /></span>}
              description={<>SI {routing.routing_number}{client?.nombre ? ` · ${client.nombre}` : ''}{booking.carrier ? ` · ${booking.carrier}` : ''}</>}
              actions={<>
                {isArrived && (
                  <PdfDownloadButton
                    document={<ArrivalNoticePdf data={arrivalNoticeData} company={companyBranding} />}
                    fileName={`Aviso-Llegada-${booking.booking_number || bookingId}.pdf`}
                    className={financeActionClass}
                  >
                    {({ loading: pdfLoading }) => (
                      <>
                        <Download aria-hidden="true" className="h-4 w-4" />
                        {pdfLoading ? 'Generando...' : 'Aviso de llegada'}
                      </>
                    )}
                  </PdfDownloadButton>
                )}
                <button
                  type="button"
                  onClick={() => requestFormNavigation(() => router.push(returnHref))}
                  className={financeActionClass}
                >
                  <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                  {returnHref.startsWith('/operations/dashboard')
                    ? 'Volver al Control Tower'
                    : 'Volver a la SI'}
                </button>
              </>}
            />
          </div>
        )
      })()}

      <div className="space-y-6">
        <DocumentationWorkspace
          onAction={openBlFromHref}
          items={documentationItems}
          reference={bookingReference || routing.routing_number}
          operationalAction={
            operationalState.nextAction
              ? {
                  label: operationalState.nextAction.label,
                  href: operationalActionHref,
                  summary:
                    operationalState.attentionReason ||
                    `Estado derivado: ${operationalState.displayStatus}`,
                }
              : null
          }
        />

        <div id="booking-data" className="grid scroll-mt-24 gap-6 lg:grid-cols-2">
          <SectionCard title="Referencia operativa">
            <Field label="Naviera" readonlySource="referencia">
              <input value={booking.carrier || ''} readOnly className={readonlyFieldClass} />
            </Field>

            <Field label="Incoterm" readonlySource="cotizacion">
              <input value={incotermReference} readOnly className={readonlyFieldClass} />
            </Field>

            <Field label="Tiempo de tránsito" readonlySource="cotizacion">
              <input value={selectedAgentTransit} readOnly className={readonlyFieldClass} />
            </Field>

            <Field label="Número de booking">
              <input
                value={booking.booking_number || ''}
                readOnly
                className={readonlyFieldClass}
              />
            </Field>

            <Field label="Referencia de la naviera">
              <input
                value={booking.carrier_booking || ''}
                readOnly
                className={readonlyFieldClass}
              />
            </Field>

            <Field label="Estado operativo">
              <div className="min-h-10 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <p className="font-semibold">{operationalState.displayStatus}</p>
                {operationalState.hasStatusDrift && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    Registrado: {operationalState.persistedStatus}.{' '}
                    {operationalState.statusDriftReason}
                  </p>
                )}
              </div>
            </Field>
          </SectionCard>

          <SectionCard title="Números de BL">
            <Field label="Master BL">
              <input
                value={booking.master_bl || ''}
                onChange={(e) => setBooking({ ...booking, master_bl: e.target.value })}
                className={fieldClass}
              />
            </Field>

            <Field label="House BL">
              <input
                value={booking.house_bl || ''}
                onChange={(e) => setBooking({ ...booking, house_bl: e.target.value })}
                className={fieldClass}
              />
            </Field>
          </SectionCard>
        </div>

        <SectionCard title="Instrucciones de BL" gridClassName="md:grid-cols-2 lg:grid-cols-4">
          <Field label="Términos de flete">
            <select
              value={booking.freight_terms || ''}
              onChange={(e) => setBooking({ ...booking, freight_terms: e.target.value })}
              className={fieldClass}
            >
              <option value="">Seleccionar</option>
              <option value="Collect">Collect</option>
              <option value="Prepaid">Prepaid</option>
            </select>
          </Field>

          <Field label="Tipo de liberación">
            <select
              value={booking.release_type || ''}
              onChange={(e) => setBooking({ ...booking, release_type: e.target.value })}
              className={fieldClass}
            >
              <option value="">Seleccionar</option>
              <option value="Express Release">Express Release</option>
              <option value="Original BL">Original BL</option>
            </select>
          </Field>

          <Field label="Flete en el HBL">
            <select
              value={booking.hbl_freight_visibility || ''}
              onChange={(e) =>
                setBooking({ ...booking, hbl_freight_visibility: e.target.value })
              }
              className={fieldClass}
            >
              <option value="">Seleccionar</option>
              <option value="No Freight Charges">No mostrar flete</option>
              <option value="Show Freight Charges">Mostrar flete</option>
            </select>
          </Field>

          <div className="flex items-center gap-3 pt-6">
            <input
              id="printed-at-destination"
              type="checkbox"
              checked={booking.printed_at_destination || false}
              onChange={(e) =>
                setBooking({ ...booking, printed_at_destination: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300"
            />
            <label
              htmlFor="printed-at-destination"
              className="text-sm text-slate-700 dark:text-slate-300"
            >
              BL impreso en destino
            </label>
          </div>

          <div className="md:col-span-2 lg:col-span-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Shipper
            </p>
          </div>

          <Field label="Shipper" readonlySource="shipping">
            <input value={shipperName} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Contacto del shipper" readonlySource="shipping">
            <input value={shipperContact} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Email del shipper" readonlySource="shipping">
            <input value={shipperEmail} readOnly className={readonlyFieldClass} />
          </Field>

          <div className="md:col-span-2 lg:col-span-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Consignee
            </p>
          </div>

          <Field label="Consignee" readonlySource="cotizacion">
            <input value={consigneeName} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="RTN del consignee" readonlySource="cotizacion">
            <input value={consigneeTaxId} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Dirección del consignee" readonlySource="cotizacion">
            <input value={consigneeAddress} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Contacto del consignee" readonlySource="cotizacion">
            <input value={consigneeContact} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Email del consignee" readonlySource="cotizacion">
            <input value={consigneeEmail} readOnly className={readonlyFieldClass} />
          </Field>

          <Field label="Teléfono del consignee" readonlySource="cotizacion">
            <input value={consigneePhone} readOnly className={readonlyFieldClass} />
          </Field>
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Navegación y tránsito">
            <Field label="Naviera">
              <input
                value={booking.carrier || ''}
                readOnly
                className={readonlyFieldClass}
              />
            </Field>

            <Field label="Buque">
              <input
                value={booking.vessel_name || ''}
                readOnly
                className={readonlyFieldClass}
              />
            </Field>

            <Field label="Viaje">
              <input
                value={booking.voyage || ''}
                readOnly
                className={readonlyFieldClass}
              />
            </Field>

            <Field label="Días de tránsito estimados">
              <input
                type="number" inputMode="decimal"
                value={booking.estimated_transit_days ?? ''}
                onChange={(e) =>
                  setBooking({
                    ...booking,
                    estimated_transit_days: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={fieldClass}
              />
            </Field>

            {computedTransitDays !== null ? (
              <Field label="Días de tránsito reales" readonlySource="calculado">
                <input
                  value={computedTransitDays}
                  readOnly
                  title="Salida real → arribo real"
                  className={cn(readonlyFieldClass, 'tabular-nums')}
                />
              </Field>
            ) : (
              <Field label="Días de tránsito reales">
                <input
                  type="number" inputMode="decimal"
                  value={booking.real_transit_days ?? ''}
                  onChange={(e) =>
                    setBooking({
                      ...booking,
                      real_transit_days: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className={fieldClass}
                />
              </Field>
            )}
          </SectionCard>

          <SectionCard title="Fechas operativas">
            <Field label="ETD vigente">
              <input
                value={formatDate(booking.etd, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>

            <Field label="ETA vigente">
              <input
                value={formatDate(booking.eta, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>

            <Field label="ETD original">
              <input
                value={formatDate(booking.original_etd, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>

            <Field label="ETA original">
              <input
                value={formatDate(booking.original_eta, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>

            <Field label="Salida real">
              <input
                value={formatDate(booking.actual_etd, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>

            <Field label="Arribo real">
              <input
                value={formatDate(booking.actual_eta, '—')}
                readOnly
                className={cn(readonlyFieldClass, 'tabular-nums')}
              />
            </Field>
          </SectionCard>
        </div>

        <div id="booking-schedule" className="scroll-mt-24">
          <BookingScheduleManager
            booking={booking as ScheduleBooking}
            userRole={profile?.rol}
            onChanged={loadData}
            onReferenceConfirmed={confirmAfterReference}
            onReplaced={(newBookingId) =>
              router.push(
                `/operations/shipping-instructions/${id}/bookings/${newBookingId}`
              )
            }
          />
        </div>

        <div id="booking-readiness" className="scroll-mt-24">
          <BookingReadinessPanel
            bookingId={booking.id}
            shipmentId={booking.shipment_id}
            containers={containerRows}
            userRole={profile?.rol}
            onEvaluationChange={setReadinessEvaluation}
          />
        </div>

        <section id="booking-documents" className={`${cardClass} scroll-mt-24`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Contenedores del booking
              </h2>
              <div className="mt-3 grid gap-3 text-sm md:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950/70">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Total cotizado
                  </p>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {formatContainerSummary(availableContainers)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950/70">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Asignado en otros bookings
                  </p>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {formatContainerSummary(assignedInOtherBookings)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950/70">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Disponible para este booking
                  </p>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {formatContainerSummary(availableForThisBooking)}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={addContainerRow}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Agregar contenedor
            </button>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">Tipo de contenedor</th>
                  <th className="pr-4">Cantidad</th>
                  <th className="pr-4">Notas</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {containerRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="border-t border-slate-100 py-6 text-center text-slate-500 dark:border-slate-800 dark:text-slate-400"
                    >
                      Sin contenedores asignados.
                    </td>
                  </tr>
                ) : (
                  containerRows.map((row, index) => (
                    <tr
                      key={row.id || index}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="py-3 pr-4">
                        <select
                          value={row.container_type}
                          onChange={(e) =>
                            updateContainerRow(index, 'container_type', e.target.value)
                          }
                          className={fieldClass}
                        >
                          <option value="">Seleccionar</option>
                          {availableContainers.map((container) => (
                            <option
                              key={container.container_type}
                              value={container.container_type}
                            >
                              {container.container_type}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="pr-4">
                        <input
                          type="number" inputMode="decimal"
                          min="1"
                          value={row.quantity}
                          onChange={(e) =>
                            updateContainerRow(index, 'quantity', e.target.value)
                          }
                          className={`${fieldClass} w-28`}
                        />
                      </td>
                      <td className="pr-4">
                        <input
                          value={row.notes}
                          onChange={(e) => updateContainerRow(index, 'notes', e.target.value)}
                          className={fieldClass}
                        />
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => requestContainerRemoval(row, index)}
                          className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {containersDirty && (
            <p className="mt-4 text-xs font-medium text-amber-700 dark:text-amber-300">
              Los cambios en contenedores se guardan con “Guardar cambios” en la barra inferior.
            </p>
          )}
        </section>

        <section className={cardClass}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Documentos
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Adjunta la confirmación de booking, BL, facturas y demás soportes.
              </p>
            </div>
          </div>

          {canManageBookingDocuments && (
            <form
              onSubmit={uploadBookingDocument}
              className="mt-5 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70 md:grid-cols-2 lg:grid-cols-4"
            >
              <Field label="Tipo">
                <select
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                  className={fieldClass}
                >
                  {bookingDocumentTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Archivo">
                <input
                  name="documentFile"
                  type="file"
                  className={fieldClass}
                />
              </Field>

              <Field label="Notas">
                <input
                  value={documentNotes}
                  onChange={(event) => setDocumentNotes(event.target.value)}
                  className={fieldClass}
                  placeholder="Opcional"
                />
              </Field>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={uploadingDocument}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload aria-hidden="true" className="h-4 w-4" />
                  {uploadingDocument ? 'Subiendo...' : 'Subir documento'}
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">Tipo</th>
                  <th className="pr-4">Archivo</th>
                  <th className="pr-4">Fecha</th>
                  <th className="pr-4">Usuario</th>
                  <th className="text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {bookingDocuments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="border-t border-slate-100 py-6 text-center text-slate-500 dark:border-slate-800 dark:text-slate-400"
                    >
                      Sin documentos adjuntos.
                    </td>
                  </tr>
                ) : (
                  bookingDocuments.map((document) => (
                    <tr
                      key={document.id}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">
                        {document.document_type}
                      </td>
                      <td className="pr-4">
                        <div className="flex min-w-64 items-start gap-2 text-slate-700 dark:text-slate-200">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                          <div>
                            <p className="break-all">{document.file_name}</p>
                            {document.notes && (
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {document.notes}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="pr-4 text-slate-600 dark:text-slate-300">
                        {formatDisplayDate(document.created_at)}
                      </td>
                      <td className="pr-4 text-slate-600 dark:text-slate-300">
                        {document.uploaded_by
                          ? documentUserNames[document.uploaded_by] || 'N/A'
                          : 'N/A'}
                      </td>
                      <td className="text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => downloadBookingDocument(document)}
                            disabled={downloadingDocumentId === document.id}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Descargar
                          </button>
                          {canManageBookingDocuments && (
                            <button
                              type="button"
                              onClick={() => setDocumentPendingDelete(document)}
                              disabled={deletingDocumentId === document.id}
                              className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Seguimiento y días libres">
            <Field label="Enlace de seguimiento">
              <input
                value={booking.tracking_url || ''}
                onChange={(e) => setBooking({ ...booking, tracking_url: e.target.value })}
                className={fieldClass}
              />
            </Field>

            <Field label="Días libres">
              <input
                type="number" inputMode="decimal"
                value={booking.free_days ?? ''}
                onChange={(e) =>
                  setBooking({
                    ...booking,
                    free_days: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={fieldClass}
              />
            </Field>

            {freeDaysComputed ? (
              <Field label="Días libres restantes" readonlySource="calculado">
                <input
                  value={remainingFreeDaysValue ?? ''}
                  readOnly
                  title={lastFreeDayDate ? `Último día libre: ${formatDate(lastFreeDayDate)}` : undefined}
                  className={cn(readonlyFieldClass, 'tabular-nums', (remainingFreeDaysValue ?? 1) <= 0 && 'text-red-700 dark:text-red-300')}
                />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {(remainingFreeDaysValue ?? 1) <= 0
                    ? `En demora desde el ${formatDate(lastFreeDayDate ? new Date(lastFreeDayDate.getTime() + 86_400_000) : null)}`
                    : `Último día libre: ${formatDate(lastFreeDayDate)} (el día de arribo cuenta como día 1)`}
                </p>
              </Field>
            ) : (
              <Field label="Días libres restantes">
                <input
                  type="number"
                  value={booking.remaining_free_days ?? ''}
                  onChange={(e) =>
                    setBooking({
                      ...booking,
                      remaining_free_days: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className={fieldClass}
                />
              </Field>
            )}
          </SectionCard>

          <section className={cardClass}>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Comentarios Operativos
            </h2>
            <textarea
              rows={6}
              value={booking.operational_comments || ''}
              onChange={(e) =>
                setBooking({ ...booking, operational_comments: e.target.value })
              }
              className={`${fieldClass} mt-5 min-h-36`}
            />
          </section>
        </div>
      </div>


      <div className="mt-6">
        <BookingTimeline
          events={timelineEvents}
          loading={loadingTimeline}
          addingNote={addingTimelineNote}
          onAddNote={addOperationalNote}
        />
      </div>

      {/* Bills of Lading */}
      <section id="booking-bills" className={`${cardClass} mt-6 scroll-mt-24`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Bills of Lading (BL)
          </h2>
          {hasBookingReference && (
            <button
              type="button"
              onClick={() =>
                openBlPanel('new', 'MBL')
              }
              className={operationSecondaryButtonClass}
            >
              + Crear MBL
            </button>
          )}
        </div>

        {loadingBLs ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Cargando...</p>
        ) : billsOfLading.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {hasBookingReference
              ? 'No hay BLs registrados. Crea el MBL para iniciar el proceso.'
              : 'Confirma el Booking Number o Carrier Booking antes de crear el MBL.'}
          </p>
        ) : (
          <div className="space-y-3">
            {billsOfLading
              .filter((bl) => bl.bl_type === 'MBL')
              .map((mbl) => {
                const hbls = billsOfLading.filter(
                  (bl) => bl.bl_type === 'HBL' && bl.parent_bl_id === mbl.id
                )
                return (
                  <div
                    key={mbl.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700"
                  >
                    <div className="flex items-center justify-between p-4">
                      <div className="flex items-center gap-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          MBL
                        </span>
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {mbl.bl_number || 'Sin número'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {mbl.carrier || '—'} · {mbl.status}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {mbl.status === 'MBL Validado' && (
                          <button
                            type="button"
                            onClick={() =>
                              openBlPanel('new', 'HBL', mbl.id)
                            }
                            className="rounded-xl border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                          >
                            + Crear {houseDocumentLabel}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openBlPanel(mbl.id)
                          }
                          className={secondaryButtonClass}
                        >
                          Abrir
                        </button>
                      </div>
                    </div>

                    {hbls.length > 0 && (
                      <div className="border-t border-slate-100 dark:border-slate-800">
                        {hbls.map((hbl) => (
                          <div
                            key={hbl.id}
                            className="flex items-center justify-between px-4 py-3 pl-10"
                          >
                            <div className="flex items-center gap-3">
                              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                HBL
                              </span>
                              <div>
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {hbl.bl_number || 'Sin número'}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {hbl.status} · {hbl.release_type || '—'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                openBlPanel(hbl.id)
                              }
                              className={secondaryButtonClass}
                            >
                              Abrir
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
          </div>
        )}
      </section>

      <SidePanel
        open={Boolean(blPanelId)}
        onClose={closeBlPanel}
        eyebrow={`Operaciones · Booking ${bookingReference || ''}`.trim()}
        title={blPanelId === 'new'
          ? `Nuevo ${blPanelType === 'HBL' ? houseDocumentLabel : 'MBL'}`
          : (() => {
              const bill = billsOfLading.find((item) => item.id === blPanelId)
              return bill ? `${bill.bl_type === 'HBL' ? houseDocumentLabel : 'MBL'} · ${bill.bl_number || 'Sin número'}` : 'Bill of Lading'
            })()}
        description={`SI ${routing.routing_number}${client?.nombre ? ` · ${client.nombre}` : ''}`}
        actions={blPanelId && blPanelId !== 'new' ? (
          <a href={blPageHref(blPanelId)} className={financeActionClass}>Abrir en página</a>
        ) : undefined}
      >
        {blPanelId && (
          <BillOfLadingEditor
            key={blPanelId}
            embedded
            shippingInstructionId={id}
            bookingId={bookingId}
            blId={blPanelId}
            type={blPanelType}
            parentBlId={blPanelParent}
            onClose={closeBlPanel}
            onCreated={(newBlId) => setBlPanelUrl('replace', newBlId)}
            onChanged={() => void refreshAfterBlChange()}
          />
        )}
      </SidePanel>

      <OperationSaveBar
        dirty={isDirty}
        saving={saving || savingContainers}
        onSave={() => void saveAllChanges()}
      >
        {contextualAction && (
          <button
            type="button"
            onClick={() => void openBookingAction(contextualAction)}
            disabled={saving || savingContainers}
            title={contextualAction.description}
            className={operationPrimaryButtonClass}
          >
            <Package aria-hidden="true" className="h-4 w-4" />
            {contextualAction.label}
          </button>
        )}
      </OperationSaveBar>

      <Dialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => {
          if (!open && !runningAction) {
            setPendingAction(null)
            setActionError('')
          }
        }}
      >
        <OperationDialogContent icon={Package} tone="sky" eyebrow={`Booking ${bookingReference || routing.routing_number}`}>
          <DialogHeader>
            <DialogTitle>{pendingAction?.label}</DialogTitle>
            <DialogDescription>
              {pendingAction?.description}
            </DialogDescription>
          </DialogHeader>

          {pendingAction?.step === 'departure' && (
              <div
                className={`rounded-xl border p-3 text-sm ${
                  (actionReadiness || readinessEvaluation)?.ready
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300'
                }`}
              >
                <p className="font-semibold">
                  {(actionReadiness || readinessEvaluation)?.ready
                    ? 'Readiness aprobado'
                    : `${(actionReadiness || readinessEvaluation)?.blocking_count ?? 0} bloqueo(s) vigente(s)`}
                </p>
                {!actionReadiness && (
                  <p className="mt-1 text-xs">
                    Evaluando nuevamente antes de confirmar...
                  </p>
                )}
                {(actionReadiness || readinessEvaluation)?.requirements
                  .filter((requirement) => requirement.blocking)
                  .slice(0, 4)
                  .map((requirement) => (
                    <p key={requirement.code} className="mt-1 text-xs">
                      • {requirement.label}
                    </p>
                  ))}
              </div>
            )}

          <div className="grid gap-4 py-2 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className={fieldLabelClass}>Fecha y hora</span>
              <input
                type="datetime-local"
                value={actionOccurredAt}
                onChange={(event) => setActionOccurredAt(event.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className={fieldLabelClass}>Ubicación</span>
              <input
                value={actionLocation}
                onChange={(event) => setActionLocation(event.target.value)}
                placeholder="Puerto, terminal o ciudad"
                className={fieldClass}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-600 dark:text-slate-300 sm:col-span-2">
              <span className={fieldLabelClass}>Notas</span>
              <textarea
                value={actionNotes}
                onChange={(event) => setActionNotes(event.target.value)}
                rows={3}
                placeholder="Observaciones de la transición"
                className={`${fieldClass} min-h-24`}
              />
            </label>
          </div>

          {actionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <p className="font-semibold">No se pudo completar la acción</p>
              <p className="mt-1">{actionError}</p>
            </div>
          )}

          <DialogFooter>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              disabled={runningAction}
              className={operationSecondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={runBookingAction}
              disabled={runningAction}
              className={operationPrimaryButtonClass}
            >
              {runningAction ? 'Procesando...' : pendingAction?.label}
            </button>
          </DialogFooter>
        </OperationDialogContent>
      </Dialog>
      <ConfirmDialog
        open={containerPendingRemoval !== null}
        onOpenChange={(open) => { if (!open) setContainerPendingRemoval(null) }}
        title="Quitar contenedor del booking"
        description={containerPendingRemoval
          ? `¿Deseas quitar ${containerPendingRemoval.row.container_type || `la fila ${containerPendingRemoval.index + 1}`} del booking? ${containerPendingRemoval.row.id ? 'La eliminación será definitiva al guardar los contenedores.' : 'Se descartarán los datos ingresados en esta fila.'}`
          : undefined}
        confirmLabel="Quitar contenedor"
        danger
        onConfirm={() => {
          if (containerPendingRemoval) removeContainerRow(containerPendingRemoval.index)
          setContainerPendingRemoval(null)
        }}
      />

      <Dialog
        open={canManageBookingDocuments && Boolean(documentPendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingDocumentId) {
            setDocumentPendingDelete(null)
          }
        }}
      >
        <OperationDialogContent size="sm" icon={Trash2} tone="red" eyebrow="Documentos del booking">
          <DialogHeader>
            <DialogTitle>Eliminar documento</DialogTitle>
            <DialogDescription>
              ¿Estás seguro que deseas eliminar este documento? Esta acción no
              se puede deshacer.
            </DialogDescription>
          </DialogHeader>

          {documentPendingDelete && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Archivo
                </p>
                <p className="mt-1 break-all text-sm font-semibold text-slate-900 dark:text-white">
                  {documentPendingDelete.file_name}
                </p>
              </div>

              <DialogFooter>
                <button
                  type="button"
                  onClick={() => setDocumentPendingDelete(null)}
                  disabled={Boolean(deletingDocumentId)}
                  className={operationSecondaryButtonClass}
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={() => deleteBookingDocument(documentPendingDelete)}
                  disabled={Boolean(deletingDocumentId)}
                  className={operationDangerSolidButtonClass}
                >
                  {deletingDocumentId
                    ? 'Eliminando...'
                    : 'Eliminar documento'}
                </button>
              </DialogFooter>
            </div>
          )}
        </OperationDialogContent>
      </Dialog>
    </div>
  )
}
