\set ON_ERROR_STOP on
-- SEC-027: autorización de replace_agent_quote_container_rates. Ejecutar en una
-- base local con todas las migraciones. Todo se revierte al final.
begin;
create function pg_temp.assert_true(value boolean, message text) returns void language plpgsql as $$
begin if not coalesce(value, false) then raise exception 'ASSERTION FAILED: %', message; end if; end;
$$;
create function pg_temp.expect_error(command text, expected text) returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then if position(expected in sqlerrm) > 0 then return; end if; raise; end;
  raise exception 'Expected error containing %, got success', expected;
end;
$$;

insert into public.tenants(id, slug, name)
values ('fa270000-0000-4000-8000-000000000009', 'sec027-other', 'SEC-027 otra empresa');
insert into auth.users(id, aud, role, email, raw_user_meta_data) values
  ('fa270000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'sec027-pricing@test.local', '{}'),
  ('fa270000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'sec027-admin@test.local', '{}'),
  ('fa270000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'sec027-sales@test.local', '{}'),
  ('fa270000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'sec027-other@test.local', '{}'),
  ('fa270000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'sec027-inactive@test.local', '{}');
update public.profiles p set
  rol = (case p.id
    when 'fa270000-0000-4000-8000-000000000002' then 'Admin'
    when 'fa270000-0000-4000-8000-000000000003' then 'Ventas'
    else 'Pricing' end)::public.user_role,
  status = 'Aprobado',
  is_active = p.id <> 'fa270000-0000-4000-8000-000000000005',
  tenant_id = case when p.id = 'fa270000-0000-4000-8000-000000000004'
    then 'fa270000-0000-4000-8000-000000000009'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end
where p.id::text like 'fa270000-%';

-- 1: pendiente (creada por Ventas), 2: pricing aprobado.
insert into public.quotations(id, quotation_number, quote_type, status, created_by, tenant_id) values
  ('fa271000-0000-4000-8000-000000000001', 'TEST-SEC027-1', 'FCL', 'Pendiente de Fijar Precios', 'fa270000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001'),
  ('fa271000-0000-4000-8000-000000000002', 'TEST-SEC027-2', 'FCL', 'Pendiente de Fijar Precios', 'fa270000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001');
update public.quotations set status = 'Pricing Aprobado' where id = 'fa271000-0000-4000-8000-000000000002';
insert into public.agent_quotes(id, quotation_id, agente_nombre, ocean_freight, tenant_id) values
  ('fa272000-0000-4000-8000-000000000001', 'fa271000-0000-4000-8000-000000000001', 'Agente SEC', 1000, '00000000-0000-4000-8000-000000000001'),
  ('fa272000-0000-4000-8000-000000000002', 'fa271000-0000-4000-8000-000000000002', 'Agente SEC', 1000, '00000000-0000-4000-8000-000000000001');
insert into public.agent_quote_container_rates(agent_quote_id, container_type_name, quantity, ocean_freight, total_ocean_freight) values
  ('fa272000-0000-4000-8000-000000000001', 'ORIGINAL', 1, 1000, 1000),
  ('fa272000-0000-4000-8000-000000000002', 'APROBADA', 1, 1000, 1000);

create function pg_temp.rates(label text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('container_type_name', label, 'quantity', 2, 'ocean_freight', 600, 'total_ocean_freight', 1200))
$$;
create function pg_temp.call_as(user_id text, quote_id text, label text) returns integer language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', user_id, true);
  return public.replace_agent_quote_container_rates(quote_id::uuid, pg_temp.rates(label));
end;
$$;
create function pg_temp.breakdown(quote_id text) returns text language sql as $$
  select string_agg(container_type_name, ',' order by container_type_name)
  from public.agent_quote_container_rates where agent_quote_id = quote_id::uuid
$$;

set local role authenticated;

-- Pricing y Admin siguen pudiendo guardar en «Pendiente de Fijar Precios».
select pg_temp.assert_true(pg_temp.call_as('fa270000-0000-4000-8000-000000000001', 'fa272000-0000-4000-8000-000000000001', 'PRICING') = 1, 'Pricing reemplaza el desglose');
select pg_temp.assert_true(pg_temp.breakdown('fa272000-0000-4000-8000-000000000001') = 'PRICING', 'desglose de Pricing guardado');
select pg_temp.assert_true(pg_temp.call_as('fa270000-0000-4000-8000-000000000002', 'fa272000-0000-4000-8000-000000000001', 'ADMIN') = 1, 'Admin reemplaza el desglose');
select pg_temp.assert_true(pg_temp.breakdown('fa272000-0000-4000-8000-000000000001') = 'ADMIN', 'desglose de Admin guardado');

-- Bloqueados: Ventas creador, otra empresa, usuario inactivo y cotización ya aprobada.
select pg_temp.expect_error($$select pg_temp.call_as('fa270000-0000-4000-8000-000000000003', 'fa272000-0000-4000-8000-000000000001', 'VENTAS')$$, 'No tienes permiso');
select pg_temp.expect_error($$select pg_temp.call_as('fa270000-0000-4000-8000-000000000004', 'fa272000-0000-4000-8000-000000000001', 'OTRA')$$, 'No tienes permiso');
select pg_temp.expect_error($$select pg_temp.call_as('fa270000-0000-4000-8000-000000000005', 'fa272000-0000-4000-8000-000000000001', 'INACTIVO')$$, 'No tienes permiso');
select pg_temp.expect_error($$select pg_temp.call_as('fa270000-0000-4000-8000-000000000001', 'fa272000-0000-4000-8000-000000000002', 'APROBADA-PRICING')$$, 'No tienes permiso');
select pg_temp.expect_error($$select pg_temp.call_as('fa270000-0000-4000-8000-000000000003', 'fa272000-0000-4000-8000-000000000002', 'APROBADA-VENTAS')$$, 'No tienes permiso');

reset role;
select pg_temp.assert_true(pg_temp.breakdown('fa272000-0000-4000-8000-000000000001') = 'ADMIN', 'rechazos no cambian el desglose pendiente');
select pg_temp.assert_true(pg_temp.breakdown('fa272000-0000-4000-8000-000000000002') = 'APROBADA', 'rechazos no cambian el desglose aprobado');

-- Permisos de EXECUTE sin cambios: sin anon, con authenticated.
select pg_temp.assert_true(not has_function_privilege('anon', 'public.replace_agent_quote_container_rates(uuid,jsonb)', 'EXECUTE'), 'anon sin EXECUTE');
select pg_temp.assert_true(has_function_privilege('authenticated', 'public.replace_agent_quote_container_rates(uuid,jsonb)', 'EXECUTE'), 'authenticated con EXECUTE');

rollback;
select 'agent_quote_container_rates_authorization: OK' as result;
