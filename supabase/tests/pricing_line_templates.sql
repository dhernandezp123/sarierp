\set ON_ERROR_STOP on
-- Synthetic fixtures only. Execute on an isolated local stack and roll back.
begin;
create function pg_temp.ok(value boolean, message text) returns void language plpgsql as $$
begin if not coalesce(value,false) then raise exception 'ASSERTION FAILED: %',message; end if; end $$;
create function pg_temp.expect_error(command text, code text) returns void language plpgsql as $$
declare actual text; begin
  begin execute command; exception when others then
    get stacked diagnostics actual = returned_sqlstate;
    if actual=code then return; end if;
    raise exception 'Expected %, got %: %',code,actual,sqlerrm;
  end;
  raise exception 'Expected failure: %',command;
end $$;

-- 1 Pricing, 2 Ventas, 3 Pricing de otra empresa.
insert into public.tenants(id,slug,name) values ('f7120000-0000-4000-8000-000000000100','plt-b','PLT B');
insert into auth.users(id,aud,role,email,raw_user_meta_data)
select ('f7120000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','plt-'||n||'@example.invalid','{}'::jsonb
from generate_series(1,3) n;
update public.profiles set rol=(case right(id::text,1) when '2' then 'Ventas' else 'Pricing' end)::public.user_role,
  status='Aprobado',is_active=true,is_platform_admin=false,
  tenant_id=(case right(id::text,1) when '3' then 'f7120000-0000-4000-8000-000000000100' else '00000000-0000-4000-8000-000000000001' end)::uuid
where id::text like 'f7120000-%';
insert into public.clientes(id,nombre,tenant_id) values
  ('f7120000-0000-4000-8000-000000000010','Cliente plantilla','00000000-0000-4000-8000-000000000001'),
  ('f7120000-0000-4000-8000-000000000011','Cliente otra empresa','f7120000-0000-4000-8000-000000000100');
create temp table result(n int); grant all on result to authenticated;
create temp table ids(id uuid); grant all on ids to authenticated;

select pg_temp.ok(not has_function_privilege('authenticated','public.stamp_pricing_line_template()','EXECUTE'),'Stamp trigger is private');
select pg_temp.ok(not has_table_privilege('authenticated','public.pricing_line_templates','DELETE')
  and not has_table_privilege('anon','public.pricing_line_templates','SELECT'),'Only select/insert/update are granted');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f7120000-0000-4000-8000-000000000001","role":"authenticated"}',true);

-- Pricing crea una plantilla del cliente; la autoría la fija la base.
with created as (
  insert into public.pricing_line_templates(cliente_id,name,quote_type,lines,created_by)
  values ('f7120000-0000-4000-8000-000000000010','  FCL destino ',' FCL ',
    '[{"item_type":"Destino","description":"Redestino (por BL)","supplier":"Arteaga","cost_amount":195,"sale_amount":200,"taxable":false,"quantity_mode":"fixed","quantity":1,"notes":null},
      {"item_type":"Destino","description":"Entrega local","supplier":"K. Lopez","cost_amount":500,"sale_amount":550,"taxable":true,"quantity_mode":"per_container","quantity":1}]',
    'f7120000-0000-4000-8000-000000000002')
  returning id)
insert into ids select id from created;
select pg_temp.ok((select created_by='f7120000-0000-4000-8000-000000000001' and updated_by=created_by
  and tenant_id='00000000-0000-4000-8000-000000000001' and name='FCL destino' and quote_type='FCL' and currency='USD'
  from public.pricing_line_templates where id=(select id from ids)),'Create stamps author, tenant and trims');

-- La base rechaza líneas inválidas.
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":"A","cost_amount":1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1,"extra":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Otro tipo","description":"A","cost_amount":1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":"A","cost_amount":-1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":"A","cost_amount":"1","sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":" ","cost_amount":1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":"A","cost_amount":1,"sale_amount":1,"taxable":false,"quantity_mode":"por_bl","quantity":1}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','[{"item_type":"Destino","description":"A","cost_amount":1,"sale_amount":1,"taxable":"no","quantity_mode":"fixed","quantity":0}]')$c$,'23514');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('x','["texto"]')$c$,'23514');

-- Nombre único entre las activas del mismo alcance; desactivar libera el nombre.
select pg_temp.expect_error($c$insert into public.pricing_line_templates(cliente_id,name,lines) select cliente_id,'fcl DESTINO',lines from public.pricing_line_templates where id=(select id from ids)$c$,'23505');
insert into public.pricing_line_templates(name,lines) select 'FCL destino',lines from public.pricing_line_templates where id=(select id from ids);
update public.pricing_line_templates set is_active=false where id=(select id from ids);
insert into public.pricing_line_templates(cliente_id,name,lines) select cliente_id,name,lines from public.pricing_line_templates where id=(select id from ids);

-- Un cliente de otra empresa no se puede vincular; tampoco cambiar la empresa ni la autoría.
select pg_temp.expect_error($c$insert into public.pricing_line_templates(cliente_id,name,lines) select 'f7120000-0000-4000-8000-000000000011','y',lines from public.pricing_line_templates where id=(select id from ids)$c$,'23503');
select pg_temp.expect_error($c$update public.pricing_line_templates set tenant_id='f7120000-0000-4000-8000-000000000100' where id=(select id from ids)$c$,'42501');
update public.pricing_line_templates set created_by='f7120000-0000-4000-8000-000000000002', name='Renombrada' where id=(select id from ids);
select pg_temp.ok((select created_by='f7120000-0000-4000-8000-000000000001' from public.pricing_line_templates where id=(select id from ids)),'Author cannot be rewritten');

-- Sin DELETE: se desactivan.
select pg_temp.expect_error($c$delete from public.pricing_line_templates$c$,'42501');

-- Ventas no ve costos internos ni crea plantillas.
select set_config('request.jwt.claims','{"sub":"f7120000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select pg_temp.ok((select count(*)=0 from public.pricing_line_templates),'Ventas cannot read templates');
select pg_temp.expect_error($c$insert into public.pricing_line_templates(name,lines) values ('v','[{"item_type":"Destino","description":"A","cost_amount":1,"sale_amount":1,"taxable":false,"quantity_mode":"fixed","quantity":1}]')$c$,'42501');

-- Pricing de otra empresa no ve ni modifica las plantillas de esta.
select set_config('request.jwt.claims','{"sub":"f7120000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select pg_temp.ok((select count(*)=0 from public.pricing_line_templates),'Other tenant cannot read templates');
with changed as (update public.pricing_line_templates set name='Hack' returning 1) insert into result select count(*) from changed;
select pg_temp.ok((select n=0 from result),'Other tenant cannot update templates');
reset role;
select pg_temp.ok((select count(*)=3 and bool_and(name<>'Hack') from public.pricing_line_templates where tenant_id='00000000-0000-4000-8000-000000000001'),'Tenant rows intact');
rollback;
