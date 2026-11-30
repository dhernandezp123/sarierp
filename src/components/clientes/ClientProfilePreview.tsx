'use client'

import { useEffect, useState } from 'react'
import { Contact, LoaderCircle } from 'lucide-react'
import { useUser } from '@/src/hooks/useUser'
import { supabase } from '@/src/lib/supabase/client'
import { formatDate, formatMoney } from '@/src/lib/format'
import { Button } from '@/src/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/src/components/ui/dialog'

type ClientSummary = {
  id: string
  codigo_cliente: string | null
  nombre: string | null
  contacto: string | null
  contacto_2: string | null
  telefono: string | null
  telefono_2: string | null
  email_1: string | null
  email_2: string | null
  email_3: string | null
  nit: string | null
  direccion: string | null
  ciudad: string | null
  departamento_estado: string | null
  pais: string | null
  observaciones: string | null
  notas_tarifas: string | null
  condicion_pago: string | null
  dias_credito: number | null
  origen_frecuente: string | null
  asegura_carga: boolean | null
  seguro_porcentaje: number | null
  preferred_miami_rate_destination: string | null
}

type ClientNote = { id: string; note: string; created_at: string }
type ClientRate = {
  id: string; rate_label: string; unit: string | null; amount: number
  currency: string; miami_rate_destination: string | null; notes: string | null
  valid_from: string | null; valid_to: string | null
}

function Detail({ label, value }: { label: string; value: string | number | null | undefined }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value ?? 'Sin registrar'}</dd></div>
}

