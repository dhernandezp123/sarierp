'use client'

import type { FormIssue } from '@/src/lib/quotation-form'

export function focusQuotationField(field: string) {
  const key = CSS.escape(field)
  const target = document.querySelector<HTMLElement>(`[data-field="${key}"], [name="${key}"]`)
  if (!target) return
  const control = target.matches('input, select, textarea, button') ? target
    : target.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])')
      ?? target.querySelector<HTMLElement>('button:not([disabled])')
  target.scrollIntoView({ block: 'center' })
  if (control && !control.matches(':disabled')) control.focus({ preventScroll: true })
  else {
    const group = target.closest<HTMLElement>('label, section') ?? target
    group.tabIndex = -1
    group.focus({ preventScroll: true })
  }
}

export function QuotationValidationSummary({ issues, action }: { issues: FormIssue[]; action: string }) {
  if (!issues.length) return null
  return (
    <section id="quotation-validation" tabIndex={-1} aria-labelledby="quotation-validation-title"
      className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
      <h2 id="quotation-validation-title" aria-live="polite" className="font-semibold">
        {issues.length === 1 ? '1 dato por revisar' : issues.length + ' datos por revisar'} para {action}
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {issues.map(({ field, message }) => (
          <li key={field + ':' + message}>
            <button type="button" className="rounded py-1 text-left underline underline-offset-2 focus-visible:outline-2" onClick={() => focusQuotationField(field)}>
              {message}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
