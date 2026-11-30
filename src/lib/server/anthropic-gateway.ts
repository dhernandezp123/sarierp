// Endpoints compatibles con la API de Anthropic que pueden recibir la API key del servidor.
// Compartido por el OCR de Finanzas y el asistente de IA.
export const ANTHROPIC_DEFAULT_ORIGIN = 'https://api.anthropic.com'
export const AI_STAR_ORIGIN = 'https://ai.starimg.ru'

/** Origen permitido para el valor configurado, o null si no está permitido (nunca enviar la key). */
export function allowedAnthropicOrigin(value = ANTHROPIC_DEFAULT_ORIGIN): string | null {
  try {
    const url = new URL(value)
    if ([ANTHROPIC_DEFAULT_ORIGIN, AI_STAR_ORIGIN].includes(url.origin)
      && ['/', '/v1', '/v1/'].includes(url.pathname) && !url.username && !url.password && !url.search && !url.hash) return url.origin
  } catch { /* Una configuración mal formada nunca recibe la API key. */ }
  return null
}

/** AI STAR autentica con Bearer; la API directa de Anthropic con x-api-key. */
export function anthropicHeaders(origin: string, apiKey: string) {
  return { ...(origin === AI_STAR_ORIGIN ? { Authorization: `Bearer ${apiKey}` } : { 'x-api-key': apiKey }),
    'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }
}
