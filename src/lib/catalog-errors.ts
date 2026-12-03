// Mensajes en español para errores de Supabase/Postgres en los catálogos maestros.
// Evita mostrar textos técnicos en inglés como "duplicate key value violates unique constraint".

export type DbError = { code?: string | null; message?: string | null } | null | undefined

export function catalogErrorMessage(error: DbError, options: { duplicate?: string; fallback?: string } = {}): string {
  const fallback = options.fallback ?? 'No se pudo guardar el cambio. Intenta nuevamente.'
  if (!error) return fallback
  const message = error.message ?? ''
  if (error.code === '23505') return options.duplicate ?? 'Ya existe un registro con esos datos.'
  if (error.code === '42501' || /row-level security|permission denied/i.test(message)) return 'No tienes permiso para modificar este catálogo.'
  if (error.code === 'PGRST116') return 'No se encontró el registro o no tienes permiso para modificarlo.'
  if (error.code === '23503') return 'El registro está relacionado con otros datos y no se puede guardar así.'
  // Las excepciones propias (raise exception) ya vienen redactadas en español.
  if (error.code === 'P0001' && message) return message
  return fallback
}

/** Orden de catálogo: vacío o inválido usa 100; 0 es un valor válido. */
export function parseSortOrder(value: string | number | null | undefined): number {
  const text = String(value ?? '').trim()
  if (!text) return 100
  const parsed = Math.trunc(Number(text))
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 100
}
