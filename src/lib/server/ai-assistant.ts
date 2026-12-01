// AI-01: ciclo del asistente. Llama al gateway compatible con Anthropic y ejecuta las herramientas de
// lectura con el cliente Supabase de la sesión del usuario (RLS) y su tenant_id.
import { AI_STAR_ORIGIN, allowedAnthropicOrigin, anthropicHeaders } from './anthropic-gateway'
import { assistantTools, systemBlocks } from '@/src/lib/ai-assistant/prompt'
import { AiQueryError, describeTable, parseSelectRequest, parseSummaryRequest, runSelect, runSummary, type ReadClient } from '@/src/lib/ai-assistant/query'

export const AI_DEFAULT_MODEL = 'claude-haiku-4-5'
const MAX_TURNS = 6
// AI STAR cobra cada vuelta completa (también la caché): historial y resultados acotados.
const MAX_HISTORY_TURNS = 7
const TURN_TIMEOUT_MS = 45_000
const TOTAL_BUDGET_MS = 100_000
const MAX_TOOL_RESULT_CHARS = 12_000

export class AiAssistantError extends Error {
  constructor(message: string, readonly status = 502) { super(message) }
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

export function aiAssistantConfiguration() {
  // Key propia del asistente: nunca usa ANTHROPIC_API_KEY, que tiene los créditos asignados al OCR.
  const apiKey = (process.env.AI_ASSISTANT_API_KEY || '').trim()
  // Independiente del OCR: su propio endpoint (AI STAR por defecto) y su propia key.
  const configured = process.env.AI_ASSISTANT_BASE_URL?.trim() || AI_STAR_ORIGIN
  const origin = allowedAnthropicOrigin(configured)
  return {
    enabled: process.env.AI_ASSISTANT_ENABLED === 'true' && Boolean(apiKey) && Boolean(origin),
    apiKey, origin,
    model: process.env.AI_ASSISTANT_MODEL?.trim() || AI_DEFAULT_MODEL,
  }
}

/** Valida el historial que envía el navegador: solo texto, alternado, termina en pregunta. */
export function parseChatTurns(input: unknown): ChatTurn[] {
  const list = (input as { messages?: unknown })?.messages
  if (!Array.isArray(list) || !list.length || list.length > 20) throw new AiAssistantError('Envía entre 1 y 20 mensajes.', 400)
  const turns = list.map((item) => {
    const m = (item ?? {}) as Record<string, unknown>
    if ((m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') throw new AiAssistantError('Mensaje no válido.', 400)
    const content = m.content.trim()
    if (!content || content.length > (m.role === 'user' ? 2000 : 8000)) throw new AiAssistantError('Cada pregunta debe tener entre 1 y 2,000 caracteres.', 400)
    return { role: m.role, content } as ChatTurn
  })
  if (turns[0].role !== 'user' || turns[turns.length - 1].role !== 'user') throw new AiAssistantError('La conversación debe empezar y terminar con una pregunta.', 400)
  if (turns.some((turn, i) => i > 0 && turn.role === turns[i - 1].role)) throw new AiAssistantError('La conversación debe alternar preguntas y respuestas.', 400)
  return turns
}

type Block = { type: string; id?: string; name?: string; input?: unknown; text?: string }
type GatewayResponse = { content?: Block[]; stop_reason?: string; usage?: Record<string, unknown>; error?: { type?: string; code?: string; message?: string } }
export type AiUsage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; gatewayCredits: number; toolCalls: number }

const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

function addUsage(total: AiUsage, usage: Record<string, unknown> | undefined) {
  if (!usage) return
  total.inputTokens += num(usage.input_tokens)
  total.outputTokens += num(usage.output_tokens)
  total.cacheReadTokens += num(usage.cache_read_input_tokens)
  total.cacheWriteTokens += num(usage.cache_creation_input_tokens)
  total.gatewayCredits += num(usage.credit_usage)
}

async function callGateway(config: ReturnType<typeof aiAssistantConfiguration>, body: unknown, signal: AbortSignal): Promise<GatewayResponse> {
  let response: Response
  try {
    response = await fetch(`${config.origin}/v1/messages`, { method: 'POST', headers: anthropicHeaders(config.origin!, config.apiKey),
      body: JSON.stringify(body), signal, cache: 'no-store', redirect: 'error' })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AiAssistantError('El servicio de IA tardó demasiado en responder. Intenta de nuevo o con una pregunta más concreta.', 504)
    }
    throw new AiAssistantError('No se pudo conectar con el servicio de IA. Intenta de nuevo.', 502)
  }
  const payload = await response.json().catch(() => ({})) as GatewayResponse
  if (!response.ok) {
    const message = typeof payload.error?.message === 'string' ? payload.error.message : ''
    console.warn('ai_assistant_gateway_error', { status: response.status, type: payload.error?.type, code: payload.error?.code })
    if (payload.error?.code === 'credit_balance_exhausted' || /credit balance|billing/i.test(message)) {
      throw new AiAssistantError('El servicio de IA no tiene saldo disponible. Solicita al administrador agregar créditos en la cuenta de AI STAR.', 502)
    }
    if (response.status === 401 || response.status === 403) throw new AiAssistantError('La clave del servicio de IA no es válida. Solicita al administrador revisar la configuración.', 502)
    if (response.status === 404) throw new AiAssistantError('El modelo de IA configurado no está disponible. Solicita al administrador revisar la configuración.', 502)
    if (response.status === 429) throw new AiAssistantError('El servicio de IA está saturado. Intenta de nuevo en unos minutos.', 503)
    throw new AiAssistantError('El servicio de IA no pudo responder. Intenta de nuevo.', 502)
  }
  return payload
}

async function runTool(client: ReadClient, tenantId: string, block: Block) {
  try {
    const result = block.name === 'consultar_registros' ? await runSelect(client, tenantId, parseSelectRequest(block.input))
      : block.name === 'resumir_registros' ? await runSummary(client, tenantId, parseSummaryRequest(block.input))
        : block.name === 'ver_columnas' ? describeTable(block.input)
          : (() => { throw new AiQueryError(`Herramienta desconocida: ${block.name}`) })()
    let text = JSON.stringify(result)
    if (text.length > MAX_TOOL_RESULT_CHARS) text = `${text.slice(0, MAX_TOOL_RESULT_CHARS)}… [resultado recortado: pide menos columnas o filas]`
    return { type: 'tool_result', tool_use_id: block.id, content: text, table: (block.input as { tabla?: string })?.tabla }
  } catch (error) {
    // Solo los errores de validación/consulta se devuelven al modelo para que corrija; nada del servidor.
    const message = error instanceof AiQueryError ? error.message : 'La consulta no se pudo completar.'
    if (!(error instanceof AiQueryError)) console.warn('ai_assistant_tool_failed', { tool: block.name })
    return { type: 'tool_result', tool_use_id: block.id, content: message, is_error: true, table: undefined }
  }
}

export function hondurasToday(now = new Date()) {
  const date = new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now)
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return `${date} (${iso})`
}

