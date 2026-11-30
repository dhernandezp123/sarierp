'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Sparkles } from 'lucide-react'
import { useUser } from '@/src/hooks/useUser'
import { supabase } from '@/src/lib/supabase/client'
import { PageSkeleton } from '@/src/components/ui/page-skeleton'
import { FormField } from '@/src/components/ui/form-field'
import { NumberInput } from '@/src/components/ui/NumberInput'
import { ToggleSwitch } from '@/src/components/ui/toggle-switch'
import { cardClass, fieldClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { formatDate } from '@/src/lib/format'

type Person = { id: string; nombre: string | null; apellido: string | null; rol: string }
type Access = { profile_id: string; granted_at: string }
type Usage = { profile_id: string; status: string; input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number; gateway_credits: number; created_at: string }
type Totals = { month: number; today: number; errors: number; tokens: number; credits: number }

const personName = (person?: Person) => person ? `${person.nombre || ''} ${person.apellido || ''}`.trim() || 'Sin nombre' : 'Usuario'
const integer = new Intl.NumberFormat('en-US')
const credits = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const hnDay = (value: Date | string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))

export default function AiAssistantSettingsPage() {
  const { profile, loading: userLoading } = useUser()
  const isAdmin = profile?.rol === 'Admin' && profile.status === 'Aprobado' && profile.is_active === true
  const tenantId = profile?.tenant_id || ''
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [people, setPeople] = useState<Person[]>([])
  const [access, setAccess] = useState<Access[]>([])
  const [usage, setUsage] = useState<Usage[]>([])
  const [limit, setLimit] = useState('40')
  const [savedLimit, setSavedLimit] = useState(40)
  const loadVersion = useRef(Symbol())

  const load = useCallback(async () => {
    const version = Symbol()
    loadVersion.current = version
    if (!isAdmin || !tenantId) { setLoading(false); return }
    setFailed(false)
    const today = hnDay(new Date())
    const monthStart = `${today.slice(0, 7)}-01T00:00:00-06:00`
    const [peopleResult, accessResult, settingsResult, usageResult] = await Promise.all([
      supabase.from('profiles').select('id,nombre,apellido,rol').eq('tenant_id', tenantId).eq('status', 'Aprobado').eq('is_active', true)
        .eq('is_platform_admin', false).neq('rol', 'Cliente').order('nombre'),
      supabase.from('ai_assistant_access').select('profile_id,granted_at').eq('tenant_id', tenantId),
      supabase.from('ai_assistant_settings').select('daily_question_limit').eq('tenant_id', tenantId).maybeSingle(),
      supabase.from('ai_assistant_usage').select('profile_id,status,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,gateway_credits,created_at')
        .eq('tenant_id', tenantId).gte('created_at', monthStart).order('created_at', { ascending: false }).limit(10000),
    ])
    if (version !== loadVersion.current) return
    if (peopleResult.error || accessResult.error || settingsResult.error || usageResult.error) {
      toast.error('No se pudo cargar la configuración del asistente')
      setFailed(true); setLoading(false); return
    }
    const currentLimit = settingsResult.data?.daily_question_limit ?? 40
    setPeople(peopleResult.data || [])
    setAccess(accessResult.data || [])
    setUsage((usageResult.data || []) as Usage[])
    setSavedLimit(currentLimit); setLimit(String(currentLimit))
    setLoading(false)
  }, [isAdmin, tenantId])

  useEffect(() => {
    const timer = setTimeout(() => { void load() }, 0)
    return () => { clearTimeout(timer); loadVersion.current = Symbol() }
  }, [load])

  const totals = useMemo(() => {
    const today = hnDay(new Date())
    const byUser = new Map<string, Totals>()
    for (const row of usage) {
      const t = byUser.get(row.profile_id) ?? { month: 0, today: 0, errors: 0, tokens: 0, credits: 0 }
      t.month += 1
      if (hnDay(row.created_at) === today) t.today += 1
      if (row.status === 'Error') t.errors += 1
      t.tokens += row.input_tokens + row.output_tokens + row.cache_read_tokens + row.cache_write_tokens
      t.credits += Number(row.gateway_credits) || 0
      byUser.set(row.profile_id, t)
    }
    return byUser
  }, [usage])
  const monthTotal = useMemo(() => [...totals.values()].reduce((sum, t) => ({ questions: sum.questions + t.month, credits: sum.credits + t.credits, tokens: sum.tokens + t.tokens }),
    { questions: 0, credits: 0, tokens: 0 }), [totals])
  const grantedAt = useMemo(() => new Map(access.map((row) => [row.profile_id, row.granted_at])), [access])

  async function toggle(person: Person) {
    if (busy) return
    const enabled = !grantedAt.has(person.id)
    setBusy(true)
    const { error } = await supabase.rpc('ai_assistant_set_access', { p_profile_id: person.id, p_enabled: enabled })
    setBusy(false)
    if (error) { toast.error(error.message); return }
    toast.success(enabled ? `${personName(person)} ya puede usar el asistente` : `Acceso retirado a ${personName(person)}`)
    void load()
  }

  const parsedLimit = Number(limit)
  const limitValid = Number.isInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 500
  async function saveLimit() {
    if (busy || !limitValid || parsedLimit === savedLimit) return
    setBusy(true)
    const { error } = await supabase.rpc('ai_assistant_set_daily_limit', { p_limit: parsedLimit })
    setBusy(false)
    if (error) { toast.error(error.message); return }
    toast.success('Límite diario actualizado')
    void load()
  }

  if (userLoading || loading) return <PageSkeleton />
  if (!isAdmin) return <p className="p-6">Solo un administrador activo puede configurar el asistente de IA.</p>
  if (failed) return <div className="p-6"><p>No se pudo cargar la configuración.</p><button type="button" className={secondaryButtonClass} onClick={() => void load()}>Reintentar</button></div>

  return <div className="mx-auto max-w-5xl space-y-6 p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Sparkles className="h-6 w-6 text-[#B3282D]" aria-hidden="true" />Asistente de IA</h1>
        <p className="mt-2 text-sm text-slate-500">Los administradores siempre tienen acceso. Activa aquí a Gerencia u otros usuarios internos que deban usarlo. Cada pregunta consume créditos del servicio de IA.</p>
      </div>
      <Link href="/asistente-ia" className={secondaryButtonClass}>Abrir asistente</Link>
    </div>

    <section className={cardClass}>
      <h2 className="mb-4 font-semibold">Límite y consumo</h2>
      <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,220px)_auto_1fr]">
        <FormField label="Preguntas por usuario al día" required hint={limitValid ? 'Entre 1 y 500. Se reinicia a medianoche (Honduras).' : 'Indica un número entero entre 1 y 500.'}>
          <NumberInput className={fieldClass} min={1} max={500} step={1} value={limit} disabled={busy}
            onChange={(event) => setLimit(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveLimit() }} />
        </FormField>
        <button type="button" className={primaryButtonClass} disabled={busy || !limitValid || parsedLimit === savedLimit} onClick={() => void saveLimit()}>Guardar</button>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-xs uppercase tracking-wide text-slate-500">Preguntas del mes</dt><dd className="mt-1 text-lg font-semibold">{integer.format(monthTotal.questions)}</dd></div>
          <div><dt className="text-xs uppercase tracking-wide text-slate-500">Tokens del mes</dt><dd className="mt-1 text-lg font-semibold">{integer.format(monthTotal.tokens)}</dd></div>
          <div><dt className="text-xs uppercase tracking-wide text-slate-500">Créditos AI STAR</dt><dd className="mt-1 text-lg font-semibold">{credits.format(monthTotal.credits)}</dd></div>
        </dl>
      </div>
    </section>

    <section className={cardClass}>
      <h2 className="mb-2 font-semibold">Usuarios</h2>
      <p className="mb-4 text-sm text-slate-500">El asistente solo ve los datos que el rol de cada usuario ya puede ver, siempre de esta empresa y sin Recursos Humanos.</p>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700">
          <th className="py-2 pr-4">Usuario</th><th className="py-2 pr-4">Acceso</th><th className="py-2 pr-4 text-right">Hoy</th>
          <th className="py-2 pr-4 text-right">Mes</th><th className="py-2 pr-4 text-right">Tokens</th><th className="py-2 text-right">Créditos</th></tr></thead>
        <tbody>{people.map((person) => {
          const t = totals.get(person.id)
          const granted = grantedAt.get(person.id)
          return <tr key={person.id} className="border-b border-slate-100 dark:border-slate-800">
            <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">{personName(person)}<p className="text-xs font-normal text-slate-500">{person.rol}</p></td>
            <td className="py-3 pr-4">{person.rol === 'Admin'
              ? <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Siempre (Admin)</span>
              : <div className="flex items-center gap-3"><ToggleSwitch checked={Boolean(granted)} disabled={busy}
                label={granted ? `Retirar acceso a ${personName(person)}` : `Dar acceso a ${personName(person)}`} onChange={() => void toggle(person)} />
                {granted && <span className="text-xs text-slate-500">Desde {formatDate(granted)}</span>}</div>}</td>
            <td className="py-3 pr-4 text-right tabular-nums">{t?.today ?? 0}</td>
            <td className="py-3 pr-4 text-right tabular-nums">{t?.month ?? 0}{t?.errors ? <span className="block text-xs text-amber-600">{t.errors} con error</span> : null}</td>
            <td className="py-3 pr-4 text-right tabular-nums">{integer.format(t?.tokens ?? 0)}</td>
            <td className="py-3 text-right tabular-nums">{credits.format(t?.credits ?? 0)}</td>
          </tr>
        })}</tbody>
      </table></div>
    </section>
  </div>
}
