import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// FLOW-085 + FLOW-086: paquete de Production con 20261207130000 (plantillas de
// solicitud de tarifas a agentes) y 20261207140000 (condiciones de carga).
// No conecta ni aplica. Requiere 20261207120000 (FLOW-084) como última versión.
// También genera una variante de ensayo sin guardas de ambiente/tenant y
// terminada en rollback, para un stack local con el mismo estado previo.
const previousVersion = '20261207120000'
const migrations = [
  { version: '20261207130000', name: 'agent_rate_request_email_templates' },
  { version: '20261207140000', name: 'quotation_cargo_conditions' },
].map((m) => {
  const source = fs.readFileSync(path.join('supabase/migrations', `${m.version}_${m.name}.sql`), 'utf8').replaceAll('\r\n', '\n')
  return { ...m, source, sha256: createHash('sha256').update(source).digest('hex') }
})
const delimiter = '$_flow086_source_$'
for (const m of migrations) {
  if (m.source.includes(delimiter)) throw new Error(`Delimitador reservado presente en ${m.version}`)
  if (/^\s*(begin|commit|rollback)\s*;/im.test(m.source)) throw new Error(`${m.version} controla su propia transacción`)
}

const createInternal = 'public.create_quotation_with_child_lines_aud01_internal(jsonb,jsonb,jsonb,jsonb)'
const createPublic = 'public.create_quotation_with_child_lines(jsonb,jsonb,jsonb,jsonb)'
const replaceInternal = 'public.replace_quotation_child_lines_aud01_internal(uuid,boolean,jsonb,boolean,jsonb,boolean,jsonb)'
const replacePublic = 'public.replace_quotation_child_lines(uuid,boolean,jsonb,boolean,jsonb,boolean,jsonb)'
const saveEdit = 'public.save_quotation_edit(uuid,text,jsonb,boolean,jsonb,boolean,jsonb,boolean,jsonb,boolean,bigint,text)'
const patched = [createInternal, replaceInternal, saveEdit]
const agentKeys = `('solicitud_tarifas_agente_es','solicitud_tarifas_agente_en')`

const productionGuards = `
 if not exists(select 1 from public.platform_environment where singleton and environment='production') then raise exception 'Destino no es Production';end if;
 if not exists(select 1 from public.tenant_domains d join public.tenants t on t.id=d.tenant_id where d.hostname='sari.forwarders.app' and d.is_primary and d.is_active and t.status='Activo' and t.slug='sari') then raise exception 'Tenant Sari no verificado';end if;`

const quotationsFingerprint = `md5(coalesce(string_agg(id::text||coalesce(status,'')||coalesce(commodity,'')||coalesce(incoterm,'')||coalesce(status_revision::text,'')||coalesce(total_sale::text,''),',' order by id),''))`
const cargoFingerprint = `md5(coalesce(string_agg(id::text||quotation_id::text||coalesce(quantity::text,'')||coalesce(cbm::text,'')||coalesce(weight_lbs::text,''),',' order by id),''))`
const templatesFingerprint = `md5(coalesce(string_agg(id::text||template_key||asunto||cuerpo||is_active::text,',' order by id),''))`

const guard = (withProductionGuards) => `begin;
select pg_advisory_xact_lock(hashtextextended('sari-flow086-release',0));
do $guard$ begin${withProductionGuards ? productionGuards : ''}
 if (select max(version) from supabase_migrations.schema_migrations) is distinct from '${previousVersion}' then raise exception 'Historial cambió: repetir preflight';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='quotations' and column_name='dangerous_goods')
   or exists(select 1 from public.email_templates where template_key in ${agentKeys}) then raise exception 'FLOW-085/086 ya aplicado: conciliar antes de reintentar';end if;
 if ${patched.concat([createPublic, replacePublic]).map((f) => `to_regprocedure('${f}') is null`).join(' or ')} then raise exception 'Faltan funciones canónicas de cotización';end if;
end $guard$;
create temporary table flow086_before on commit drop as
select (select count(*) from public.quotations) quotations,
       (select ${quotationsFingerprint} from public.quotations) quotations_md5,
       (select count(*) from public.quotation_cargo_lines) cargo,
       (select ${cargoFingerprint} from public.quotation_cargo_lines) cargo_md5,
       (select count(*) from public.email_templates) templates,
       (select ${templatesFingerprint} from public.email_templates) templates_md5,
       (select count(*) from public.tenants) tenants;
create temporary table flow086_functions on commit drop as
select p.oid::regprocedure::text signature, p.prosecdef definer, p.proacl::text acl
from pg_proc p where p.oid in (${patched.concat([createPublic, replacePublic]).map((f) => `'${f}'::regprocedure`).join(', ')});
`

