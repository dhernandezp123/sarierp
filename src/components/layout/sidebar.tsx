'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { useUser } from '@/src/hooks/useUser'
import { canAccessPath } from '@/src/lib/permissions'
import { canManagePlatform } from '@/src/lib/platform-admin'
import { isSidebarItemActive, sidebarGroupOrder } from '@/src/lib/sidebar-navigation'
import { NOTIFICATIONS_READ_EVENT } from '@/src/lib/notifications'
import { supabase } from '@/src/lib/supabase/client'
import { TenantBrand } from '@/src/components/tenant/TenantBrand'
import { useTenant } from '@/src/components/tenant/TenantProvider'
import { useTenantFeatures } from '@/src/components/tenant/TenantFeatures'
import { OUTLOOK_INTAKE_STANDBY } from '@/src/lib/mail-intake'
import {
  LayoutDashboard, LogOut, Users, FileText, ActivitySquare, CalendarClock, Sparkles,
  Scale, DollarSign, BarChart3, Building2, Database, Route, Bell, Receipt,
  Package, ClipboardList, Warehouse, ShieldCheck, ShoppingBag, CreditCard,
  ShieldAlert, Mail, MessageSquare, LifeBuoy, UserRound, CalendarDays, IdCard, CalendarCog, ChevronDown, Plus, type LucideIcon,
} from 'lucide-react'

type NavItem = { label: string; href: string; icon: LucideIcon; exact?: boolean }
const preferenceEvent = 'forwarders:sidebar-preferences'
const memoryPreferences = new Map<string, string>()
function subscribePreferences(callback: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key) memoryPreferences.delete(event.key); else memoryPreferences.clear(); callback() }
  window.addEventListener('storage', onStorage)
  window.addEventListener(preferenceEvent, callback)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(preferenceEvent, callback)
  }
}
function readPreferences(key: string) {
  try { return memoryPreferences.get(key) || window.localStorage.getItem(key) || '{}' }
  catch { return memoryPreferences.get(key) || '{}' }
}

