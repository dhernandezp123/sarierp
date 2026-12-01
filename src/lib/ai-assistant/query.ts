// AI-01: consultas de solo lectura que el asistente pide como herramientas.
// Defensa en capas: (1) solo tablas y columnas del catálogo, (2) filtro explícito tenant_id del usuario
// en cada consulta, (3) el cliente Supabase es el de la sesión del usuario, así RLS también aplica.
import { AI_TABLE_COLUMNS } from './catalog-columns'

export type ColumnType = 'texto' | 'numero' | 'fecha' | 'fecha_hora' | 'booleano' | 'id'
export type FilterOp = 'igual' | 'distinto' | 'mayor' | 'mayor_igual' | 'menor' | 'menor_igual' | 'contiene' | 'en_lista' | 'vacio' | 'no_vacio'
export type Filter = { columna: string; operador: FilterOp; valor?: unknown }
export type Period = 'dia' | 'mes' | 'anio'
export type Metric = { operacion: 'contar' | 'sumar' | 'promedio' | 'minimo' | 'maximo'; columna?: string }

export type SelectRequest = { tabla: string; columnas: string[]; filtros: Filter[]; orden?: { columna: string; descendente: boolean }; limite: number }
export type SummaryRequest = { tabla: string; filtros: Filter[]; agrupar_por: { columna: string; periodo?: Period }[]; metricas: Metric[]; limite: number }

export class AiQueryError extends Error {}

export const MAX_ROWS = 100
export const MAX_SUMMARY_SOURCE_ROWS = 20000
const PAGE = 1000
const FILTER_OPS: FilterOp[] = ['igual', 'distinto', 'mayor', 'mayor_igual', 'menor', 'menor_igual', 'contiene', 'en_lista', 'vacio', 'no_vacio']
const METRICS: Metric['operacion'][] = ['contar', 'sumar', 'promedio', 'minimo', 'maximo']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/

export const aiTables = () => Object.keys(AI_TABLE_COLUMNS)

function columnsOf(table: unknown) {
  if (typeof table !== 'string' || !Object.hasOwn(AI_TABLE_COLUMNS, table)) throw new AiQueryError(`Tabla no disponible: ${String(table)}. Usa una tabla del catálogo.`)
  return AI_TABLE_COLUMNS[table]
}

function column(columns: Record<string, ColumnType>, table: string, name: unknown): string {
  if (typeof name !== 'string' || !Object.hasOwn(columns, name)) throw new AiQueryError(`Columna no disponible en ${table}: ${String(name)}.`)
  return name
}

function scalar(type: ColumnType, value: unknown, name: string): string | number | boolean {
  if (type === 'numero') {
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new AiQueryError(`${name} espera un número.`)
    return n
  }
  if (type === 'booleano') {
    if (typeof value === 'boolean') return value
    if (value === 'true' || value === 'false') return value === 'true'
    throw new AiQueryError(`${name} espera true o false.`)
  }
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new AiQueryError(`${name} espera un texto de hasta 200 caracteres.`)
  if (type === 'id' && !UUID.test(value)) throw new AiQueryError(`${name} espera un id (UUID).`)
  if (type === 'fecha' && !DATE.test(value)) throw new AiQueryError(`${name} espera una fecha AAAA-MM-DD.`)
  if (type === 'fecha_hora' && !DATE_TIME.test(value)) throw new AiQueryError(`${name} espera una fecha AAAA-MM-DD u hora ISO.`)
  return value
}

function filters(columns: Record<string, ColumnType>, table: string, raw: unknown): Filter[] {
  if (raw == null) return []
  if (!Array.isArray(raw) || raw.length > 12) throw new AiQueryError('filtros debe ser una lista de hasta 12 condiciones.')
  return raw.map((item) => {
    const f = (item ?? {}) as Record<string, unknown>
    const name = column(columns, table, f.columna)
    const op = f.operador as FilterOp
    if (!FILTER_OPS.includes(op)) throw new AiQueryError(`Operador no válido: ${String(f.operador)}.`)
    if (op === 'vacio' || op === 'no_vacio') return { columna: name, operador: op }
    if (op === 'en_lista') {
      if (!Array.isArray(f.valor) || !f.valor.length || f.valor.length > 100) throw new AiQueryError('en_lista espera una lista de 1 a 100 valores.')
      return { columna: name, operador: op, valor: f.valor.map((v) => scalar(columns[name], v, name)) }
    }
    if (op === 'contiene') {
      if (columns[name] !== 'texto') throw new AiQueryError(`contiene solo aplica a columnas de texto (${name}).`)
      return { columna: name, operador: op, valor: scalar('texto', f.valor, name) }
    }
    return { columna: name, operador: op, valor: scalar(columns[name], f.valor, name) }
  })
}

