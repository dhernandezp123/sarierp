'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Mail, Pencil } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/src/components/ui/dialog'
import { FormField } from '@/src/components/ui/form-field'
import { fieldClass, fieldLabelClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { supabase } from '@/src/lib/supabase/client'
import { fetchEmailTemplate } from '@/src/lib/email-templates'
import {
  AGENT_RATE_REQUEST_TEMPLATE_KEYS,
  buildAgentRateRequest,
  buildAgentRateRequestMailto,
  type RateRequestCargo,
  type RateRequestContainer,
  type RateRequestLanguage,
  type RateRequestQuotation,
  type RateRequestSignature,
} from '@/src/lib/agent-rate-request'

export type RateRequestAgent = {
  id: string
  name?: string | null
  email?: string | null
  country?: string | null
  city?: string | null
}

type Draft = { subject: string; body: string }

// Algunos clientes de correo truncan enlaces mailto largos.
const MAILTO_SAFE_LENGTH = 2000

const normalize = (value?: string | null) =>
  String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export function AgentRateRequest({ quotation, containers, cargo, agents, signature, ownEmail, canEditTemplates, disabled }: {
  quotation: RateRequestQuotation
  containers: RateRequestContainer[]
  cargo: RateRequestCargo[]
  agents: RateRequestAgent[]
  signature: RateRequestSignature
  ownEmail?: string | null
  canEditTemplates: boolean
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [language, setLanguage] = useState<RateRequestLanguage>('es')
  const [drafts, setDrafts] = useState<Record<RateRequestLanguage, Draft> | null>(null)
  const [agentSearch, setAgentSearch] = useState('')
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const draft = drafts?.[language]

  // El agente del exterior está en origen en importaciones y en destino en exportaciones.
  const agentLocation = normalize(
    String(quotation.trade_direction) === 'export'
      ? `${quotation.destino || ''} ${quotation.puerto_destino || ''}`
      : `${quotation.origen || ''} ${quotation.puerto_origen || ''}`
  )
  const visibleAgents = useMemo(() => {
    const term = normalize(agentSearch)
    const isSuggested = (agent: RateRequestAgent) =>
      [agent.country, agent.city].some(place => normalize(place) && agentLocation.includes(normalize(place)))
    return agents
      .filter(agent => !term || [agent.name, agent.country, agent.city, agent.email].some(v => normalize(v).includes(term)))
      .map(agent => ({ agent, suggested: isSuggested(agent) }))
      .sort((a, b) => Number(b.suggested) - Number(a.suggested) || String(a.agent.name || '').localeCompare(String(b.agent.name || ''), 'es'))
  }, [agents, agentSearch, agentLocation])

  const selectedEmails = agents
    .filter(agent => selectedAgentIds.includes(agent.id) && agent.email)
    .map(agent => String(agent.email))

  const mailto = draft ? buildAgentRateRequestMailto(selectedEmails, ownEmail, draft.subject, draft.body) : ''

  const start = async () => {
    setPreparing(true)
    try {
      const [es, en] = await Promise.all([
        fetchEmailTemplate(supabase, AGENT_RATE_REQUEST_TEMPLATE_KEYS.es),
        fetchEmailTemplate(supabase, AGENT_RATE_REQUEST_TEMPLATE_KEYS.en),
      ])
      setDrafts({
        es: buildAgentRateRequest(es, quotation, containers, cargo, 'es', signature),
        en: buildAgentRateRequest(en, quotation, containers, cargo, 'en', signature),
      })
      setSelectedAgentIds([])
      setAgentSearch('')
      setOpen(true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar la solicitud.')
    } finally {
      setPreparing(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Texto copiado')
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto y cópialo manualmente.')
    }
  }

  const updateDraft = (field: keyof Draft, value: string) =>
    setDrafts(current => current && ({ ...current, [language]: { ...current[language], [field]: value } }))

  const toggleAgent = (id: string, checked: boolean) =>
    setSelectedAgentIds(current => checked ? [...current, id] : current.filter(value => value !== id))

  const recipientHint = selectedEmails.length === 0
    ? 'Sin agentes seleccionados: el correo se abre sin destinatario.'
    : selectedEmails.length === 1
      ? `Para: ${selectedEmails[0]}`
      : `Para: ${ownEmail || '(tu correo)'} · CCO: ${selectedEmails.length} agentes, que no se ven entre sí.`

  return <>
    <button type="button" className={secondaryButtonClass} disabled={disabled || preparing} onClick={() => void start()}>
      {preparing ? 'Preparando…' : 'Solicitar tarifas'}
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-8">
            <DialogTitle>Solicitud de tarifas a agentes</DialogTitle>
            {canEditTemplates && (
              <Link
                href={`/settings/email-templates?template=${encodeURIComponent(AGENT_RATE_REQUEST_TEMPLATE_KEYS[language])}`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar plantilla
              </Link>
            )}
          </div>
          <DialogDescription>
            El texto sale de la plantilla de correo y de la cotización. El alcance y las direcciones dependen del Incoterm y de la operación. Completa los datos marcados como “Por confirmar” antes de enviar; los cambios aquí solo afectan este borrador.
          </DialogDescription>
        </DialogHeader>
        <FormField label="Idioma" className="max-w-48">
          <select className={fieldClass} value={language} onChange={e => setLanguage(e.target.value as RateRequestLanguage)}>
            <option value="es">Español</option><option value="en">English</option>
          </select>
        </FormField>
        {draft && <>
          <FormField label="Asunto">
            <input className={fieldClass} value={draft.subject} onChange={e => updateDraft('subject', e.target.value)} />
          </FormField>
          <FormField label="Cuerpo del correo">
            <textarea className={`${fieldClass} min-h-80 resize-y font-mono text-xs leading-relaxed`} rows={18} value={draft.body} onChange={e => updateDraft('body', e.target.value)} />
          </FormField>
          <fieldset className="space-y-2">
            <legend className={fieldLabelClass}>Agentes</legend>
            <input
              className={fieldClass}
              aria-label="Buscar agente"
              placeholder="Buscar por nombre, país, ciudad o correo"
              value={agentSearch}
              onChange={e => setAgentSearch(e.target.value)}
            />
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
              {visibleAgents.length === 0 && <p className="p-2 text-xs text-slate-500 dark:text-slate-400">No hay agentes que coincidan.</p>}
              {visibleAgents.map(({ agent, suggested }) => (
                <label key={agent.id} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${agent.email ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800' : 'opacity-60'}`}>
                  <input
                    type="checkbox"
                    className="mt-1"
                    disabled={!agent.email}
                    checked={selectedAgentIds.includes(agent.id)}
                    onChange={e => toggleAgent(agent.id, e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="font-medium text-slate-800 dark:text-slate-100">{agent.name || 'Agente sin nombre'}</span>
                    {suggested && <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">Sugerido</span>}
                    <span className="block break-all text-xs text-slate-500 dark:text-slate-400">
                      {[agent.city, agent.country].filter(Boolean).join(', ') || 'Sin ubicación'} · {agent.email || 'Sin correo registrado'}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{recipientHint}</p>
          </fieldset>
          {mailto.length > MAILTO_SAFE_LENGTH && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              El mensaje es largo: si tu correo lo abre incompleto, usa “Copiar cuerpo” y pégalo.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <a href={mailto} className={`${primaryButtonClass} inline-flex items-center gap-2`}>
              <Mail className="h-4 w-4" />
              Abrir en correo
            </a>
            <button type="button" className={secondaryButtonClass} onClick={() => copy(draft.subject)}>Copiar asunto</button>
            <button type="button" className={secondaryButtonClass} onClick={() => copy(draft.body)}>Copiar cuerpo</button>
            <button type="button" className={secondaryButtonClass} onClick={() => copy(`${draft.subject}\n\n${draft.body}`)}>Copiar todo</button>
          </div>
        </>}
      </DialogContent>
    </Dialog>
  </>
}
