\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(value boolean,message text) returns void language plpgsql as $$
begin if not coalesce(value,false) then raise exception 'ASSERTION FAILED: %',message;end if;end $$;

-- La migración siembra ambas plantillas de agente, activas, para cada empresa existente.
select pg_temp.ok((
  select bool_and((select count(*) from public.email_templates t
    where t.tenant_id = tenant.id and t.is_active
      and t.template_key in ('solicitud_tarifas_agente_es','solicitud_tarifas_agente_en')) = 2)
  from public.tenants tenant),'cada empresa tiene las dos plantillas de agente');
select pg_temp.ok((select bool_and(cuerpo like '%{{alcance}}%' and cuerpo like '%{{detalle_carga}}%'
  and cuerpo not like '%{{cliente}}%') from public.email_templates
  where template_key like 'solicitud_tarifas_agente_%'),'la plantilla usa el alcance y no expone al cliente');

-- Repetir la semilla no duplica ni sobrescribe la edición de un Admin.
update public.email_templates set asunto='Editado por Admin'
where template_key='solicitud_tarifas_agente_es' and tenant_id='00000000-0000-4000-8000-000000000001';
insert into public.email_templates (tenant_id, template_key, nombre, asunto, cuerpo)
select id,'solicitud_tarifas_agente_es','x','x','x' from public.tenants
on conflict (tenant_id, template_key) do nothing;
select pg_temp.ok((select asunto='Editado por Admin' from public.email_templates
  where template_key='solicitud_tarifas_agente_es' and tenant_id='00000000-0000-4000-8000-000000000001'),'la semilla es idempotente');

-- RLS: Pricing de una empresa lee solo sus plantillas y no puede editarlas; Admin sí.
insert into public.tenants(id,slug,name) values ('e4120000-0000-4000-8000-000000000200','arr-b','ARR B');
insert into public.email_templates (tenant_id, template_key, nombre, asunto, cuerpo)
values ('e4120000-0000-4000-8000-000000000200','solicitud_tarifas_agente_es','Otra empresa','Otra','Otra');
insert into auth.users(id,aud,role,email,raw_user_meta_data)
select ('e4120000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','arr-'||n||'@example.invalid','{}'::jsonb
from generate_series(1,2) n;
update public.profiles set rol=(case right(id::text,1) when '1' then 'Pricing' else 'Admin' end)::public.user_role,
  status='Aprobado',is_active=true,is_platform_admin=false,tenant_id='00000000-0000-4000-8000-000000000001'
where id::text like 'e4120000-%';
create temp table result(n int);grant all on result to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e4120000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select pg_temp.ok((select count(*)=2 from public.email_templates where template_key like 'solicitud_tarifas_agente_%'),'Pricing lee solo las de su empresa');
with changed as (update public.email_templates set asunto='Pricing' where template_key like 'solicitud_tarifas_agente_%' returning 1)
insert into result select count(*) from changed;
select pg_temp.ok((select n=0 from result),'Pricing no puede editar plantillas');
truncate result;
select set_config('request.jwt.claims','{"sub":"e4120000-0000-4000-8000-000000000002","role":"authenticated"}',true);
with changed as (update public.email_templates set asunto='Admin' where template_key='solicitud_tarifas_agente_en' returning 1)
insert into result select count(*) from changed;
select pg_temp.ok((select n=1 from result),'Admin edita solo la plantilla de su empresa');
reset role;
select pg_temp.ok((select asunto='Otra' from public.email_templates where tenant_id='e4120000-0000-4000-8000-000000000200'),'otra empresa no se modifica');
rollback;