function limit(raw: unknown, fallback: number, max: number) {
  if (raw == null) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) throw new AiQueryError(`limite debe ser un entero entre 1 y ${max}.`)
  return Math.min(n, max)
}

export function parseSelectRequest(input: unknown): SelectRequest {
  const raw = (input ?? {}) as Record<string, unknown>
  const table = String(raw.tabla)
  const columns = columnsOf(raw.tabla)
  if (!Array.isArray(raw.columnas) || !raw.columnas.length || raw.columnas.length > 30) throw new AiQueryError('columnas debe tener entre 1 y 30 columnas.')
  const selected = [...new Set(raw.columnas.map((name) => column(columns, table, name)))]
  const order = raw.orden == null ? undefined : (() => {
    const o = raw.orden as Record<string, unknown>
    return { columna: column(columns, table, o.columna), descendente: o.descendente === true }
  })()
  return { tabla: table, columnas: selected, filtros: filters(columns, table, raw.filtros), orden: order, limite: limit(raw.limite, 20, MAX_ROWS) }
}

export function parseSummaryRequest(input: unknown): SummaryRequest {
  const raw = (input ?? {}) as Record<string, unknown>
  const table = String(raw.tabla)
  const columns = columnsOf(raw.tabla)
  const groups = raw.agrupar_por == null ? [] : raw.agrupar_por
  if (!Array.isArray(groups) || groups.length > 2) throw new AiQueryError('agrupar_por admite hasta 2 columnas.')
  const groupBy = groups.map((item) => {
    const g = (typeof item === 'string' ? { columna: item } : item ?? {}) as Record<string, unknown>
    const name = column(columns, table, g.columna)
    if (g.periodo == null) return { columna: name }
    if (!['dia', 'mes', 'anio'].includes(String(g.periodo))) throw new AiQueryError('periodo debe ser dia, mes o anio.')
    if (!['fecha', 'fecha_hora'].includes(columns[name])) throw new AiQueryError(`periodo solo aplica a columnas de fecha (${name}).`)
    return { columna: name, periodo: g.periodo as Period }
  })
  if (!Array.isArray(raw.metricas) || !raw.metricas.length || raw.metricas.length > 6) throw new AiQueryError('metricas debe tener entre 1 y 6 cálculos.')
  const metrics = raw.metricas.map((item) => {
    const m = (item ?? {}) as Record<string, unknown>
    const op = m.operacion as Metric['operacion']
    if (!METRICS.includes(op)) throw new AiQueryError(`Operación no válida: ${String(m.operacion)}.`)
    if (op === 'contar') return { operacion: op }
    const name = column(columns, table, m.columna)
    if (columns[name] !== 'numero' && !(['minimo', 'maximo'].includes(op) && ['fecha', 'fecha_hora'].includes(columns[name]))) {
      throw new AiQueryError(`${op} requiere una columna numérica (${name}).`)
    }
    return { operacion: op, columna: name }
  })
  return { tabla: table, filtros: filters(columns, table, raw.filtros), agrupar_por: groupBy, metricas: metrics, limite: limit(raw.limite, 50, 200) }
}

