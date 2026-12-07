'use client'

import { FormField } from '@/src/components/ui/form-field'
import { fieldClass } from '@/src/lib/ui-classes'
import {
  IMO_CLASSES,
  PACKING_GROUPS,
  normalizeUnNumbers,
  type CargoConditionsForm,
  type TriState,
} from '@/src/lib/cargo-conditions'

const invalidClass = 'border-red-400 dark:border-red-500 ring-1 ring-red-300 dark:ring-red-700'
const noIssue = () => ''

/**
 * Fecha de carga lista y mercancía peligrosa. Lo que quede vacío se pide al
 * agente como "Por confirmar". "Apilable" se captura por línea de carga.
 */
export function CargoConditionsFields({
  value,
  onChange,
  issueClass = noIssue,
  sendsToPricing = false,
}: {
  value: CargoConditionsForm
  onChange: (patch: Partial<CargoConditionsForm>) => void
  /** Clase de error por campo (mismo contrato que reqClass del formulario). */
  issueClass?: (field: string) => string
  /** Marca como obligatorios los datos que se exigen al enviar a Pricing. */
  sendsToPricing?: boolean
}) {
  const invalid = issueClass
  const isDangerous = value.dangerous_goods === 'yes'
  const unPreview = isDangerous ? normalizeUnNumbers(value.dg_un_numbers) : null

  return (
    <div className="col-span-full space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Condiciones de la carga</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Pricing las incluye en la solicitud de tarifas a agentes. Lo que quede vacío se solicita como “Por confirmar”.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label="Fecha de carga lista" hint="Opcional">
          <input
            type="date"
            name="cargo_ready_date"
            value={value.cargo_ready_date}
            onChange={(e) => onChange({ cargo_ready_date: e.target.value })}
            className={fieldClass}
          />
        </FormField>

        <FormField label="Carga peligrosa (IMO)" required={sendsToPricing}>
          <select
            name="dangerous_goods"
            data-field="dangerous_goods"
            value={value.dangerous_goods}
            onChange={(e) => {
              const next = e.target.value as TriState
              onChange(next === 'yes'
                ? { dangerous_goods: next }
                : { dangerous_goods: next, dg_un_numbers: '', dg_imo_class: '', dg_packing_group: '' })
            }}
            className={`${fieldClass} ${invalid('dangerous_goods')}`}
          >
            <option value="">Por confirmar</option>
            <option value="no">No</option>
            <option value="yes">Sí, es carga peligrosa</option>
          </select>
        </FormField>

        {isDangerous && (
          <>
            <FormField
              label="Número(s) UN"
              required={sendsToPricing}
              hint={unPreview?.error || (unPreview?.value ? `Se guardará como ${unPreview.value}` : 'Ej. UN1263; UN1993')}
            >
              <input
                name="dg_un_numbers"
                value={value.dg_un_numbers}
                placeholder="UN1263"
                onChange={(e) => onChange({ dg_un_numbers: e.target.value })}
                className={`${fieldClass} ${invalid('dg_un_numbers') || (unPreview?.error ? invalidClass : '')}`}
              />
            </FormField>

            <FormField label="Clase IMO" required={sendsToPricing}>
              <select
                name="dg_imo_class"
                value={value.dg_imo_class}
                onChange={(e) => onChange({ dg_imo_class: e.target.value })}
                className={`${fieldClass} ${invalid('dg_imo_class')}`}
              >
                <option value="">Seleccionar</option>
                {IMO_CLASSES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </FormField>

            <FormField label="Grupo de embalaje" hint="Opcional; algunas clases no lo usan">
              <select
                name="dg_packing_group"
                value={value.dg_packing_group}
                onChange={(e) => onChange({ dg_packing_group: e.target.value })}
                className={fieldClass}
              >
                <option value="">No aplica / por confirmar</option>
                {PACKING_GROUPS.map((group) => (
                  <option key={group} value={group}>{group}</option>
                ))}
              </select>
            </FormField>

            <p className="col-span-full text-xs text-amber-700 dark:text-amber-300">
              Pricing debe confirmar con el agente que la naviera acepta la carga y agregar los cargos IMO que apliquen. Solicita al cliente la hoja de seguridad (MSDS).
            </p>
          </>
        )}
      </div>
    </div>
  )
}
