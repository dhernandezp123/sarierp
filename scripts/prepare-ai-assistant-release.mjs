import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// AI-01: paquete de Production solo con 20261201120000. No conecta ni aplica.
const version = '20261201120000'
const name = 'ai_assistant'
const previousVersion = '20261129120000'
const source = fs.readFileSync(path.join('supabase/migrations', `${version}_${name}.sql`), 'utf8').replaceAll('\r\n', '\n')
const hash = createHash('sha256').update(source).digest('hex')
if (source.includes('$_ai01_source_$')) throw new Error('Delimitador reservado presente en SQL')

// Huella de datos que la migracion no debe tocar.
const fingerprint = `(select count(*) from public.profiles) profiles,
       (select md5(coalesce(string_agg(id::text || rol::text || status || is_active::text, ',' order by id),'')) from public.profiles) profiles_md5,
       (select count(*) from public.quotations) quotations, (select count(*) from public.clientes) clientes, (select count(*) from public.invoices) invoices`

const guard = `begin;
select pg_advisory_xact_lock(hashtextextended('sari-ai-assistant-release',0));
do $guard$ begin
 if not exists(select 1 from public.platform_environment where singleton and environment='production') then raise exception 'Destino no es Production';end if;
 if not exists(select 1 from public.tenant_domains d join public.tenants t on t.id=d.tenant_id where d.hostname='sari.forwarders.app' and d.is_primary and d.is_active and t.status='Activo' and t.slug='sari') then raise exception 'Tenant Sari no verificado';end if;
 if (select max(version) from supabase_migrations.schema_migrations) is distinct from '${previousVersion}' then raise exception 'Historial cambió: repetir preflight';end if;
 if to_regclass('public.ai_assistant_usage') is not null or to_regclass('public.ai_assistant_access') is not null or to_regclass('public.ai_assistant_settings') is not null
    or to_regprocedure('public.ai_assistant_begin(text)') is not null then raise exception 'AI-01 ya existe: conciliar antes de reintentar';end if;
 if to_regprocedure('public.current_tenant_id()') is null then raise exception 'Falta current_tenant_id';end if;
end $guard$;
create temporary table ai01_counts on commit drop as select ${fingerprint};
`

const fn = (signature) => `'public.${signature}'`
const verify = `
insert into supabase_migrations.schema_migrations(version,name,statements) values('${version}','${name}',array[$_ai01_source_$${source}$_ai01_source_$]);
do $verify$ declare c record; n record; t text; begin
 foreach t in array array['ai_assistant_access','ai_assistant_settings','ai_assistant_usage'] loop
  if to_regclass('public.'||t) is null then raise exception 'Falta tabla %',t;end if;
  if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then raise exception 'RLS inactivo en %',t;end if;
  if has_table_privilege('authenticated','public.'||t,'INSERT') or has_table_privilege('authenticated','public.'||t,'UPDATE')
     or has_table_privilege('authenticated','public.'||t,'DELETE') or has_table_privilege('anon','public.'||t,'SELECT') then raise exception 'Privilegios directos en %',t;end if;
 end loop;
 if (select count(*) from pg_policies where schemaname='public' and tablename like 'ai_assistant_%')<>3 then raise exception 'Policies inesperadas';end if;
 foreach t in array array[${fn('ai_assistant_my_status()')},${fn('ai_assistant_begin(text)')},${fn('ai_assistant_finish(uuid,text,integer,integer,integer,integer,numeric,integer,integer)')},
   ${fn('ai_assistant_set_access(uuid,boolean)')},${fn('ai_assistant_set_daily_limit(integer)')}] loop
  if has_function_privilege('anon',t,'EXECUTE') or not has_function_privilege('authenticated',t,'EXECUTE') then raise exception 'Permisos incorrectos en %',t;end if;
  if not (select prosecdef from pg_proc where oid=t::regprocedure) then raise exception 'No es security definer: %',t;end if;
 end loop;
 if has_function_privilege('anon','public.ai_assistant_current_role()','EXECUTE') then raise exception 'Helper de rol expuesto a anon';end if;
 if exists(select 1 from public.ai_assistant_access) or exists(select 1 from public.ai_assistant_usage) or exists(select 1 from public.ai_assistant_settings) then raise exception 'Datos inesperados';end if;
 select * into c from ai01_counts;
 select ${fingerprint} into n;
 if c.profiles<>n.profiles or c.profiles_md5 is distinct from n.profiles_md5 or c.quotations<>n.quotations or c.clientes<>n.clientes or c.invoices<>n.invoices
 then raise exception 'Datos cambiaron durante la migracion';end if;
end $verify$;
notify pgrst,'reload schema';
commit;
`
const dir = path.resolve('.ua/intermediate')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'ai-assistant-production-release.sql'), guard + source + verify)
fs.writeFileSync(path.join(dir, 'ai-assistant-production-manifest.json'), JSON.stringify({ project: 'fwspgdzvlbtbgiupvrzo', previousVersion, version, name, sha256: hash }, null, 2))
console.log(`Prepared ${version} only (sha256 ${hash}); no connection or deployment performed.`)