export default function Sidebar({ role }: { role?: string }) {
  const pathname = usePathname()
  const router = useRouter()
  const { profile, user } = useUser()
  const tenant = useTenant()
  const { whatsappIntake, aiAssistant } = useTenantFeatures()
  const currentRole = profile?.rol ?? role
  const isPlatformAdmin = profile?.is_platform_admin === true
  const navId = useId()
  const [unread, setUnread] = useState({ userId: '', count: 0 })
  const unreadCount = unread.userId === user?.id ? unread.count : 0
  const [loggingOut, setLoggingOut] = useState(false)
  // AI-01: el asistente aparece para Admin o para quien tenga el permiso individual (Gerencia).
  const [aiAccess, setAiAccess] = useState({ userId: '', allowed: false })
  const showAiAssistant = aiAssistant && !isPlatformAdmin && aiAccess.userId === user?.id && aiAccess.allowed
  const [collapsedActivePath, setCollapsedActivePath] = useState<string | null>(null)
  const preferenceKey = 'forwarders:sidebar:' + (user?.id || 'anonymous') + ':' + currentRole
  const preferenceValue = useSyncExternalStore(subscribePreferences, () => readPreferences(preferenceKey), () => '{}')
  let collapsed: Record<string, boolean> = {}
  try {
    const parsed: unknown = JSON.parse(preferenceValue)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) collapsed = parsed as Record<string, boolean>
  } catch { /* Ignore an obsolete or invalid preference. */ }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      router.push('/login')
    } catch { toast.error('No se pudo cerrar la sesión. Intenta nuevamente.') }
    finally { setLoggingOut(false) }
  }

  useEffect(() => {
    const userId = user?.id
    if (!userId || isPlatformAdmin) return
    let cancelled = false
    let readVersion = 0
    const refresh = async () => {
      const version = readVersion
      const { count, error } = await supabase.from('notifications')
        .select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('is_read', false)
      if (!cancelled && !error && version === readVersion) setUnread({ userId, count: count ?? 0 })
    }
    void refresh().catch(() => { /* Keep the last successful count on network failure. */ })
    const onRead = () => { readVersion += 1; setUnread({ userId, count: 0 }) }
    window.addEventListener(NOTIFICATIONS_READ_EVENT, onRead)
    return () => { cancelled = true; window.removeEventListener(NOTIFICATIONS_READ_EVENT, onRead) }
  }, [isPlatformAdmin, pathname, user?.id])

  useEffect(() => {
    const userId = user?.id
    if (!userId || !aiAssistant || isPlatformAdmin || !currentRole || currentRole === 'Cliente') return
    let cancelled = false
    const timer = setTimeout(() => {
      if (currentRole === 'Admin') { setAiAccess({ userId, allowed: true }); return }
      void Promise.resolve(supabase.rpc('ai_assistant_my_status')).then(({ data, error }) => {
        const row = (Array.isArray(data) ? data[0] : data) as { has_access?: boolean } | null
        if (!cancelled && !error) setAiAccess({ userId, allowed: row?.has_access === true })
      }).catch(() => { /* Sin estado: el acceso directo sigue validado por la página y la API. */ })
    }, 0)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [aiAssistant, currentRole, isPlatformAdmin, user?.id])

  const navItems = [
    {
      label: 'Inicio',
      href: '/dashboard',
      icon: LayoutDashboard,
    },
    {
      label: 'Alertas',
      href: '/alerts',
      icon: Bell,
    },
    ...(showAiAssistant ? [{
      label: 'Asistente de IA',
      href: '/asistente-ia',
      icon: Sparkles,
    }] : []),
    {
      label: 'Actividades',
      href: '/ventas',
      icon: CalendarClock,
    },
    {
      label: 'Clientes',
      href: '/clientes',
      icon: Users,
    },
    {
      label: 'Nueva Cotización',
      href: '/quotations/new',
      icon: FileText,
    },
    {
      label: 'Cotizaciones',
      href: '/historico',
      icon: FileText,
    },
    {
      label: 'Reportes',
      href: '/reports',
      icon: BarChart3,
    },
    {
      label: 'Mesa de ayuda',
      href: '/support',
      icon: LifeBuoy,
    },
  ]

  const costItems = [
    ...(whatsappIntake ? [{
      label: 'Solicitudes WhatsApp',
      href: '/solicitudes-whatsapp',
      icon: MessageSquare,
    }] : []),
    {
      label: 'Comparativo de tarifas',
      href: '/pricing-comparison',
      icon: Scale,
    },
    {
      label: 'Agentes',
      href: '/agents',
      icon: Building2,
    },
    {
      label: 'Catálogos',
      href: '/catalogs',
      icon: Database,
    },
  ]

  const financialItems = [
    ...(tenant?.hostname === 'sari.forwarders.app' ? [{
      label: 'Scanner / Factura manual',
      href: '/manual-invoices',
      icon: Receipt,
    }] : []),
    {
      label: 'Dashboard Financiero',
      href: '/financial-dashboard',
      icon: BarChart3,
    },
    {
      label: 'Validación de Costos',
      href: '/cost-validation',
      icon: DollarSign,
    },
    {
      label: 'Facturación',
      href: '/invoicing',
      icon: Receipt,
    },
    { label: 'Cobranza y recibos', href: '/invoicing/collections', icon: CreditCard },
    { label: 'Estados de cuenta', href: '/invoicing/statements', icon: FileText },
    { label: 'Contabilidad', href: '/accounting/accounts', icon: Database },
  ]

  const purchaseItems = [
    {
      label: 'Proveedores',
      href: '/suppliers',
      icon: ShoppingBag,
    },
    {
      label: 'Cuentas por Pagar',
      href: '/accounts-payable',
      icon: CreditCard,
    },
  ]

  const operationsItems = [
    {
      label: 'Dashboard Operativo',
      href: '/operations/dashboard',
      icon: LayoutDashboard,
    },
    {
      label: 'Bookings',
      href: '/operations/bookings',
      icon: FileText,
    },
    {
      label: 'Shipping Instructions',
      href: '/operations/shipping-instructions',
      icon: Route,
    },
    {
      label: 'Garantías Navieras',
      href: '/operations/garantias',
      icon: ShieldAlert,
    },
  ]

  const miamiItems = [
    {
      label: 'Dashboard Bodega',
      href: '/miami',
      icon: Warehouse,
      exact: true,
    },
    {
      label: 'Ingreso Individual',
      href: '/miami/ingreso',
      icon: Package,
    },
    {
      label: 'Manifiestos',
      href: '/miami/manifiestos',
      icon: ClipboardList,
    },
    {
      label: 'Inventario',
      href: '/miami/inventario',
      icon: Database,
    },
    {
      label: 'Lista de Embarque',
      href: '/miami/embarques',
      icon: Route,
    },
  ]

  const adminItems = [
    {
      label: 'Usuarios',
      href: '/admin/users',
      icon: Users,
    },
    {
      label: 'Registro de actividad',
      href: '/historico/activity',
      icon: ActivitySquare,
    },
    {
      label: 'Configuración de empresa',
      href: '/settings/company',
      icon: Building2,
    },
    {
      label: 'Rangos CAI',
      href: '/settings/cai',
      icon: ShieldCheck,
    },
    {
      label: 'Plantillas de Correo',
      href: '/settings/email-templates',
      icon: Mail,
    },
    ...(!OUTLOOK_INTAKE_STANDBY && tenant?.hostname === 'sari.forwarders.app' ? [{
      label: 'Solicitudes por Outlook',
      href: '/settings/mail-intake',
      icon: Mail,
    }] : []),
    ...(aiAssistant ? [{
      label: 'Asistente de IA',
      href: '/settings/ia',
      icon: Sparkles,
    }] : []),
    ...(whatsappIntake ? [{
      label: 'Números de WhatsApp',
      href: '/settings/whatsapp',
      icon: MessageSquare,
    }] : []),
  ]


  const hrItems = [
    { label: 'Empleados', href: '/rrhh', icon: UserRound, exact: true },
    { label: 'Vacaciones y permisos', href: '/rrhh/solicitudes', icon: CalendarDays },
    { label: 'Calendario y reglas', href: '/rrhh/configuracion', icon: CalendarCog },
    { label: 'Calendario de ausencias', href: '/rrhh/calendario', icon: CalendarDays },
    { label: 'Avisos de RRHH', href: '/rrhh/avisos', icon: CalendarDays },
    { label: 'Constancias', href: '/rrhh/documentos', icon: IdCard },
    { label: 'Nómina y comprobantes', href: '/rrhh/nomina', icon: IdCard },
    { label: 'Calcular prestaciones', href: '/rrhh/calculos', icon: IdCard },
    { label: 'Mi ficha', href: '/rrhh/mi-ficha', icon: IdCard },
  ]

  const generalPaths = ['/dashboard', '/alerts', '/asistente-ia', '/reports']
  const groups = [
    { id: 'commercial', label: 'Comercial', items: navItems.filter((item) => ![...generalPaths, '/quotations/new', '/support'].includes(item.href)) },
    { id: 'pricing', label: 'Pricing', items: costItems },
    { id: 'operations', label: 'Operaciones', items: operationsItems },
    { id: 'miami', label: 'Bodega Miami', items: miamiItems },
    { id: 'finance', label: 'Finanzas', items: [...financialItems, ...purchaseItems] },
    { id: 'hr', label: 'Recursos Humanos', items: hrItems },
    { id: 'admin', label: 'Administración', items: adminItems },
  ].map((group) => ({ ...group, items: group.items.filter((item) => canAccessPath(currentRole, item.href)) }))
    .filter((group) => group.items.length)
    .sort((a, b) => sidebarGroupOrder(currentRole).indexOf(a.id) - sidebarGroupOrder(currentRole).indexOf(b.id))
  const displayName = profile?.nombre ? [profile.nombre, profile.apellido].filter(Boolean).join(' ') : 'Usuario'

  const renderItem = (item: NavItem) => {
    const Icon = item.icon
    const active = isSidebarItemActive(pathname, item.href, item.exact)
    return (
      <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
        className={'group relative flex items-center gap-3 rounded-xl border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 ' + (active ? 'border-white/15 bg-white/10 text-white' : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white')}>
        {active && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-gradient-to-b from-[#0038BD] to-[#EF8E01]" />}
        <Icon aria-hidden="true" size={17} className={'shrink-0 ' + (active ? 'text-[#EF8E01]' : 'text-slate-400')} />
        <span className="min-w-0 flex-1">{item.label}</span>
        {item.href === '/alerts' && unreadCount > 0 && <span title="Notificaciones sin leer" aria-label={unreadCount + ' notificaciones sin leer'} className="shrink-0 rounded-full bg-rose-500/20 px-1.5 py-0.5 text-xs text-rose-200">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </Link>
    )
  }

  return (
    <aside aria-label="Navegación principal" className="relative flex h-full min-h-0 w-64 shrink-0 flex-col overflow-hidden border-r border-white/10 bg-tenant-secondary text-white shadow-2xl" style={{ backgroundColor: tenant?.secondaryColor }}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(0,56,189,0.24),transparent_34%),radial-gradient(circle_at_bottom_right,rgba(239,142,1,0.16),transparent_32%)]" />
      <div className="relative shrink-0 border-b border-white/10 px-4 pb-3 pt-3">
        <Link
          href={isPlatformAdmin ? (canManagePlatform(profile) ? '/platform' : '/support') : '/dashboard'}
          className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3 shadow-lg shadow-slate-950/10 backdrop-blur-xl transition-colors duration-150 hover:border-white/20 hover:bg-white/[0.09]"
        >
          <span className="min-w-0">
            {isPlatformAdmin ? (
              <span className="block">
                <span className="block text-base font-bold text-white">Forwarders ERP</span>
                <span className="block text-xs text-slate-400">Administración Hernova</span>
              </span>
            ) : (
              <TenantBrand compact inverse />
            )}
          </span>
        </Link>
      </div>


      <nav aria-label="Módulos" className="relative min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 [scrollbar-width:thin]">
        {canManagePlatform(profile) && <div className="space-y-1">
          {renderItem({ label: 'Resumen', href: '/platform', icon: LayoutDashboard, exact: true })}
          {renderItem({ label: 'Empresas y accesos', href: '/platform/companies', icon: Building2 })}
          {renderItem({ label: 'Usuarios', href: '/platform/users', icon: Users })}
          {renderItem({ label: 'Actividad administrativa', href: '/platform/activity', icon: ShieldCheck })}
        </div>}
        {!isPlatformAdmin && canAccessPath(currentRole, '/quotations/new') && (
          <Link href="/quotations/new" aria-current={pathname === '/quotations/new' ? 'page' : undefined} className="mb-3 flex items-center justify-center gap-2 rounded-xl bg-tenant-primary px-3 py-3 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400">
            <Plus size={17} aria-hidden="true" /> Nueva cotización
          </Link>
        )}
        {!isPlatformAdmin && (
          <div className="space-y-1">{navItems.filter((item) => generalPaths.includes(item.href) && canAccessPath(currentRole, item.href)).map(renderItem)}</div>
        )}
        {!isPlatformAdmin && groups.map((group, index) => {
          const active = group.items.some((item: NavItem) => isSidebarItemActive(pathname, item.href, item.exact))
          const open = active ? collapsedActivePath !== pathname : !(collapsed[group.id] ?? index > 0)
          const id = navId + '-' + group.id
          return <div key={group.id}>
            <button type="button" aria-expanded={open} aria-controls={id} onClick={() => {
              if (active) setCollapsedActivePath(open ? pathname : null)
              const value = JSON.stringify({ ...collapsed, [group.id]: open })
              memoryPreferences.set(preferenceKey, value)
              try { window.localStorage.setItem(preferenceKey, value) } catch { /* Preferences remain available for this session. */ }
              window.dispatchEvent(new Event(preferenceEvent))
            }} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold tracking-wide text-slate-400 hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-400">
              {group.label}<ChevronDown size={14} aria-hidden="true" className={open ? '' : '-rotate-90'} />
            </button>
            <div id={id} hidden={!open} className="space-y-1">{group.items.map(renderItem)}</div>
          </div>
        })}
      </nav>
      <div className="relative shrink-0 border-t border-white/10 bg-black/10 p-3 backdrop-blur-xl">
        {canAccessPath(currentRole, '/support') && renderItem({ label: 'Mesa de ayuda', href: '/support', icon: LifeBuoy })}
        {!isPlatformAdmin && <Link
          href="/profile"
          aria-current={pathname === '/profile' ? 'page' : undefined}
          className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.055] p-3 shadow-sm shadow-slate-950/10 transition-colors duration-150 hover:border-white/20 hover:bg-white/[0.085]"
        >
          {profile?.avatar_url ? (
            <Image
              width={36}
              height={36}
              unoptimized
              src={profile.avatar_url}
              alt={displayName}
              className="h-9 w-9 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#0038BD] to-[#EF8E01] text-sm font-semibold text-white shadow-md">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">
              {displayName}
            </p>
            <p className="text-xs text-slate-400">
              {currentRole || 'Usuario'}
            </p>
          </div>
        </Link>}

        <button
          onClick={handleLogout}
          disabled={loggingOut}
          className="mt-3 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-sm font-medium text-slate-300 transition hover:border-white/10 hover:bg-white/[0.06] hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          {loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
        </button>
      </div>
    </aside>
  )
}
