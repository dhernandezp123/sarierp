/**
 * Caracteres válidos al escribir un teléfono: dígitos y los separadores
 * habituales (+504 2553-0000, +1 (305) 000-0000, 2553-0000 / 2553-0001).
 * Todo lo demás (letras, símbolos) se descarta al escribir o pegar.
 */
const DISALLOWED_PHONE_CHARS = /[^0-9+\-(). /]/g

export function sanitizePhoneInput(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ').replace(DISALLOWED_PHONE_CHARS, '')
}

/** Teclado móvil para un campo numérico: decimal puro si no admite negativos. */
export function numericInputModeForMin(min: unknown): 'decimal' | undefined {
  if (min === undefined || min === null || min === '') return undefined
  const parsed = Number(min)
  return Number.isFinite(parsed) && parsed >= 0 ? 'decimal' : undefined
}
