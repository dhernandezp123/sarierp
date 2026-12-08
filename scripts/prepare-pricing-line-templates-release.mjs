import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// FLOW-087: paquete de Production con 20261208120000 (plantillas de líneas de
// venta). No conecta ni aplica. Requiere 20261207140000 (FLOW-086) como última
// versión. También genera una variante de ensayo sin guardas de ambiente/tenant
// y terminada en rollback, para un stack local con el mismo estado previo.
const previousVersion = '20261207140000'
const migration = { version: '20261208120000', name: 'pricing_line_templates' }
migration.source = fs.readFileSync(path.join('supabase/migrations', `${migration.version}_${migration.name}.sql`), 'utf8').replaceAll('\r\n', '\n')
migration.sha256 = createHash('sha256').update(migration.source).digest('hex')
const delimiter = '$_flow087_source_$'
if (migration.source.includes(delimiter)) throw new Error('Delimitador reservado presente en la migración')
if (/^\s*(begin|commit|rollback)\s*;/im.test(migration.source)) throw new Error('La migración controla su propia transacción')

const required = [
  'public.current_tenant_id()',
  'public.is_approved_active_user()',
  'public.can_manage_pricing_catalogs()',
  'public.enforce_current_tenant_row()',
]

const productionGuards = `
 if not exists(select 1 from public.platform_environment where singleton and environment='production') then raise exception 'Destino no es Production';end if;
 if not exists(select 1 from public.tenant_domains d join public.tenants t on t.id=d.tenant_id where d.hostname='sari.forwarders.app' and d.is_primary and d.is_active and t.status='Activo' and t.slug='sari') then raise exception 'Tenant Sari no verificado';end if;`

const pricingFingerprint = `md5(coalesce(string_agg(id::text||quotation_id::text||coalesce(item_type,'')||coalesce(description,'')||coalesce(cost_amount::text,'')||coalesce(sale_amount::text,'')||coalesce(quantity::text,'')||coalesce(taxable::text,'')||coalesce(total_amount::text,'')||coalesce(deleted_at::text,''),',' order by id),''))`
const clientsFingerprint = `md5(coalesce(string_agg(id::text||tenant_id::text||coalesce(nombre,''),',' order by id),''))`

const sampleOk = `'[{"item_type":"Destino","description":"Redestino (por BL)","supplier":"x","cost_amount":195,"sale_amount":200,"taxable":false,"quantity_mode":"fixed","quantity":1,"notes":null}]'::jsonb`
const sampleBad = `'[{"item_type":"Destino","description":"A","cost_amount":-1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]'::jsonb`

const guard = (withProductionGuards) => `begin;
select pg_advisory_xact_lock(hashtextextended('sari-flow087-release',0));
do $guard$ begin${withProductionGuards ? productionGuards : ''}
 if (select max(version) from supabase_migrations.schema_migrations) is distinct from '${previousVersion}' then raise exception 'Historial cambió: repetir preflight';end if;
 if to_regclass('public.pricing_line_templates') is not null or to_regprocedure('public.pricing_line_template_lines_valid(jsonb)') is not null
 then raise exception 'FLOW-087 ya aplicado: conciliar antes de reintentar';end if;
 if ${required.map((f) => `to_regprocedure('${f}') is null`).join(' or ')} then raise exception 'Faltan funciones base de tenant/permisos';end if;
 if not exists(select 1 from pg_constraint where conrelid='public.clientes'::regclass and conname='clientes_tenant_id_id_key')
 then raise exception 'Falta clientes_tenant_id_id_key';end if;
end $guard$;
create temporary table flow087_before on commit drop as
select (select count(*) from public.pricing_items) pricing,
       (select ${pricingFingerprint} from public.pricing_items) pricing_md5,
       (select count(*) from public.clientes) clients,
       (select ${clientsFingerprint} from public.clientes) clients_md5;
`

const verify = (finalStatement) => `
insert into supabase_migrations.schema_migrations(version,name,statements) values
('${migration.version}','${migration.name}',array[${delimiter}${migration.source}${delimiter}]);
do $verify$ declare b record; begin
 select * into b from flow087_before;
 if b.pricing<>(select count(*) from public.pricing_items) or b.pricing_md5 is distinct from (select ${pricingFingerprint} from public.pricing_items)
   or b.clients<>(select count(*) from public.clientes) or b.clients_md5 is distinct from (select ${clientsFingerprint} from public.clientes)
 then raise exception 'Líneas de venta o clientes cambiaron durante la migración';end if;
 if (select count(*) from public.pricing_line_templates) <> 0 then raise exception 'La tabla nueva no está vacía';end if;
 if not (select relrowsecurity from pg_class where oid='public.pricing_line_templates'::regclass) then raise exception 'RLS desactivado';end if;
 if (select count(*) from pg_policies where schemaname='public' and tablename='pricing_line_templates') <> 3
   or exists(select 1 from pg_policies where schemaname='public' and tablename='pricing_line_templates' and cmd in ('DELETE','ALL'))
 then raise exception 'Políticas inesperadas';end if;
 if has_table_privilege('authenticated','public.pricing_line_templates','DELETE') or has_table_privilege('anon','public.pricing_line_templates','SELECT')
   or not has_table_privilege('authenticated','public.pricing_line_templates','INSERT')
 then raise exception 'Permisos de tabla inesperados';end if;
 if (select count(*) from pg_trigger where tgrelid='public.pricing_line_templates'::regclass and not tgisinternal
   and tgname in ('pricing_line_templates_tenant_guard','pricing_line_templates_stamp')) <> 2 then raise exception 'Faltan triggers';end if;
 if has_function_privilege('authenticated','public.stamp_pricing_line_template()','EXECUTE')
   or has_function_privilege('anon','public.pricing_line_template_lines_valid(jsonb)','EXECUTE')
 then raise exception 'Funciones expuestas';end if;
 if not public.pricing_line_template_lines_valid(${sampleOk}) or public.pricing_line_template_lines_valid(${sampleBad})
 then raise exception 'Validación de líneas incorrecta';end if;
end $verify$;
notify pgrst,'reload schema';
${finalStatement}
`

const body = `-- ${migration.version}_${migration.name}\n${migration.source}`
const dir = path.resolve('.ua/intermediate')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'flow087-production-release.sql'), guard(true) + body + verify('commit;'))
fs.writeFileSync(path.join(dir, 'flow087-rehearsal.sql'), guard(false) + body + verify('rollback;'))
fs.writeFileSync(path.join(dir, 'flow087-production-manifest.json'), JSON.stringify({
  project: 'fwspgdzvlbtbgiupvrzo', previousVersion,
  migration: { version: migration.version, name: migration.name, sha256: migration.sha256 },
}, null, 2))
console.log(`Prepared ${migration.version} after ${previousVersion}; no connection or deployment performed.`)
