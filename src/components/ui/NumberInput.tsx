'use client'

import { useState, type InputHTMLAttributes, type Ref } from 'react'
import { numericInputModeForMin } from '@/src/lib/input-modes'

type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & {
  type?: 'number'
  value?: string | number | null
  ref?: Ref<HTMLInputElement>
}

/** Keep the text being edited while a numeric parent normalizes its value. */
export function NumberInput({ value, onChange, onBlur, onWheel, ref, ...props }: NumberInputProps) {
  const [draft, setDraft] = useState<{ text: string; source: string } | null>(null)
  const incoming = String(value ?? '')
  const matchesDraft = draft && (incoming === draft.source || incoming === draft.text
    || Number(incoming) === Number(draft.text))
  const display = draft && matchesDraft && !props.disabled && !props.readOnly ? draft.text : incoming

  return <input
    {...props}
    ref={ref}
    type="number"
    // Teclado decimal puro en móvil cuando el campo no admite negativos.
    inputMode={props.inputMode ?? numericInputModeForMin(props.min)}
    value={value === undefined ? undefined : display}
    onWheel={event => {
      // Release focus before the browser steps the number; keep page scrolling native.
      if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) {
        event.currentTarget.blur()
      }
      onWheel?.(event)
    }}
    onChange={event => {
      if (value !== undefined) setDraft({ text: event.target.value, source: incoming })
      onChange?.(event)
    }}
    onBlur={event => {
      setDraft(null)
      onBlur?.(event)
    }}
  />
}
