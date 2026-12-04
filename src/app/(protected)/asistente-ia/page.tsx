'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Bot, Loader2, RotateCcw, Send, Settings2, Sparkles } from 'lucide-react'
import { useUser } from '@/src/hooks/useUser'
import { PageSkeleton } from '@/src/components/ui/page-skeleton'
import { AssistantAnswer } from '@/src/components/ai/AssistantAnswer'
import { cardClass, primaryButtonClass, secondaryButtonClass } from '@/src/lib/ui-classes'
import { AI_TABLES } from '@/src/lib/ai-assistant/catalog-tables'

type Status = { enabled: boolean; model: string | null; hasAccess: boolean; isAdmin: boolean; dailyLimit: number; usedToday: number }
type Message = { role: 'user' | 'assistant'; content: string; tables?: string[] }

const MAX_QUESTION = 2000
const SUGGESTIONS = [
  '¿Cuántas cotizaciones ganamos este mes y por cuánto en total?',
  '¿Cuáles son los 5 clientes con más facturación este año?',
  '¿Qué facturas están vencidas y sin pagar?',
  '¿Qué embarques tienen ETA en los próximos 7 días?',
]
const tableLabel = (table: string) => `${AI_TABLES[table]?.area ?? 'Datos'} · ${table}`

export default function AssistantPage() {
  const { profile } = useUser()
  const storageKey = profile?.id ? `ai-assistant:${profile.id}` : ''
  const [status, setStatus] = useState<Status | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const controller = useRef<AbortController | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)

  const loadStatus = useCallback(async () => {
    setLoadFailed(false)
    try {
      const response = await fetch('/api/ai/chat', { cache: 'no-store' })
      if (!response.ok) throw new Error()
      setStatus(await response.json() as Status)
    } catch { setLoadFailed(true) }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadStatus()
      // La conversación vive solo en esta pestaña; las preguntas no se guardan en el servidor.
      if (storageKey) {
        try { setMessages(JSON.parse(sessionStorage.getItem(storageKey) || '[]') as Message[]) } catch { /* conversación inválida: empieza vacía */ }
      }
    }, 0)
    return () => { clearTimeout(timer); controller.current?.abort() }
  }, [loadStatus, storageKey])

  useEffect(() => {
    if (storageKey) sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)))
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, storageKey])

  useEffect(() => {
    if (!pending) return
    const started = Date.now()
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    return () => { clearInterval(timer); setElapsed(0) }
  }, [pending])

  async function ask(text: string) {
    const content = text.trim()
    if (!content || pending || content.length > MAX_QUESTION) return
    const history = [...messages, { role: 'user' as const, content }]
    setMessages(history)
    setQuestion('')
    setPending(true)
    const abort = new AbortController()
    controller.current = abort
    try {
      // Solo se envía el texto de las últimas vueltas; el servidor vuelve a consultar los datos.
      const recent = history.slice(-19)
      const turns = (recent[0]?.role === 'assistant' ? recent.slice(1) : recent).map(({ role, content: body }) => ({ role, content: body }))
      const response = await fetch('/api/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: turns }), signal: abort.signal })
      const body = await response.json().catch(() => ({})) as { answer?: string; tables?: string[]; error?: string }
      if (!response.ok || !body.answer) throw new Error(body.error || 'El asistente no pudo responder. Intenta de nuevo.')
      setMessages([...history, { role: 'assistant', content: body.answer, tables: body.tables }])
      setStatus((current) => current ? { ...current, usedToday: current.usedToday + 1 } : current)
    } catch (error) {
      if (abort.signal.aborted) return
      // La pregunta vuelve al campo para reintentar; la conversación queda como antes.
      setMessages(messages)
      setQuestion(content)
      toast.error(error instanceof Error ? error.message : 'El asistente no pudo responder.')
      void loadStatus()
    } finally {
      if (controller.current === abort) controller.current = null
      setPending(false)
    }
  }

  function reset() {
    controller.current?.abort()
    setMessages([])
    setPending(false)
  }

  if (loadFailed) return <div className="mx-auto max-w-4xl p-6"><section className={cardClass}>
    <p>No se pudo consultar el estado del asistente.</p>
    <button type="button" className={`${secondaryButtonClass} mt-4`} onClick={() => void loadStatus()}>Reintentar</button>
  </section></div>
  if (!status) return <PageSkeleton />
  if (!status.enabled || !status.hasAccess) return <div className="mx-auto max-w-4xl p-6"><section className={cardClass}>
    <h1 className="text-xl font-semibold">Asistente de IA</h1>
    <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{!status.enabled
      ? 'El asistente de IA no está habilitado para tu empresa.'
      : 'No tienes acceso al asistente de IA. Solicítalo a un administrador de tu empresa.'}</p>
  </section></div>

  const remaining = Math.max(status.dailyLimit - status.usedToday, 0)
  return <div className="mx-auto flex h-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Sparkles className="h-6 w-6 text-[#B3282D]" aria-hidden="true" />Asistente de IA</h1>
        <p className="mt-1 text-sm text-slate-500">Pregunta sobre cotizaciones, clientes, operaciones, facturación, compras y contabilidad de tu empresa. Solo lee datos; no modifica nada.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300" aria-live="polite">
          Hoy: {status.usedToday} de {status.dailyLimit} preguntas
        </span>
        {status.isAdmin && <Link href="/settings/ia" className={`${secondaryButtonClass} inline-flex items-center gap-2`}><Settings2 size={16} aria-hidden="true" />Accesos y consumo</Link>}
        {messages.length > 0 && <button type="button" className={`${secondaryButtonClass} inline-flex items-center gap-2`} onClick={reset}>
          <RotateCcw size={16} aria-hidden="true" />Nueva conversación</button>}
      </div>
    </div>

    <section className={`${cardClass} min-h-[320px] flex-1 overflow-y-auto`} aria-label="Conversación" aria-busy={pending}>
      {!messages.length ? <div className="flex h-full flex-col items-center justify-center gap-4 py-8 text-center">
        <Bot className="h-10 w-10 text-slate-400" aria-hidden="true" />
        <p className="max-w-md text-sm text-slate-500">Escribe una pregunta o elige un ejemplo. Las respuestas se basan en los datos que tu usuario puede ver; no incluyen Recursos Humanos.</p>
        <div className="grid w-full max-w-2xl gap-2 sm:grid-cols-2">
          {SUGGESTIONS.map((suggestion) => <button key={suggestion} type="button" disabled={pending || !remaining}
            className="rounded-xl border border-slate-200 px-4 py-3 text-left text-sm text-slate-700 transition-colors hover:border-[#B3282D] hover:bg-rose-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-rose-950/30"
            onClick={() => void ask(suggestion)}>{suggestion}</button>)}
        </div>
      </div> : <ol className="space-y-5">
        {messages.map((message, i) => <li key={i} className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
          {message.role === 'user'
            ? <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#B3282D] px-4 py-2.5 text-sm text-white">{message.content}</p>
            : <div className="max-w-full rounded-2xl rounded-bl-md bg-slate-50 px-4 py-3 text-slate-800 dark:bg-slate-800/60 dark:text-slate-100 sm:max-w-[92%]">
              <AssistantAnswer text={message.content} />
              {!!message.tables?.length && <p className="mt-3 text-xs text-slate-500">Consultó: {message.tables.map(tableLabel).join(', ')}</p>}
            </div>}
        </li>)}
        {pending && <li className="flex items-center gap-2 text-sm text-slate-500" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Consultando datos{elapsed >= 3 ? ` · ${elapsed} s` : '…'}
        </li>}
      </ol>}
      <div ref={endRef} />
    </section>

    <form className={`${cardClass} !p-3 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-blue-500 dark:has-[textarea:focus-visible]:ring-blue-400`} onSubmit={(event) => { event.preventDefault(); void ask(question) }}>
      <label htmlFor="ai-question" className="sr-only">Pregunta para el asistente</label>
      <textarea id="ai-question" rows={2} maxLength={MAX_QUESTION} value={question} disabled={pending || !remaining}
        placeholder={remaining ? 'Ej.: ¿Cuánto facturamos a Distribuidora ABC en noviembre?' : 'Alcanzaste el límite de preguntas de hoy.'}
        className="w-full resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-slate-400 disabled:opacity-60"
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(question) } }} />
      <div className="mt-2 flex items-center justify-between gap-3 px-2">
        <span className="text-xs text-slate-400">Enter para enviar · Shift+Enter para nueva línea · {question.length}/{MAX_QUESTION}</span>
        <button type="submit" className={`${primaryButtonClass} inline-flex items-center gap-2`} disabled={pending || !question.trim() || !remaining}>
          {pending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}Enviar
        </button>
      </div>
    </form>
  </div>
}