const verify = (finalStatement) => `
insert into supabase_migrations.schema_migrations(version,name,statements) values
${migrations.map((m) => `('${m.version}','${m.name}',array[${delimiter}${m.source}${delimiter}])`).join(',\n')};
do $verify$ declare b record; f record; begin
 select * into b from flow086_before;
 -- Datos existentes intactos; solo se agregan las plantillas de agente.
 if b.quotations<>(select count(*) from public.quotations) or b.quotations_md5 is distinct from (select ${quotationsFingerprint} from public.quotations)
   or b.cargo<>(select count(*) from public.quotation_cargo_lines) or b.cargo_md5 is distinct from (select ${cargoFingerprint} from public.quotation_cargo_lines)
 then raise exception 'Cotizaciones o líneas de carga cambiaron durante la migración';end if;
 if b.templates_md5 is distinct from (select ${templatesFingerprint} from public.email_templates where template_key not in ${agentKeys})
 then raise exception 'Plantillas existentes cambiaron';end if;
 if (select count(*) from public.email_templates where template_key in ${agentKeys} and is_active) <> 2*b.tenants
 then raise exception 'Faltan plantillas de agente para alguna empresa';end if;
 -- Columnas nuevas vacías y con validaciones.
 if (select count(*) from public.quotations where cargo_ready_date is not null or dangerous_goods is not null or dg_un_numbers is not null) > 0
   or (select count(*) from public.quotation_cargo_lines where stackable is not null) > 0 then raise exception 'Columnas nuevas no están vacías';end if;
 if (select count(*) from pg_constraint where conrelid='public.quotations'::regclass and conname in
   ('quotations_dg_un_numbers_format','quotations_dg_imo_class_valid','quotations_dg_packing_group_valid','quotations_dg_details_require_dangerous')) <> 4
 then raise exception 'Faltan restricciones de condiciones de carga';end if;
 -- Funciones parcheadas con la misma seguridad y permisos.
 for f in select * from flow086_functions loop
   if (select prosecdef from pg_proc where oid=f.signature::regprocedure) is distinct from f.definer
     or (select proacl::text from pg_proc where oid=f.signature::regprocedure) is distinct from f.acl
   then raise exception 'Seguridad o permisos cambiaron en %', f.signature;end if;
 end loop;
 if position('dangerous_goods' in pg_get_functiondef('${createInternal}'::regprocedure))=0
   or position('stackable' in pg_get_functiondef('${createInternal}'::regprocedure))=0
   or position('stackable' in pg_get_functiondef('${replaceInternal}'::regprocedure))=0
   or position('dangerous_goods' in pg_get_functiondef('${saveEdit}'::regprocedure))=0
 then raise exception 'Parches de funciones canónicas incompletos';end if;
 if has_function_privilege('authenticated','${createInternal}','EXECUTE') or has_function_privilege('authenticated','${replaceInternal}','EXECUTE')
 then raise exception 'Funciones internas expuestas';end if;
 if not has_function_privilege('authenticated','${saveEdit}','EXECUTE') or not has_function_privilege('authenticated','${createPublic}','EXECUTE')
 then raise exception 'authenticated perdió EXECUTE';end if;
end $verify$;
notify pgrst,'reload schema';
${finalStatement}
`

const body = migrations.map((m) => `-- ${m.version}_${m.name}\n${m.source}`).join('\n')
const dir = path.resolve('.ua/intermediate')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'flow086-production-release.sql'), guard(true) + body + verify('commit;'))
fs.writeFileSync(path.join(dir, 'flow086-rehearsal.sql'), guard(false) + body + verify('rollback;'))
fs.writeFileSync(path.join(dir, 'flow086-production-manifest.json'), JSON.stringify({
  project: 'fwspgdzvlbtbgiupvrzo', previousVersion,
  migrations: migrations.map(({ version, name, sha256 }) => ({ version, name, sha256 })),
}, null, 2))
console.log(`Prepared ${migrations.map((m) => m.version).join(' + ')} after ${previousVersion}; no connection or deployment performed.`)
