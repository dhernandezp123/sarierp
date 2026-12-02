import { headers } from 'next/headers'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { createClient } from '@/src/lib/supabase/server'
import { profileMatchesAccessContext, readTenantHeaders } from '@/src/lib/tenant-context'
import { AiAssistantError, aiAssistantConfiguration, emptyAiUsage, parseChatTurns, runAiAssistant } from '@/src/lib/server/ai-assistant'
import type { ReadClient } from '@/src/lib/ai-assistant/query'

export const runtime = 'nodejs'
export const maxDuration = 120

type Profile = { id: string; tenant_id: string | null; rol: string; status: string; is_active: boolean; is_platform_admin: boolean }
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// Usuario interno, aprobado, activo y de la empresa del dominio actual.
async function requireSession() {
  const client = await createClient()
  const { data: { user }, error } = await client.auth.getUser()
  if (error || !user) return { response: json({ error: 'Inicia sesión para continuar.' }, 401) }
  const { data: profile, error: profileError } = await client.from('profiles')
    .select('id,tenant_id,rol,status,is_active,is_platform_admin').eq('id', user.id).maybeSingle<Profile>()
  if (profileError) return { response: json({ error: 'No se pudo validar tu acceso.' }, 503) }
  if (!profile?.tenant_id || profile.status !== 'Aprobado' || !profile.is_active || profile.is_platform_admin || profile.rol === 'Cliente'
    || !profileMatchesAccessContext(profile, readTenantHeaders(await headers()))) return { response: json({ error: 'No autorizado.' }, 403) }
  return { client, profile: profile as Profile & { tenant_id: string } }
}

async function readStatus(client: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await client.rpc('ai_assistant_my_status')
  if (error) return null
  return (Array.isArray(data) ? data[0] : data) as { has_access: boolean; is_admin: boolean; daily_limit: number; used_today: number } | null
}

export async function GET() {
  const session = await requireSession()
  if ('response' in session) return session.response
  const status = await readStatus(session.client)
  if (!status) return json({ error: 'No se pudo consultar tu acceso al asistente.' }, 503)
  const config = aiAssistantConfiguration()
  return json({ enabled: config.enabled, model: config.enabled ? config.model : null, hasAccess: status.has_access,
    isAdmin: status.is_admin, dailyLimit: status.daily_limit, usedToday: status.used_today })
}

export async function POST(request: Request) {
  const session = await requireSession()
  if ('response' in session) return session.response
  const config = aiAssistantConfiguration()
  if (!config.enabled) return json({ error: 'El asistente de IA no está habilitado.' }, 503)

  let turns
  try {
    const length = Number(request.headers.get('content-length') || 0)
    if (length > 120_000) return json({ error: 'La conversación es demasiado larga. Empieza una nueva.' }, 413)
    turns = parseChatTurns(await request.json())
  } catch (error) {
    return json({ error: error instanceof AiAssistantError ? error.message : 'Solicitud no válida.' }, 400)
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!serviceKey || !url) return json({ error: 'El asistente de IA no está disponible.' }, 503)
  const service = createServiceClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })

  // Valida acceso y límite diario en la base, de forma atómica, y reserva la pregunta.
  const { data: usageId, error: beginError } = await session.client.rpc('ai_assistant_begin', { p_model: config.model })
  if (beginError || typeof usageId !== 'string') {
    if (beginError?.code === '42501') return json({ error: 'No tienes acceso al asistente de IA.' }, 403)
    if (beginError?.hint === 'ai_daily_limit') return json({ error: 'Alcanzaste el límite diario de preguntas. Vuelve a intentarlo mañana.' }, 429)
    return json({ error: 'No se pudo iniciar la consulta. Intenta de nuevo.' }, 503)
  }

  const started = Date.now()
  let outcome: Awaited<ReturnType<typeof runAiAssistant>> | null = null
  let failure: AiAssistantError | null = null
  const usage = emptyAiUsage()
  try {
    outcome = await runAiAssistant({ client: session.client as unknown as ReadClient, tenantId: session.profile.tenant_id, turns, usage, signal: request.signal })
  } catch (error) {
    failure = error instanceof AiAssistantError ? error : new AiAssistantError('El asistente no pudo responder. Intenta de nuevo.', 502)
    if (!(error instanceof AiAssistantError)) console.error('ai_assistant_failed', { reason: error instanceof Error ? error.name : 'unknown' })
  }
  const { error: finishError } = await service.rpc('ai_assistant_finish', {
    p_tenant_id: session.profile.tenant_id, p_profile_id: session.profile.id,
    p_usage_id: usageId, p_status: outcome ? 'Respondida' : 'Error',
    p_input_tokens: usage.inputTokens, p_output_tokens: usage.outputTokens,
    p_cache_read_tokens: usage.cacheReadTokens, p_cache_write_tokens: usage.cacheWriteTokens,
    p_gateway_credits: usage.gatewayCredits, p_tool_calls: usage.toolCalls, p_duration_ms: Date.now() - started,
  })
  if (finishError) console.warn('ai_assistant_finish_failed', { code: finishError.code })
  console.info('ai_assistant', { model: config.model, ok: Boolean(outcome), duration_ms: Date.now() - started, tool_calls: usage.toolCalls,
    input_tokens: usage.inputTokens, output_tokens: usage.outputTokens })

  if (!outcome) return json({ error: failure!.message }, failure!.status)
  return json({ answer: outcome.answer, tables: outcome.tables })
}
