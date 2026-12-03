\set ON_ERROR_STOP on
-- FLOW-083: guardado atómico de tarifas de agente. Ejecutar en una base local con
-- todas las migraciones. Todo ocurre dentro de una transacción con rollback.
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
values ('fa830000-0000-4000-8000-000000000009', 'aq-save-other', 'AQ otra empresa');
insert into auth.users(id, aud, role, email, raw_user_meta_data) values
  ('fa830000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'aq-pricing@test.local', '{}'),
  ('fa830000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'aq-sales@test.local', '{}'),
  ('fa830000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'aq-other@test.local', '{}');
update public.profiles set
  rol = case when id = 'fa830000-0000-4000-8000-000000000002' then 'Ventas'::public.user_role else 'Pricing'::public.user_role end,
  status = 'Aprobado', is_active = true,
  tenant_id = case when id = 'fa830000-0000-4000-8000-000000000003'
    then 'fa830000-0000-4000-8000-000000000009'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end
where id::text like 'fa830000-%';

insert into public.agents(id, name, tenant_id) values
  ('fa831000-0000-4000-8000-000000000001', 'Agente AQ', '00000000-0000-4000-8000-000000000001'),
  ('fa831000-0000-4000-8000-000000000009', 'Agente otra empresa', 'fa830000-0000-4000-8000-000000000009');

-- 1 pendiente con 2 tipos de contenedor, 2 pricing aprobado, 3 de otra empresa.
insert into public.quotations(id, quotation_number, quote_type, status, created_by, tenant_id) values
  ('fa832000-0000-4000-8000-000000000001', 'TEST-AQ-1', 'FCL', 'Pendiente de Fijar Precios', 'fa830000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('fa832000-0000-4000-8000-000000000002', 'TEST-AQ-2', 'FCL', 'Pendiente de Fijar Precios', 'fa830000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('fa832000-0000-4000-8000-000000000003', 'TEST-AQ-3', 'FCL', 'Pendiente de Fijar Precios', 'fa830000-0000-4000-8000-000000000003', 'fa830000-0000-4000-8000-000000000009');
update public.quotations set status = 'Pricing Aprobado' where id = 'fa832000-0000-4000-8000-000000000002';
insert into public.quotation_containers(id, quotation_id, container_type_name, quantity, tenant_id) values
  ('fa833000-0000-4000-8000-000000000001', 'fa832000-0000-4000-8000-000000000001', '40HC', 2, '00000000-0000-4000-8000-000000000001'),
  ('fa833000-0000-4000-8000-000000000002', 'fa832000-0000-4000-8000-000000000001', '20GP', 1, '00000000-0000-4000-8000-000000000001'),
  ('fa833000-0000-4000-8000-000000000003', 'fa832000-0000-4000-8000-000000000002', '40HC', 1, '00000000-0000-4000-8000-000000000001');
-- Tarifa ya seleccionada (fixture como postgres; el guard solo aplica a authenticated).
insert into public.agent_quotes(id, quotation_id, agente_nombre, carrier, ocean_freight, costo, is_selected, valid_until, tenant_id) values
  ('fa834000-0000-4000-8000-000000000001', 'fa832000-0000-4000-8000-000000000001', 'Agente seleccionado', 'OLD', 900, 900, true, current_date + 5, '00000000-0000-4000-8000-000000000001'),
  ('fa834000-0000-4000-8000-000000000002', 'fa832000-0000-4000-8000-000000000002', 'Agente aprobado', 'APR', 800, 800, true, current_date + 5, '00000000-0000-4000-8000-000000000001');

create function pg_temp.quote(freight numeric, agent text default 'fa831000-0000-4000-8000-000000000001') returns jsonb language sql as $$
  select jsonb_build_object('agent_id', agent, 'agente_nombre', 'Agente AQ', 'ocean_freight', freight,
    'mbl_fee', 50, 'mbl_quantity', 1, 'profit_per_container', 25, 'moneda', 'USD', 'carrier', 'NEW',
    'transit_time', '12', 'valid_until', (current_date + 30)::text, 'free_days_destination', 14)
$$;
create function pg_temp.rates(r40 numeric, r20 numeric) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('quotation_container_id', 'fa833000-0000-4000-8000-000000000001', 'container_type_name', '40HC', 'quantity', 2, 'ocean_freight', r40),
    jsonb_build_object('quotation_container_id', 'fa833000-0000-4000-8000-000000000002', 'container_type_name', '20GP', 'quantity', 1, 'ocean_freight', r20))
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'fa830000-0000-4000-8000-000000000001', true);

-- Alta con desglose: tarifa + 2 líneas + actividad, sin motivo.
select set_config('aq.new_id', (public.save_agent_quote(
  'fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(2500), pg_temp.rates(1000, 500))).id::text, true);
select pg_temp.assert_true((select count(*) = 2 and sum(total_ocean_freight) = 2500
  from public.agent_quote_container_rates where agent_quote_id = current_setting('aq.new_id')::uuid), 'alta guarda desglose y totales calculados');
select pg_temp.assert_true((select not is_selected and mbl_quantity = 1 and moneda = 'USD' and free_days_destination = 14
  from public.agent_quotes where id = current_setting('aq.new_id')::uuid), 'alta no selecciona y normaliza campos');
reset role;
select pg_temp.assert_true((select count(*) = 1 from public.activity_logs
  where entity_id = current_setting('aq.new_id')::uuid and action = 'agent_quote_created'), 'alta registra actividad');
select pg_temp.assert_true((select count(*) = 0 from public.quotation_change_logs
  where quotation_id = 'fa832000-0000-4000-8000-000000000001'), 'alta sin motivo no crea historial de cambio');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fa830000-0000-4000-8000-000000000001', true);

-- Validaciones: ninguna deja filas.
select set_config('aq.before', (select count(*)::text from public.agent_quotes where quotation_id = 'fa832000-0000-4000-8000-000000000001'), true);
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(2600), pg_temp.rates(1000, 500))$$, 'no coincide con el desglose');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(2000), pg_temp.rates(1000, 0))$$, 'costo mayor a cero para cada tipo');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(0), null)$$, 'mayor a cero');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(1000) - 'agent_id' - 'agente_nombre', null)$$, 'Selecciona el agente');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(1000, 'fa831000-0000-4000-8000-000000000009'), null)$$, 'no existe en esta empresa');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(1000) || '{"mbl_quantity": 1.5}', null)$$, 'número entero');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(1000), jsonb_build_array(jsonb_build_object('quotation_container_id', 'fa833000-0000-4000-8000-000000000003', 'container_type_name', '40HC', 'quantity', 1, 'ocean_freight', 1000)))$$, 'no pertenece a esta cotización');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000002', null, pg_temp.quote(1000), null)$$, 'Pendiente de Fijar Precios');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000003', null, pg_temp.quote(1000), null)$$, 'No tienes permiso');
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', 'fa834000-0000-4000-8000-000000000002', pg_temp.quote(1000), null)$$, 'no pertenece a esta cotización');
select pg_temp.assert_true((select count(*)::text = current_setting('aq.before') from public.agent_quotes where quotation_id = 'fa832000-0000-4000-8000-000000000001'), 'validaciones no dejan tarifas');

