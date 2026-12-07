'use client'

import type { InputHTMLAttributes, Ref } from 'react'
import { sanitizePhoneInput } from '@/src/lib/input-modes'

type PhoneInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode'> & {
  ref?: Ref<HTMLInputElement>
}

/**
 * Campo de teléfono: teclado telefónico en móvil y sin letras al escribir o pegar.
 * El padre recibe en `event.target.value` el valor ya depurado.
 */
export function PhoneInput({ onChange, autoComplete = 'tel', ref, ...props }: PhoneInputProps) {
  return <input
    {...props}
    ref={ref}
    type="tel"
    inputMode="tel"
    autoComplete={autoComplete}
    onChange={event => {
      const clean = sanitizePhoneInput(event.target.value)
      if (clean !== event.target.value) event.target.value = clean
      onChange?.(event)
    }}
  />
}
