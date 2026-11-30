// AI-01: genera src/lib/ai-assistant/catalog-columns.ts con las columnas que el asistente puede leer.
// Entrada: JSON de `npx supabase db query --linked -o json` con la consulta de scripts/ai-catalog-schema.sql
// (solo metadatos de information_schema; no lee datos). Uso:
//   npx supabase db query --linked -f scripts/ai-catalog-schema.sql -o json > .ua/intermediate/ai-schema.json
//   node scripts/generate-ai-catalog.mjs .ua/intermediate/ai-schema.json
import fs from 'node:fs'
import { AI_TABLES } from '../src/lib/ai-assistant/catalog-tables.ts'

const input = process.argv[2]
if (!input) throw new Error('Indica el JSON del esquema')
const raw = fs.readFileSync(input, 'utf8')
const rows = JSON.parse(raw.slice(raw.indexOf('{'))).rows
const byTable = new Map(rows.map((row) => [row.table_name, row]))

// Nunca se exponen: credenciales, claves de idempotencia, cargas internas y metadatos de borrado.
const DENIED = /(token|secret|password|hash|api_key|request_key|request_payload|generation_key|avatar_url|tutorial|registration_|is_platform_admin|deleted_by)/
const typeOf = (type) => type.includes('timestamp') ? 'fecha_hora' : type === 'date' ? 'fecha'
  : /numeric|integer|bigint|double|real|smallint/.test(type) ? 'numero' : type === 'boolean' ? 'booleano' : type === 'uuid' ? 'id' : 'texto'

const out = {}
for (const [table, meta] of Object.entries(AI_TABLES)) {
  const row = byTable.get(table)
  if (!row) throw new Error(`Tabla inexistente en el esquema: ${table}`)
  if (!row.has_tenant) throw new Error(`Tabla sin tenant_id: ${table}`)
  const columns = row.cols.split(', ').map((pair) => { const i = pair.lastIndexOf(':'); return [pair.slice(0, i), pair.slice(i + 1)] })
    .filter(([name, type]) => name !== 'tenant_id' && !/json|ARRAY/.test(type) && !DENIED.test(name) && !(meta.exclude || []).includes(name)
      && (!meta.only || meta.only.includes(name)))
  out[table] = Object.fromEntries(columns.map(([name, type]) => [name, typeOf(type)]))
}
const body = `// Generado por scripts/generate-ai-catalog.mjs. No editar a mano.\n` +
  `export const AI_TABLE_COLUMNS: Record<string, Record<string, 'texto' | 'numero' | 'fecha' | 'fecha_hora' | 'booleano' | 'id'>> = ${JSON.stringify(out, null, 2)}\n`
fs.writeFileSync('src/lib/ai-assistant/catalog-columns.ts', body)
console.log(`${Object.keys(out).length} tablas, ${Object.values(out).reduce((n, c) => n + Object.keys(c).length, 0)} columnas`)