-- Editar la tarifa seleccionada exige motivo y actualiza la cotización en la misma transacción.
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', 'fa834000-0000-4000-8000-000000000001', pg_temp.quote(2500), pg_temp.rates(1000, 500))$$, 'Registra el motivo');
select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', 'fa834000-0000-4000-8000-000000000001',
  pg_temp.quote(2500), pg_temp.rates(1000, 500), 'Naviera confirmó nueva tarifa', 'selected_agent_quote_updated');
select pg_temp.assert_true((select is_selected and carrier = 'NEW' and ocean_freight = 2500 from public.agent_quotes
  where id = 'fa834000-0000-4000-8000-000000000001'), 'edición conserva selección y guarda importes');
reset role;
select pg_temp.assert_true((select preferred_carrier = 'NEW' and transit_time = '12' and valid_until = current_date + 30
  from public.quotations where id = 'fa832000-0000-4000-8000-000000000001'), 'edición de seleccionada actualiza la cotización');
select pg_temp.assert_true((select count(*) = 1 from public.quotation_change_logs
  where quotation_id = 'fa832000-0000-4000-8000-000000000001' and change_type = 'selected_agent_quote_updated'
    and reason = 'Naviera confirmó nueva tarifa' and changed_by = 'fa830000-0000-4000-8000-000000000001'), 'motivo registrado una vez');