export function emptyAiUsage(): AiUsage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, gatewayCredits: 0, toolCalls: 0 }
}

/** usage se acumula aunque la pregunta falle a mitad del ciclo, para registrar lo ya consumido. */
export async function runAiAssistant(options: { client: ReadClient; tenantId: string; turns: ChatTurn[]; usage?: AiUsage; signal?: AbortSignal }) {
  const config = aiAssistantConfiguration()
  if (!config.enabled || !config.origin) throw new AiAssistantError('El asistente de IA no está habilitado.', 503)
  const deadline = AbortSignal.timeout(TOTAL_BUDGET_MS)
  const usage = options.usage ?? emptyAiUsage()
  const tables = new Set<string>()
  const tools = assistantTools()
  const system = systemBlocks(hondurasToday())
  // Solo las últimas vueltas (número impar: empieza y termina en pregunta) para no reenviar todo el chat.
  const messages: { role: 'user' | 'assistant'; content: unknown }[] = options.turns.slice(-MAX_HISTORY_TURNS)
    .map((turn) => ({ role: turn.role, content: turn.content }))

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    const signals = [deadline, AbortSignal.timeout(TURN_TIMEOUT_MS), ...(options.signal ? [options.signal] : [])]
    const response = await callGateway(config, { model: config.model, max_tokens: 4096, system, tools, messages }, AbortSignal.any(signals))
    addUsage(usage, response.usage)
    const content = Array.isArray(response.content) ? response.content : []
    const text = content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim()

    if (response.stop_reason === 'tool_use') {
      const uses = content.filter((b) => b.type === 'tool_use')
      if (!uses.length) throw new AiAssistantError('El servicio de IA devolvió una respuesta incompleta. Intenta de nuevo.', 502)
      usage.toolCalls += uses.length
      const results = await Promise.all(uses.map((block) => runTool(options.client, options.tenantId, block)))
      results.forEach((r) => { if (r.table && !r.is_error) tables.add(r.table) })
      // tabla es solo para el registro local; el gateway recibe tool_result estándar.
      messages.push({ role: 'assistant', content }, { role: 'user', content: results.map((result) => ({ type: result.type, tool_use_id: result.tool_use_id, content: result.content, ...(result.is_error ? { is_error: true } : {}) })) })
      continue
    }
    if (response.stop_reason === 'refusal') return { answer: 'No puedo ayudar con esa solicitud.', usage, tables: [...tables], model: config.model }
    if (!text) throw new AiAssistantError('El servicio de IA no devolvió una respuesta. Intenta de nuevo.', 502)
    const note = response.stop_reason === 'max_tokens' ? '\n\n_(Respuesta recortada por longitud; pide un resumen más corto.)_' : ''
    return { answer: text + note, usage, tables: [...tables], model: config.model }
  }
  throw new AiAssistantError('La pregunta requirió demasiadas consultas. Intenta dividirla en preguntas más concretas.', 422)
}
