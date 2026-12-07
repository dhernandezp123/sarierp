\set ON_ERROR_STOP on
-- Ejecutar en una base local con todas las migraciones. Ningún fixture persiste.
begin;
create function pg_temp.assert_true(value boolean, message text) returns void language plpgsql as $$
begin if not coalesce(value, false) then raise exception 'ASSERTION FAILED: %', message; end if; end;
$$;
create function pg_temp.expect_error(command text, expected text) returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then if position(expected in sqlerrm) > 0 then return; end if; raise; end;
  raise exception 'Expected error containing %', expected;
end;
$$;
insert into public.tenants(id, slug, name)
values('fd030000-0000-4000-8000-000000000009', 'dthc-other-test', 'DTHC otra empresa');
insert into auth.users(id, aud, role, email, raw_user_meta_data) values
  ('fd030000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'dthc-pricing@test.local', '{}'),
  ('fd030000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'dthc-sales@test.local', '{}'),
  ('fd030000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'dthc-other@test.local', '{}');
update public.profiles set rol = case when id::text like '%0001' then 'Pricing'::public.user_role else 'Ventas'::public.user_role end,
  status = 'Aprobado', is_active = true, tenant_id = '00000000-0000-4000-8000-000000000001'
where id in ('fd030000-0000-4000-8000-000000000001', 'fd030000-0000-4000-8000-000000000002');
update public.profiles set rol='Pricing', status='Aprobado', is_active=true,
  tenant_id='fd030000-0000-4000-8000-000000000009' where id='fd030000-0000-4000-8000-000000000003';
insert into public.carrier_catalog(tenant_id, code, name, type, bg_color, text_color)
select '00000000-0000-4000-8000-000000000001', code, code || ' TEST', 'ocean', '#000000', '#FFFFFF'
from unnest(array['DTHC-A', 'DTHC-B', 'DTHC-C']) code;
insert into public.carrier_catalog(tenant_id, code, name, type, bg_color, text_color)
values('fd030000-0000-4000-8000-000000000009', 'DTHC-A', 'Otra empresa', 'ocean', '#000000', '#FFFFFF');
insert into public.container_types(id, name) values
  ('fd031000-0000-4000-8000-000000000001', 'DTHC TEST 40HC'),
  ('fd031000-0000-4000-8000-000000000002', 'DTHC TEST 20');
insert into public.ports(id, name, type) values('fd032000-0000-4000-8000-000000000001', 'DTHC PUERTO TEST', 'Puerto');
insert into public.quotations(id, quotation_number, quote_type, status, puerto_destino, created_by, tenant_id)
select ('fd033000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'TEST-DTHC-' || n,
  'FCL', 'Pendiente de Fijar Precios', 'DTHC PUERTO TEST', 'fd030000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001' from generate_series(1, 7) n;
insert into public.quotations(id, quotation_number, quote_type, status, created_by, tenant_id)
values('fd033000-0000-4000-8000-000000000008', 'TEST-DTHC-OTHER', 'FCL', 'Pendiente de Fijar Precios',
  'fd030000-0000-4000-8000-000000000003', 'fd030000-0000-4000-8000-000000000009');
insert into public.quotation_containers(quotation_id, container_type_id, container_type_name, quantity, tenant_id)
select q.id, c.id, c.name, case when c.name like '%40HC' then 2 else 1 end,
  '00000000-0000-4000-8000-000000000001'
from public.quotations q cross join public.container_types c
where q.id::text like 'fd033000-%' and q.tenant_id='00000000-0000-4000-8000-000000000001'
  and c.id::text like 'fd031000-%';
insert into public.agent_quotes(id, quotation_id, agente_nombre, carrier, ocean_freight, is_selected, tenant_id)
select ('fd034000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  ('fd033000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  'Agente DTHC', 'DTHC-A TEST', 1000, false, '00000000-0000-4000-8000-000000000001'
from generate_series(1, 7) n;
insert into public.agent_quotes(id, quotation_id, agente_nombre, carrier, ocean_freight, is_selected, tenant_id)
values('fd034000-0000-4000-8000-000000000008', 'fd033000-0000-4000-8000-000000000001', 'Agente B', 'DTHC-B', 1200, false, '00000000-0000-4000-8000-000000000001'),
  ('fd034000-0000-4000-8000-000000000009', 'fd033000-0000-4000-8000-000000000001', 'Agente C', 'DTHC-C', 1300, false, '00000000-0000-4000-8000-000000000001');
insert into public.carrier_dthc_rates(tenant_id, carrier_code, container_type_id, port_id, cost_amount, tax_rate, valid_from, valid_until)
values
  ('00000000-0000-4000-8000-000000000001', 'DTHC-A', 'fd031000-0000-4000-8000-000000000001', null, 100, 0, current_date-1, current_date+1),
  ('00000000-0000-4000-8000-000000000001', 'DTHC-A', 'fd031000-0000-4000-8000-000000000001', 'fd032000-0000-4000-8000-000000000001', 150, 15, current_date-1, current_date+1),
  ('00000000-0000-4000-8000-000000000001', 'DTHC-A', 'fd031000-0000-4000-8000-000000000002', null, 80, 0, current_date-1, current_date+1),
  ('00000000-0000-4000-8000-000000000001', 'DTHC-B', 'fd031000-0000-4000-8000-000000000001', null, 200, 0, current_date-1, current_date+1),
  ('00000000-0000-4000-8000-000000000001', 'DTHC-B', 'fd031000-0000-4000-8000-000000000002', null, 90, 0, current_date-1, current_date+1),
  ('fd030000-0000-4000-8000-000000000009', 'DTHC-A', 'fd031000-0000-4000-8000-000000000001', null, 999, 0, current_date-1, current_date+1);
-- Cargo manual anterior a la primera selección: se conserva completo.
insert into public.pricing_items(quotation_id, item_type, description, cost_amount, sale_amount, quantity,
  taxable, tax_rate, tax_amount, total_amount, currency, supplier, notes, tenant_id)
values('fd033000-0000-4000-8000-000000000002', 'Destino', 'DTHC manual', 123, 130, 3, true, 15, 58.5, 448.5,
  'USD', 'Naviera manual', 'No tocar', '00000000-0000-4000-8000-000000000001');
create temp table manual_before as select to_jsonb(pi) as row from public.pricing_items pi where quotation_id = 'fd033000-0000-4000-8000-000000000002';
grant select on manual_before to authenticated;

insert into public.agent_quotes(id, quotation_id, agente_nombre, carrier, ocean_freight, is_selected, tenant_id)
values ('fd034000-0000-4000-8000-000000000010', 'fd033000-0000-4000-8000-000000000002',
  'Agente reemplazo', 'DTHC-B', 1200, false, '00000000-0000-4000-8000-000000000001');

create function pg_temp.replace_manual_dthc() returns text language sql as $$
  select dthc_warning from public.select_agent_quote_with_dthc(
    'fd033000-0000-4000-8000-000000000002', 'fd034000-0000-4000-8000-000000000010',
    '[{"item_type":"Flete","description":"Ocean Freight","cost_amount":1200,"sale_amount":1200,"quantity":1,"currency":"USD"}]',
    'Confirmar reemplazo DTHC manual', true);
$$;

create function pg_temp.choose(n integer, agent integer default null) returns text language plpgsql as $$
declare warning text;
begin
  select dthc_warning into warning from public.select_agent_quote_with_dthc(
    ('fd033000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
    ('fd034000-0000-4000-8000-' || lpad(coalesce(agent,n)::text, 12, '0'))::uuid,
    '[{"item_type":"Flete","description":"Ocean Freight","cost_amount":1000,"sale_amount":1100,"quantity":1,"currency":"USD","taxable":false,"tax_rate":0,"tax_amount":0,"total_amount":1100}]',
    'Prueba DTHC');
  return warning;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fd030000-0000-4000-8000-000000000001', true);
select pg_temp.assert_true(pg_temp.choose(1) is null, 'Carga inicial sin advertencias');
select pg_temp.assert_true((select count(*)=2 and sum(cost_amount*quantity)=380 and bool_and(cost_amount=sale_amount)
  from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000001' and description like 'DTHC%'), 'Multicontenedor, prioridad de puerto y venta al costo');
select pg_temp.assert_true((select tax_amount=45 and total_amount=345 from public.pricing_items
  where quotation_id='fd033000-0000-4000-8000-000000000001' and description like '%40HC'), 'ISV explícito del catálogo');
create temp table auto_ids as select pricing_item_id from public.pricing_dthc_sources where quotation_id='fd033000-0000-4000-8000-000000000001';
select pg_temp.assert_true(pg_temp.choose(1) is null, 'Reintento sin advertencias');
select pg_temp.assert_true((select count(*)=2 from public.pricing_dthc_sources where quotation_id='fd033000-0000-4000-8000-000000000001'
  and pricing_item_id in(select pricing_item_id from auto_ids)), 'Reintento sin duplicar ni reemplazar IDs');
select pg_temp.assert_true(pg_temp.choose(1,8) is null, 'Cambio de naviera');
select pg_temp.assert_true((select count(*)=2 and sum(cost_amount*quantity)=490 and bool_and(supplier='DTHC-B')
  from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000001' and description like 'DTHC%' and deleted_at is null), 'Costo de nueva naviera');
select pg_temp.assert_true(pg_temp.choose(1,9) is not null, 'Falta de tarifa genera aviso');
select pg_temp.assert_true(not exists(select 1 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000001' and description like 'DTHC%' and deleted_at is null), 'No deja cargos automáticos de la naviera anterior');
select pg_temp.assert_true(pg_temp.choose(2) like '%manuales%', 'Aviso de DTHC manual');
select pg_temp.assert_true((select to_jsonb(pi)=b.row from public.pricing_items pi cross join manual_before b
  where pi.quotation_id='fd033000-0000-4000-8000-000000000002' and pi.description='DTHC manual'), 'DTHC manual intacto');
update public.carrier_dthc_rates set active=false where carrier_code='DTHC-B' and container_type_id='fd031000-0000-4000-8000-000000000002';
select pg_temp.expect_error('select pg_temp.replace_manual_dthc()', 'Se conservó el DTHC anterior');
select pg_temp.assert_true((select is_selected from public.agent_quotes where id='fd034000-0000-4000-8000-000000000002'),
  'Si falta cobertura, conserva el agente anterior');
select pg_temp.assert_true((select to_jsonb(pi)=b.row from public.pricing_items pi cross join manual_before b
  where pi.quotation_id='fd033000-0000-4000-8000-000000000002' and pi.description='DTHC manual'), 'Si falta cobertura, conserva el cargo anterior');
update public.carrier_dthc_rates set active=true where carrier_code='DTHC-B' and container_type_id='fd031000-0000-4000-8000-000000000002';
select pg_temp.assert_true(pg_temp.replace_manual_dthc() is null, 'Reemplazo explícito con cobertura');
select pg_temp.assert_true((select count(*)=2 and sum(cost_amount*quantity)=490
  and bool_and(cost_amount=sale_amount and supplier='DTHC-B') from public.pricing_items
  where quotation_id='fd033000-0000-4000-8000-000000000002' and description like 'DTHC%' and deleted_at is null),
  'Solo quedan los DTHC de la nueva naviera, al costo');
select pg_temp.assert_true(pg_temp.replace_manual_dthc() is null, 'Reintento de reemplazo');
select pg_temp.assert_true((select count(*)=2 from public.pricing_dthc_sources
  where quotation_id='fd033000-0000-4000-8000-000000000002'), 'Reintento sin duplicar');
select pg_temp.choose(3);
update public.pricing_items set sale_amount=175, notes='Venta excepcional', total_amount=402.5
  where quotation_id='fd033000-0000-4000-8000-000000000003' and description like '%40HC';
select pg_temp.assert_true(pg_temp.choose(3) like '%ajustes manuales%', 'Detecta ajuste manual');
select pg_temp.assert_true((select sale_amount=175 and notes='Venta excepcional' and total_amount=402.5 from public.pricing_items
  where quotation_id='fd033000-0000-4000-8000-000000000003' and description like '%40HC'), 'Preserva venta, notas y total');
select pg_temp.choose(4);
update public.quotation_containers set quantity=3 where quotation_id='fd033000-0000-4000-8000-000000000004' and container_type_name like '%40HC';
select pg_temp.assert_true(pg_temp.choose(4) is null, 'Cambio de cantidad');
select pg_temp.assert_true((select quantity=3 and total_amount=517.5 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000004' and description like '%40HC'), 'Usa cantidad real y recalcula ISV');
-- El catálogo no modifica snapshots ya aplicados por sí solo.
update public.carrier_dthc_rates set cost_amount=160 where carrier_code='DTHC-A' and port_id is not null;
select pg_temp.assert_true((select cost_amount=150 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000004' and description like '%40HC'), 'Cambiar catálogo no altera cotización existente');
select pg_temp.assert_true((select count(*)=5 from public.carrier_dthc_rates), 'RLS oculta tarifas de otra empresa');
select pg_temp.expect_error('select pg_temp.choose(8)', 'no disponible');
select pg_temp.expect_error($cmd$insert into public.carrier_dthc_rates(carrier_code,container_type_id,cost_amount,valid_from,valid_until)
  values('DTHC-A','fd031000-0000-4000-8000-000000000001',10,current_date,current_date+2)$cmd$, 'vigencia superpuesta');
select pg_temp.expect_error($cmd$insert into public.carrier_dthc_rates(tenant_id,carrier_code,container_type_id,cost_amount,valid_from,valid_until)
  values('fd030000-0000-4000-8000-000000000009','DTHC-A','fd031000-0000-4000-8000-000000000001',10,current_date,current_date+2)$cmd$, 'otra empresa');
-- Cobertura incompleta: no carga parcialmente los DTHC de una cotización.
update public.carrier_dthc_rates set active=false where carrier_code='DTHC-A' and container_type_id='fd031000-0000-4000-8000-000000000002';
select pg_temp.assert_true(pg_temp.choose(5) is not null, 'Aviso por contenedor sin tarifa');
select pg_temp.assert_true(not exists(select 1 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000005' and description like 'DTHC%'), 'Sin carga parcial');
-- Vencimiento y fecha futura no se consideran tarifas vigentes.
update public.carrier_dthc_rates set valid_from=current_date-4, valid_until=current_date-2 where carrier_code='DTHC-A' and container_type_id='fd031000-0000-4000-8000-000000000001';
select pg_temp.assert_true(pg_temp.choose(6) is not null, 'No usa tarifas vencidas');
update public.carrier_dthc_rates set valid_from=current_date+2, valid_until=current_date+4 where carrier_code='DTHC-A' and container_type_id='fd031000-0000-4000-8000-000000000001';
select pg_temp.assert_true(pg_temp.choose(6) is not null, 'No usa tarifas futuras');
update public.carrier_dthc_rates set valid_from=current_date-1, valid_until=current_date+1, active=true where carrier_code='DTHC-A';

-- Un error al insertar DTHC revierte también selección del agente y flete.
reset role;
create function pg_temp.reject_dthc() returns trigger language plpgsql as $$
begin
  if new.quotation_id='fd033000-0000-4000-8000-000000000007' and new.description like 'DTHC%' then
    raise exception 'DTHC test rollback';
  end if;
  return new;
end;
$$;
create trigger test_reject_dthc before insert on public.pricing_items for each row execute function pg_temp.reject_dthc();
set local role authenticated;
select pg_temp.expect_error('select pg_temp.choose(7)', 'DTHC test rollback');
select pg_temp.assert_true(not exists(select 1 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000007'), 'Rollback de cargos');
select pg_temp.assert_true((select not is_selected from public.agent_quotes where id='fd034000-0000-4000-8000-000000000007'), 'Rollback de selección');
update public.quotations set quote_type='LCL' where id='fd033000-0000-4000-8000-000000000007';
select pg_temp.assert_true(pg_temp.choose(7) is null, 'LCL no consulta DTHC');
select pg_temp.assert_true(not exists(select 1 from public.pricing_items where quotation_id='fd033000-0000-4000-8000-000000000007' and description like 'DTHC%'), 'No carga DTHC en LCL');
select set_config('request.jwt.claim.sub', 'fd030000-0000-4000-8000-000000000002', true);
select pg_temp.expect_error('select pg_temp.choose(1)', 'No tienes permiso');
reset role;
select set_config('request.jwt.claim.sub', '', true);
update public.profiles set is_active=false where id='fd030000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'fd030000-0000-4000-8000-000000000001', true);
select pg_temp.expect_error('select pg_temp.choose(1)', 'No tienes permiso');
set local role anon;
select pg_temp.expect_error('select pg_temp.choose(1)', 'permission denied');
reset role;
rollback;