select pg_temp.assert_true((select count(*) = 1 from public.activity_logs
  where entity_id = 'fa834000-0000-4000-8000-000000000001' and action = 'selected_agent_quote_updated'
    and metadata->>'previousFreight' = '900' and metadata->>'newFreight' = '2500'), 'actividad con costo anterior y nuevo');

-- Atomicidad: si falla el desglose después de escribir la tarifa, nada persiste.
create function public.aq_test_fail_rates() returns trigger language plpgsql as $$
begin raise exception 'AQ forced rate failure'; end;
$$;
create trigger aq_test_fail_rates before insert on public.agent_quote_container_rates
  for each row execute function public.aq_test_fail_rates();
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fa830000-0000-4000-8000-000000000001', true);
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', 'fa834000-0000-4000-8000-000000000001',
  pg_temp.quote(3100) || '{"carrier": "FAIL"}', pg_temp.rates(1300, 500), 'Intento fallido', 'selected_agent_quote_updated')$$, 'AQ forced rate failure');
reset role;
drop trigger aq_test_fail_rates on public.agent_quote_container_rates;
drop function public.aq_test_fail_rates();
select pg_temp.assert_true((select carrier = 'NEW' and ocean_freight = 2500 from public.agent_quotes
  where id = 'fa834000-0000-4000-8000-000000000001'), 'fallo revierte la tarifa');
select pg_temp.assert_true((select count(*) = 2 and sum(total_ocean_freight) = 2500 from public.agent_quote_container_rates
  where agent_quote_id = 'fa834000-0000-4000-8000-000000000001'), 'fallo conserva el desglose anterior');
select pg_temp.assert_true((select preferred_carrier = 'NEW' from public.quotations
  where id = 'fa832000-0000-4000-8000-000000000001'), 'fallo no cambia la cotización');
select pg_temp.assert_true((select count(*) = 0 from public.quotation_change_logs where reason = 'Intento fallido'), 'fallo no deja motivo');

-- Ventas no gestiona tarifas, ni por la RPC nueva ni por el reemplazo de desglose.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fa830000-0000-4000-8000-000000000002', true);
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, pg_temp.quote(1000), null)$$, 'No tienes permiso');
select pg_temp.expect_error($$select public.replace_agent_quote_container_rates('fa834000-0000-4000-8000-000000000001', '[]'::jsonb)$$, 'No tienes permiso');

-- Pricing tampoco reemplaza desglose de una cotización ya aprobada (antes bastaba con poder consultarla).
select set_config('request.jwt.claim.sub', 'fa830000-0000-4000-8000-000000000001', true);
select pg_temp.expect_error($$select public.replace_agent_quote_container_rates('fa834000-0000-4000-8000-000000000002', '[]'::jsonb)$$, 'No tienes permiso');

-- Anónimo sin acceso.
reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.expect_error($$select public.save_agent_quote('fa832000-0000-4000-8000-000000000001', null, '{}'::jsonb, null)$$, 'permission denied');
reset role;

rollback;
select 'atomic_agent_quote_save: OK' as result;