function ProfileContent({ clientId, tenantId }: { clientId: string; tenantId: string }) {
  const [result, setResult] = useState<{
    client: ClientSummary; notes: ClientNote[]; rates: ClientRate[]; notesError: boolean; ratesError: boolean
  } | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [client, notes, rates] = await Promise.all([
          supabase.from('clientes')
            .select('id,codigo_cliente,nombre,contacto,contacto_2,telefono,telefono_2,email_1,email_2,email_3,nit,direccion,ciudad,departamento_estado,pais,observaciones,notas_tarifas,condicion_pago,dias_credito,origen_frecuente,asegura_carga,seguro_porcentaje,preferred_miami_rate_destination')
            .eq('tenant_id', tenantId).eq('id', clientId).is('deleted_at', null).single(),
          supabase.from('client_notes').select('id,note,created_at')
            .eq('tenant_id', tenantId).eq('cliente_id', clientId).order('created_at', { ascending: false }).limit(20),
          supabase.from('client_rates').select('id,rate_label,unit,amount,currency,miami_rate_destination,notes,valid_from,valid_to')
            .eq('tenant_id', tenantId).eq('cliente_id', clientId).eq('is_active', true).order('rate_label'),
        ])
        if (!active) return
        if (client.error || !client.data) { setError(true); return }
        setResult({ client: client.data as ClientSummary, notes: notes.data || [], rates: rates.data || [], notesError: !!notes.error, ratesError: !!rates.error })
      } catch {
        if (active) setError(true)
      }
    }
    void load()
    return () => { active = false }
  }, [clientId, tenantId, attempt])

  function retry() { setResult(null); setError(false); setAttempt(value => value + 1) }

  if (error) return <div role="alert" className="space-y-3"><p>No se pudo consultar el perfil. Comprueba tu conexión y tus permisos.</p><Button type="button" variant="outline" onClick={retry}>Reintentar</Button></div>
  if (!result) return <p role="status" className="flex items-center gap-2 py-6"><LoaderCircle className="size-4 animate-spin" />Cargando perfil…</p>
  const { client, notes, rates, notesError, ratesError } = result
  // Solo se filtra esta consulta visual; las tarifas y los calculos conservan el cero.
  const visibleRates = rates.filter(rate => Number(rate.amount) !== 0)

  return <div className="space-y-5">
    <div><h3 className="font-semibold">{client.nombre}</h3><p className="text-xs text-slate-500">{client.codigo_cliente || 'Sin código'} · {client.nit || 'Sin RTN / NIT'}</p></div>
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900 dark:bg-blue-950/20">
      <h3 className="font-semibold">Observaciones y condiciones del cliente</h3>
      <dl className="space-y-3"><Detail label="Observaciones generales" value={client.observaciones || 'Sin observaciones registradas'} /><Detail label="Notas de tarifas" value={client.notas_tarifas || 'Sin notas de tarifas registradas'} /></dl>
      <p className="text-xs text-slate-500">Confirma aquí las instrucciones de entrega y agrega a la cotización los servicios que correspondan.</p>
    </section>
    <section className="space-y-3"><h3 className="font-semibold">Notas recientes del cliente (hasta 20)</h3>
      {notesError ? <p role="alert">No se pudieron consultar las notas con tu acceso actual. <Button type="button" variant="link" onClick={retry}>Reintentar</Button></p> : notes.length === 0 ? <p>Sin notas visibles.</p> :
        <ul className="space-y-3">{notes.map(note => <li key={note.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="whitespace-pre-wrap break-words">{note.note}</p><p className="mt-1 text-xs text-slate-500">{formatDate(note.created_at)}</p></li>)}</ul>}
    </section>
    <section className="space-y-3"><h3 className="font-semibold">Contacto y ubicación</h3><dl className="grid gap-4 sm:grid-cols-2">
      <Detail label="Contacto principal" value={client.contacto} /><Detail label="Contacto adicional" value={client.contacto_2} />
      <Detail label="Teléfonos" value={[client.telefono, client.telefono_2].filter(Boolean).join(' / ') || null} />
      <Detail label="Correos" value={[client.email_1, client.email_2, client.email_3].filter(Boolean).join('\n') || null} />
      <Detail label="Dirección" value={client.direccion} /><Detail label="Ciudad / departamento / país" value={[client.ciudad, client.departamento_estado, client.pais].filter(Boolean).join(', ') || null} />
    </dl></section>
    <section className="space-y-3"><h3 className="font-semibold">Condiciones comerciales</h3><dl className="grid gap-4 sm:grid-cols-2">
      <Detail label="Condición de pago" value={client.condicion_pago} /><Detail label="Días de crédito" value={client.dias_credito} />
      <Detail label="Origen frecuente" value={client.origen_frecuente} /><Detail label="Destino tarifario Miami preferido" value={client.preferred_miami_rate_destination} />
      <Detail label="Asegura carga" value={client.asegura_carga == null ? null : client.asegura_carga ? 'Sí' : 'No'} /><Detail label="Porcentaje de seguro" value={client.seguro_porcentaje == null ? null : `${client.seguro_porcentaje}%`} />
    </dl></section>
    <section className="space-y-3"><h3 className="font-semibold">Tarifas activas con importe</h3>
      <p className="text-xs text-slate-500">Se omiten las tarifas en cero. Cada tarifa indica su destino y vigencia; confirma los cargos de esta cotización.</p>
      {ratesError ? <p role="alert">No se pudieron consultar las tarifas con tu acceso actual. <Button type="button" variant="link" onClick={retry}>Reintentar</Button></p> : visibleRates.length === 0 ? <p>Sin tarifas activas con importe distinto de cero.</p> :
        <ul className="divide-y rounded-xl border border-slate-200 px-3 dark:border-slate-700">{visibleRates.map(rate => <li key={rate.id} className="space-y-1 py-3">
          <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{rate.rate_label}</span><span>{formatMoney(Number(rate.amount), rate.currency || 'USD')}{rate.unit ? ` / ${rate.unit}` : ''}</span></div>
          <p className="text-xs text-slate-500">{rate.miami_rate_destination || 'Global'} · Vigencia: {formatDate(rate.valid_from, 'Sin inicio')} — {formatDate(rate.valid_to, 'Sin vencimiento')}</p>
          {rate.notes && <p className="whitespace-pre-wrap break-words text-sm">{rate.notes}</p>}
        </li>)}</ul>}
    </section>
  </div>
}

/** Consulta sin navegacion ni escrituras: el borrador de cotizacion permanece montado. */
export function ClientProfilePreview({ clientId }: { clientId: string }) {
  const { profile } = useUser()
  const [open, setOpen] = useState(false)
  const allowed = !!clientId && !!profile?.tenant_id && profile.status === 'Aprobado' && profile.is_active
  const context = `${clientId}:${profile?.id}:${profile?.tenant_id}`
  return <Dialog open={open && allowed} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className="w-fit" disabled={!allowed}><Contact />Ver perfil</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader className="pr-8"><DialogTitle>Perfil del cliente</DialogTitle><DialogDescription>Consulta los datos del cliente seleccionado sin salir de la cotización.</DialogDescription></DialogHeader>
      {open && allowed && <ProfileContent key={context} clientId={clientId} tenantId={profile!.tenant_id!} />}
    </DialogContent>
  </Dialog>
}