// Mínima interfaz del query builder de supabase-js que se usa aquí (facilita pruebas sin red).
export type QueryBuilder = {
  eq(c: string, v: unknown): QueryBuilder; neq(c: string, v: unknown): QueryBuilder
  gt(c: string, v: unknown): QueryBuilder; gte(c: string, v: unknown): QueryBuilder
  lt(c: string, v: unknown): QueryBuilder; lte(c: string, v: unknown): QueryBuilder
  ilike(c: string, v: string): QueryBuilder; in(c: string, v: unknown[]): QueryBuilder
  is(c: string, v: null): QueryBuilder; not(c: string, op: string, v: null): QueryBuilder
  order(c: string, o: { ascending: boolean; nullsFirst?: boolean }): QueryBuilder
  range(from: number, to: number): QueryBuilder; limit(n: number): QueryBuilder
  then: PromiseLike<{ data: unknown; error: { message: string } | null; count?: number | null }>['then']
}
export type ReadClient = { from(table: string): { select(columns: string, options?: { count?: 'exact' }): QueryBuilder } }

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`)

function applyFilters(query: QueryBuilder, table: string, tenantId: string, list: Filter[]) {
  // Defensa en profundidad: la empresa del usuario siempre filtra, además de RLS.
  let q = query.eq('tenant_id', tenantId)
  // Los registros borrados lógicamente no cuentan, salvo que se pregunte por ellos.
  if (Object.hasOwn(AI_TABLE_COLUMNS[table], 'deleted_at') && !list.some((f) => f.columna === 'deleted_at')) q = q.is('deleted_at', null)
  for (const f of list) {
    if (f.operador === 'igual') q = q.eq(f.columna, f.valor)
    else if (f.operador === 'distinto') q = q.neq(f.columna, f.valor)
    else if (f.operador === 'mayor') q = q.gt(f.columna, f.valor)
    else if (f.operador === 'mayor_igual') q = q.gte(f.columna, f.valor)
    else if (f.operador === 'menor') q = q.lt(f.columna, f.valor)
    else if (f.operador === 'menor_igual') q = q.lte(f.columna, f.valor)
    else if (f.operador === 'contiene') q = q.ilike(f.columna, `%${escapeLike(String(f.valor))}%`)
    else if (f.operador === 'en_lista') q = q.in(f.columna, f.valor as unknown[])
    else if (f.operador === 'vacio') q = q.is(f.columna, null)
    else q = q.not(f.columna, 'is', null)
  }
  return q
}

function trimValue(value: unknown) {
  return typeof value === 'string' && value.length > 400 ? `${value.slice(0, 400)}…` : value
}

export async function runSelect(client: ReadClient, tenantId: string, request: SelectRequest) {
  let query = applyFilters(client.from(request.tabla).select(request.columnas.join(','), { count: 'exact' }), request.tabla, tenantId, request.filtros)
  if (request.orden) query = query.order(request.orden.columna, { ascending: !request.orden.descendente, nullsFirst: false })
  const { data, error, count } = await query.limit(request.limite)
  if (error) throw new AiQueryError(`La consulta falló: ${error.message}`)
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[]
  return { tabla: request.tabla, total_coincidencias: count ?? rows.length, filas_devueltas: rows.length, ...toTable(rows, request.columnas) }
}

/** Formato compacto: nombres de columna una sola vez y filas como listas (menos tokens por vuelta). */
export function toTable(rows: Record<string, unknown>[], columns = rows[0] ? Object.keys(rows[0]) : []) {
  return { columnas: columns, filas: rows.map((row) => columns.map((name) => trimValue(row[name] ?? null))) }
}

/** Todas las columnas de una tabla del catálogo con su tipo (herramienta ver_columnas). */
export function describeTable(input: unknown) {
  const table = String((input as { tabla?: unknown })?.tabla)
  const columns = columnsOf(table)
  return { tabla: table, columnas: Object.entries(columns).map(([name, type]) => `${name}:${type}`).join(', ') }
}

const HN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' })

export function periodKey(value: unknown, type: ColumnType, period: Period) {
  if (value == null || value === '') return null
  const text = String(value)
  // Las fechas con hora se llevan a la fecha de Honduras antes de agrupar.
  const day = type === 'fecha_hora' ? HN_DATE.format(new Date(text)) : text.slice(0, 10)
  return period === 'anio' ? day.slice(0, 4) : period === 'mes' ? day.slice(0, 7) : day
}

export async function runSummary(client: ReadClient, tenantId: string, request: SummaryRequest) {
  const columns = AI_TABLE_COLUMNS[request.tabla]
  const needed = [...new Set(['id', ...request.agrupar_por.map((g) => g.columna), ...request.metricas.flatMap((m) => m.columna ? [m.columna] : [])])]
    .filter((name) => Object.hasOwn(columns, name))
  const rows: Record<string, unknown>[] = []
  let truncated = false
  for (let from = 0; ; from += PAGE) {
    let query = applyFilters(client.from(request.tabla).select(needed.join(',')), request.tabla, tenantId, request.filtros)
    if (Object.hasOwn(columns, 'id')) query = query.order('id', { ascending: true })
    const { data, error } = await query.range(from, from + PAGE - 1)
    if (error) throw new AiQueryError(`La consulta falló: ${error.message}`)
    const page = Array.isArray(data) ? data as Record<string, unknown>[] : []
    rows.push(...page)
    if (page.length < PAGE) break
    if (rows.length >= MAX_SUMMARY_SOURCE_ROWS) { truncated = true; break }
  }
  const { total_grupos, grupos } = aggregate(rows, request, columns)
  return { tabla: request.tabla, registros_analizados: rows.length, resultado_parcial: truncated, total_grupos, ...toTable(grupos) }
}

export function aggregate(rows: Record<string, unknown>[], request: SummaryRequest, columns: Record<string, ColumnType>) {
  type Acc = { key: unknown[]; count: number; sums: number[]; counts: number[]; mins: unknown[]; maxs: unknown[] }
  const groups = new Map<string, Acc>()
  for (const row of rows) {
    const key = request.agrupar_por.map((g) => g.periodo ? periodKey(row[g.columna], columns[g.columna], g.periodo) : row[g.columna] ?? null)
    const id = JSON.stringify(key)
    let acc = groups.get(id)
    if (!acc) { acc = { key, count: 0, sums: request.metricas.map(() => 0), counts: request.metricas.map(() => 0), mins: request.metricas.map(() => null), maxs: request.metricas.map(() => null) }; groups.set(id, acc) }
    acc.count += 1
    request.metricas.forEach((m, i) => {
      if (!m.columna) return
      const value = row[m.columna]
      if (value == null || value === '') return
      if (columns[m.columna] === 'numero') {
        const n = Number(value)
        if (!Number.isFinite(n)) return
        acc!.sums[i] += n; acc!.counts[i] += 1
        if (acc!.mins[i] === null || n < (acc!.mins[i] as number)) acc!.mins[i] = n
        if (acc!.maxs[i] === null || n > (acc!.maxs[i] as number)) acc!.maxs[i] = n
      } else {
        const s = String(value)
        if (acc!.mins[i] === null || s < (acc!.mins[i] as string)) acc!.mins[i] = s
        if (acc!.maxs[i] === null || s > (acc!.maxs[i] as string)) acc!.maxs[i] = s
      }
    })
  }
  const round = (n: number) => Math.round(n * 100) / 100
  const result = [...groups.values()].map((acc) => ({
    ...Object.fromEntries(request.agrupar_por.map((g, i) => [g.periodo ? `${g.columna}_${g.periodo}` : g.columna, acc.key[i]])),
    ...Object.fromEntries(request.metricas.map((m, i) => {
      const label = m.columna ? `${m.operacion}_${m.columna}` : 'contar'
      if (m.operacion === 'contar') return [label, acc.count]
      if (m.operacion === 'sumar') return [label, round(acc.sums[i])]
      if (m.operacion === 'promedio') return [label, acc.counts[i] ? round(acc.sums[i] / acc.counts[i]) : null]
      return [label, m.operacion === 'minimo' ? acc.mins[i] : acc.maxs[i]]
    })),
  }))
  // Ordena por la primera métrica (mayor primero), o por período si se agrupa por fecha.
  const firstLabel = request.metricas[0].columna ? `${request.metricas[0].operacion}_${request.metricas[0].columna}` : 'contar'
  const byPeriod = request.agrupar_por[0]?.periodo
  result.sort((a, b) => byPeriod
    ? String(Object.values(a)[0]).localeCompare(String(Object.values(b)[0]))
    : Number((b as Record<string, unknown>)[firstLabel] ?? 0) - Number((a as Record<string, unknown>)[firstLabel] ?? 0))
  return { total_grupos: result.length, grupos: result.slice(0, request.limite) }
}
