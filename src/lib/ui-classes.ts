/** Feedback al presionar: escala sutil para que el botón responda al instante.
 *  `transition` cubre color y escala; los deshabilitados no reaccionan. */
export const pressFeedbackClass =
  'transition duration-150 ease-out active:not-disabled:scale-[0.97]'

/** Anillo de foco único del ERP para controles que no son campos de texto
 *  (botones, pestañas, opciones, enlaces). Los campos usan su propio estilo
 *  azul (`fieldClass`). Solo aparece con teclado (`focus-visible`). */
export const focusRingClass =
  'outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:focus-visible:ring-blue-400'

export const fieldClass =
  'h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-950 dark:disabled:bg-slate-900 dark:disabled:text-slate-500'

export const cardClass =
  'rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700/60 dark:bg-[#0b1220]'

export const compactCardClass =
  'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700/60 dark:bg-[#0b1220]'

export const sectionTitleClass =
  'text-lg font-semibold text-slate-900 dark:text-white'

export const sectionDescriptionClass =
  'mt-1 text-sm text-slate-500 dark:text-slate-400'

export const primaryButtonClass =
  `rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 ${pressFeedbackClass} ${focusRingClass}`

export const secondaryButtonClass =
  `rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${pressFeedbackClass} ${focusRingClass}`

/** Acción rápida solo con ícono (descargar, imprimir, correo, tarea, más).
 *  Siempre con `title` y texto `sr-only`; solo para íconos que se entienden
 *  sin leer. La acción principal y las que mueven dinero llevan texto. */
export const iconActionButtonClass =
  `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-[#0b1220] dark:text-slate-200 dark:hover:bg-slate-800 ${pressFeedbackClass} ${focusRingClass}`

export const fieldClassSm =
  'h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-950 dark:disabled:bg-slate-900 dark:disabled:text-slate-500'

export const tableHeaderClass =
  'bg-slate-900 dark:bg-[#081120]'

export const filterSelectClass =
  'h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-blue-400 dark:focus:ring-blue-950'

/** Etiqueta de campo de formulario: arriba del control, como en Cotizaciones. */
export const fieldLabelClass =
  'text-xs font-medium text-slate-500 dark:text-slate-400'

/** Contenedor etiqueta + control: siempre apilados. */
export const fieldStackClass =
  'flex min-w-0 flex-col gap-1.5'

/** Título de sección dentro de una tarjeta de formulario. */
export const formSectionTitleClass =
  'text-sm font-semibold text-slate-900 dark:text-white'
