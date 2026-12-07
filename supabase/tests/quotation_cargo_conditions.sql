\set ON_ERROR_STOP on
-- Synthetic fixtures only. Execute on an isolated local stack and roll back.
begin;
create function pg_temp.assert_true(value boolean, message text) returns void language plpgsql as $$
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
insert into auth.users(id,aud,role,email,raw_user_meta_data)
values ('d6120000-0000-4000-8000-000000000001','authenticated','authenticated','cargo-conditions@test.local','{}');
update public.profiles set rol='Ventas',status='Aprobado',is_active=true,
 tenant_id='00000000-0000-4000-8000-000000000001'
where id='d6120000-0000-4000-8000-000000000001';
insert into public.clientes(id,nombre,tenant_id)
values ('d6120000-0000-4000-8000-000000000002','Cliente ficticio condiciones','00000000-0000-4000-8000-000000000001');

select pg_temp.assert_true(not has_function_privilege('authenticated','public.create_quotation_with_child_lines_aud01_internal(jsonb,jsonb,jsonb,jsonb)','EXECUTE'),'Internal create remains private');
select pg_temp.assert_true(not has_function_privilege('authenticated','public.replace_quotation_child_lines_aud01_internal(uuid,boolean,jsonb,boolean,jsonb,boolean,jsonb)','EXECUTE'),'Internal replace remains private');
select pg_temp.assert_true(not (select prosecdef from pg_proc where oid='public.save_quotation_edit(uuid,text,jsonb,boolean,jsonb,boolean,jsonb,boolean,jsonb,boolean,bigint,text)'::regprocedure),'Edit remains security invoker');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"d6120000-0000-4000-8000-000000000001","role":"authenticated"}',true);

-- Creación con condiciones y línea no apilable; la fecha se guarda como DATE.
select * from public.create_quotation_with_child_lines(
 '{"id":"d6120000-0000-4000-8000-000000000003","cliente_id":"d6120000-0000-4000-8000-000000000002","service_product":"other_origin_lcl","quote_type":"LCL","tipo_transporte":"Marítima","incoterm":"EXW","status":"Borrador","commodity":"Resina","cargo_ready_date":"2026-12-20","dangerous_goods":true,"dg_un_numbers":"UN1866","dg_imo_class":"3","dg_packing_group":"III"}',
 '[]','[{"quantity":2,"package_type":"Pallet","length":1,"width":1,"height":1,"dimension_unit":"m","weight_lbs":500,"ft3":70.6,"cbm":2,"stackable":false},{"quantity":1,"package_type":"Caja","length":0.5,"width":0.5,"height":0.5,"dimension_unit":"m","weight_lbs":20,"ft3":4.4,"cbm":0.125}]','[]');
select pg_temp.assert_true((select cargo_ready_date=date '2026-12-20' and dangerous_goods and dg_un_numbers='UN1866'
  and dg_imo_class='3' and dg_packing_group='III' from public.quotations where id='d6120000-0000-4000-8000-000000000003'),'Create persists cargo conditions');
select pg_temp.assert_true((select array_agg(stackable order by cbm desc) = array[false,null]::boolean[] from public.quotation_cargo_lines
  where quotation_id='d6120000-0000-4000-8000-000000000003'),'Create persists stackable per line, null when unknown');

-- La base rechaza formatos inválidos y detalles IMO sin carga peligrosa.
select pg_temp.expect_error($cmd$select * from public.create_quotation_with_child_lines(
 '{"cliente_id":"d6120000-0000-4000-8000-000000000002","service_product":"other_origin_lcl","quote_type":"LCL","tipo_transporte":"Marítima","status":"Borrador","commodity":"X","dangerous_goods":false,"dg_un_numbers":"UN1866"}','[]','[]','[]')$cmd$,'23514');
select pg_temp.expect_error($cmd$select * from public.create_quotation_with_child_lines(
 '{"cliente_id":"d6120000-0000-4000-8000-000000000002","service_product":"other_origin_lcl","quote_type":"LCL","tipo_transporte":"Marítima","status":"Borrador","commodity":"X","dangerous_goods":true,"dg_un_numbers":"1866"}','[]','[]','[]')$cmd$,'23514');
select pg_temp.expect_error($cmd$select * from public.create_quotation_with_child_lines(
 '{"cliente_id":"d6120000-0000-4000-8000-000000000002","service_product":"other_origin_lcl","quote_type":"LCL","tipo_transporte":"Marítima","status":"Borrador","commodity":"X","dangerous_goods":true,"dg_imo_class":"10"}','[]','[]','[]')$cmd$,'23514');

-- Edición: cambia condiciones y reemplaza líneas con apilable.
select public.save_quotation_edit(
  p_quotation_id => 'd6120000-0000-4000-8000-000000000003', p_expected_status => 'Borrador',
  p_quotation_data => '{"cargo_ready_date":null,"dangerous_goods":false,"dg_un_numbers":null,"dg_imo_class":null,"dg_packing_group":null}',
  p_replace_cargo => true,
  p_cargo_lines => '[{"quantity":3,"package_type":"Caja","length":1,"width":1,"height":1,"dimension_unit":"m","weight_lbs":10,"ft3":105.9,"cbm":3,"stackable":true}]');
select pg_temp.assert_true((select cargo_ready_date is null and dangerous_goods is false and dg_un_numbers is null
  from public.quotations where id='d6120000-0000-4000-8000-000000000003'),'Edit persists cleared conditions');
select pg_temp.assert_true((select count(*)=1 and bool_and(stackable) from public.quotation_cargo_lines
  where quotation_id='d6120000-0000-4000-8000-000000000003'),'Edit replaces cargo lines with stackable');
select public.save_quotation_edit('d6120000-0000-4000-8000-000000000003','Borrador','{"observaciones":"Sin cambios de carga"}');
select pg_temp.assert_true((select dangerous_goods is false from public.quotations where id='d6120000-0000-4000-8000-000000000003'),'Unrelated edit preserves conditions');
select pg_temp.expect_error($cmd$select public.save_quotation_edit('d6120000-0000-4000-8000-000000000003','Borrador','{"dg_un_numbers":"UN1866"}')$cmd$,'23514');
reset role;
rollback;
