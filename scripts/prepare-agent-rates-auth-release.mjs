import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// SEC-027: paquete de Production solo con 20261203150000. No conecta ni aplica.
// También genera una variante de ensayo (sin guardas de ambiente/tenant/versión,
// termina en rollback) para un stack local con el mismo estado previo.
const version = '20261203150000'
const name = 'restrict_agent_quote_container_rates'
const previousVersion = '20261203120000'
const fn = 'public.replace_agent_quote_container_rates(uuid,jsonb)'
const source = fs.readFileSync(path.join('supabase/migrations', `${version}_${name}.sql`), 'utf8').replaceAll('\r\n', '\n')
const hash = createHash('sha256').update(source).digest('hex')
const delimiter = '$_sec027_source_$'
if (source.includes(delimiter)) throw new Error('Delimitador reservado presente en SQL')

const productionGuards = `
 if not exists(select 1 from public.platform_environment where singleton and environment='production') then raise exception 'Destino no es Production';end if;
 if not exists(select 1 from public.tenant_domains d join public.tenants t on t.id=d.tenant_id where d.hostname='sari.forwarders.app' and d.is_primary and d.is_active and t.status='Activo' and t.slug='sari') then raise exception 'Tenant Sari no verificado';end if;
 if (select max(version) from supabase_migrations.schema_migrations) is distinct from '${previousVersion}' then raise exception 'Historial cambió: repetir preflight';end if;`

const ratesFingerprint = `md5(coalesce(string_agg(id::text||agent_quote_id::text||ocean_freight::text||quantity::text,',' order by id),''))`

const guard = (withProductionGuards) => `begin;
select pg_advisory_xact_lock(hashtextextended('sari-sec027-release',0));
do $guard$ declare src text; begin${withProductionGuards ? productionGuards : ''}
 if to_regprocedure('public.can_write_agent_quote(uuid)') is null then raise exception 'Falta can_write_agent_quote';end if;
 if to_regprocedure('${fn}') is null then raise exception 'Falta replace_agent_quote_container_rates';end if;
 select prosrc into src from pg_proc where oid='${fn}'::regprocedure;
 if position('can_write_agent_quote' in src)>0 then raise exception 'SEC-027 ya aplicado: conciliar antes de reintentar';end if;
 if position('can_select_quotation(v_quotation_id)' in src)=0 then raise exception 'La función no coincide con la versión esperada';end if;
end $guard$;
create temporary table sec027_counts on commit drop as
select count(*) rates, ${ratesFingerprint} rates_md5 from public.agent_quote_container_rates;
`

const verify = (finalStatement) => `
insert into supabase_migrations.schema_migrations(version,name,statements) values('${version}','${name}',array[${delimiter}${source}${delimiter}]);
do $verify$ declare src text; c record; definer boolean; begin
 select prosrc, prosecdef into src, definer from pg_proc where oid='${fn}'::regprocedure;
 if position('can_write_agent_quote(p_agent_quote_id)' in src)=0 or position('can_select_quotation' in src)>0 then raise exception 'La autorización no quedó aplicada';end if;
 if not definer then raise exception 'La función dejó de ser security definer';end if;
 if has_function_privilege('anon','${fn}','EXECUTE') then raise exception 'anon con EXECUTE';end if;
 if not has_function_privilege('authenticated','${fn}','EXECUTE') then raise exception 'authenticated sin EXECUTE';end if;
 select * into c from sec027_counts;
 if c.rates<>(select count(*) from public.agent_quote_container_rates)
   or c.rates_md5 is distinct from (select ${ratesFingerprint} from public.agent_quote_container_rates)
 then raise exception 'El desglose cambió durante la migración';end if;
end $verify$;
notify pgrst,'reload schema';
${finalStatement}
`

const dir = path.resolve('.ua/intermediate')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'sec027-production-release.sql'), guard(true) + source + verify('commit;'))
fs.writeFileSync(path.join(dir, 'sec027-rehearsal.sql'), guard(false) + source + verify('rollback;'))
fs.writeFileSync(path.join(dir, 'sec027-production-manifest.json'), JSON.stringify({ project: 'fwspgdzvlbtbgiupvrzo', previousVersion, version, name, sha256: hash }, null, 2))
console.log(`Prepared ${version} only (sha256 ${hash}); no connection or deployment performed.`)
