import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// FLOW-083: paquete de Production solo con 20261203160000 (RPC save_agent_quote).
// No conecta ni aplica. Requiere SEC-027 (20261203150000) ya aplicada.
// También genera una variante de ensayo sin guardas de ambiente/tenant/versión
// y terminada en rollback, para un stack local con el mismo estado previo.
const version = '20261203160000'
const name = 'atomic_agent_quote_save'
const previousVersion = '20261203150000'
const fn = 'public.save_agent_quote(uuid,uuid,jsonb,jsonb,text,text)'
const source = fs.readFileSync(path.join('supabase/migrations', `${version}_${name}.sql`), 'utf8').replaceAll('\r\n', '\n')
const hash = createHash('sha256').update(source).digest('hex')
const delimiter = '$_flow083_source_$'
if (source.includes(delimiter)) throw new Error('Delimitador reservado presente en SQL')
if (source.includes('replace_agent_quote_container_rates')) throw new Error('La migración no debe redefinir la función de SEC-027')

const productionGuards = `
 if not exists(select 1 from public.platform_environment where singleton and environment='production') then raise exception 'Destino no es Production';end if;
 if not exists(select 1 from public.tenant_domains d join public.tenants t on t.id=d.tenant_id where d.hostname='sari.forwarders.app' and d.is_primary and d.is_active and t.status='Activo' and t.slug='sari') then raise exception 'Tenant Sari no verificado';end if;
 if (select max(version) from supabase_migrations.schema_migrations) is distinct from '${previousVersion}' then raise exception 'Historial cambió: repetir preflight';end if;`

const ratesFingerprint = `md5(coalesce(string_agg(id::text||agent_quote_id::text||ocean_freight::text||quantity::text,',' order by id),''))`
const quotesFingerprint = `md5(coalesce(string_agg(id::text||coalesce(ocean_freight::text,'')||is_selected::text||coalesce(carrier,''),',' order by id),''))`

const guard = (withProductionGuards) => `begin;
select pg_advisory_xact_lock(hashtextextended('sari-flow083-release',0));
do $guard$ begin${withProductionGuards ? productionGuards : ''}
 if to_regprocedure('${fn}') is not null then raise exception 'FLOW-083 ya aplicado: conciliar antes de reintentar';end if;
 if position('can_write_agent_quote(p_agent_quote_id)' in (select prosrc from pg_proc where oid='public.replace_agent_quote_container_rates(uuid,jsonb)'::regprocedure))=0 then raise exception 'Falta SEC-027: aplicar 20261203150000 primero';end if;
 if to_regprocedure('public.can_manage_pricing_catalogs()') is null or to_regprocedure('public.is_approved_active_user()') is null or to_regprocedure('public.current_tenant_id()') is null then raise exception 'Faltan funciones de autorización';end if;
end $guard$;
create temporary table flow083_counts on commit drop as
select (select count(*) from public.agent_quotes) quotes,
       (select ${quotesFingerprint} from public.agent_quotes) quotes_md5,
       (select count(*) from public.agent_quote_container_rates) rates,
       (select ${ratesFingerprint} from public.agent_quote_container_rates) rates_md5,
       (select count(*) from public.quotation_change_logs) change_logs;
`

const verify = (finalStatement) => `
insert into supabase_migrations.schema_migrations(version,name,statements) values('${version}','${name}',array[${delimiter}${source}${delimiter}]);
do $verify$ declare c record; definer boolean; begin
 if to_regprocedure('${fn}') is null then raise exception 'Falta save_agent_quote';end if;
 select prosecdef into definer from pg_proc where oid='${fn}'::regprocedure;
 if not definer then raise exception 'save_agent_quote no es security definer';end if;
 if has_function_privilege('anon','${fn}','EXECUTE') then raise exception 'anon con EXECUTE';end if;
 if not has_function_privilege('authenticated','${fn}','EXECUTE') then raise exception 'authenticated sin EXECUTE';end if;
 if not has_function_privilege('service_role','${fn}','EXECUTE') then raise exception 'service_role sin EXECUTE';end if;
 if position('can_write_agent_quote(p_agent_quote_id)' in (select prosrc from pg_proc where oid='public.replace_agent_quote_container_rates(uuid,jsonb)'::regprocedure))=0 then raise exception 'SEC-027 fue revertida';end if;
 select * into c from flow083_counts;
 if c.quotes<>(select count(*) from public.agent_quotes) or c.quotes_md5 is distinct from (select ${quotesFingerprint} from public.agent_quotes)
   or c.rates<>(select count(*) from public.agent_quote_container_rates) or c.rates_md5 is distinct from (select ${ratesFingerprint} from public.agent_quote_container_rates)
   or c.change_logs<>(select count(*) from public.quotation_change_logs)
 then raise exception 'Tarifas, desglose o historial cambiaron durante la migración';end if;
end $verify$;
notify pgrst,'reload schema';
${finalStatement}
`

const dir = path.resolve('.ua/intermediate')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'flow083-production-release.sql'), guard(true) + source + verify('commit;'))
fs.writeFileSync(path.join(dir, 'flow083-rehearsal.sql'), guard(false) + source + verify('rollback;'))
fs.writeFileSync(path.join(dir, 'flow083-production-manifest.json'), JSON.stringify({ project: 'fwspgdzvlbtbgiupvrzo', previousVersion, version, name, sha256: hash, requires: '20261203150000' }, null, 2))
console.log(`Prepared ${version} only (sha256 ${hash}); no connection or deployment performed.`)
