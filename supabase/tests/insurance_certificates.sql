\set ON_ERROR_STOP on
-- Synthetic, isolated fixtures only. No real quotation or certificate is migrated.
begin;
create function pg_temp.ok(value boolean, message text) returns void language plpgsql as $$
begin if not coalesce(value,false) then raise exception 'ASSERTION FAILED: %',message; end if; end $$;
create function pg_temp.expect_error(command text, expected text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then
    if position(expected in sqlerrm)>0 then return; end if; raise;
  end;
  raise exception 'Expected failure: %',command;
end $$;
insert into public.tenants(id,slug,name) values ('fc151000-0000-4000-8000-000000000099','insurance-test-other','Insurance other');
insert into auth.users(id,aud,role,email,raw_user_meta_data)
select ('fc151000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'authenticated','authenticated','insurance-'||n||'@example.invalid','{}'::jsonb from generate_series(1,3) n;
update public.profiles set rol=case when id='fc151000-0000-4000-8000-000000000002' then 'Ventas'::public.user_role else 'Pricing'::public.user_role end,
  status='Aprobado',is_active=true,tenant_id=case when id='fc151000-0000-4000-8000-000000000003' then 'fc151000-0000-4000-8000-000000000099'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end
where id::text like 'fc151000-%';
insert into public.clientes(id,nombre,tenant_id) values ('fc152000-0000-4000-8000-000000000001','Insurance synthetic','00000000-0000-4000-8000-000000000001');
insert into public.quotations(id,cliente_id,created_by,status,quotation_number,service_product,quote_type,commercial_value,tenant_id) values
('fc153000-0000-4000-8000-000000000001','fc152000-0000-4000-8000-000000000001','fc151000-0000-4000-8000-000000000001','Pendiente de Fijar Precios','INSURANCE-TEST','other_origin_fcl','FCL',222456.37,'00000000-0000-4000-8000-000000000001'),
('fc153000-0000-4000-8000-000000000002','fc152000-0000-4000-8000-000000000001','fc151000-0000-4000-8000-000000000001','Ganada','INSURANCE-LOCKED','other_origin_fcl','FCL',222456.37,'00000000-0000-4000-8000-000000000001');
insert into public.pricing_items(id,quotation_id,item_type,description,quantity,cost_amount,sale_amount,total_amount,currency,tenant_id) values
('fc154000-0000-4000-8000-000000000001','fc153000-0000-4000-8000-000000000001','Flete','Ocean Freight',5,8520,8750,43750,'USD','00000000-0000-4000-8000-000000000001'),
('fc154000-0000-4000-8000-000000000002','fc153000-0000-4000-8000-000000000001','Destino','DTHC',5,350,350,1750,'USD','00000000-0000-4000-8000-000000000001'),
('fc154000-0000-4000-8000-000000000003','fc153000-0000-4000-8000-000000000001','Seguro','Old certificate 2',1,502.89,721.54,829.77,'USD','00000000-0000-4000-8000-000000000001'),
('fc154000-0000-4000-8000-000000000004','fc153000-0000-4000-8000-000000000001','Seguro','Old certificate 3',1,313.48,449.77,517.24,'USD','00000000-0000-4000-8000-000000000001');
create function pg_temp.certs() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id',id,'description',reference,'certificate',jsonb_build_object('version',1,
    'invoiceReference',reference,'blReference',reference||'-BL','containerCount',containers,'invoiceValue',invoice,
    'freightCost',containers*8520,'freightSale',containers*8750,'costRatePercent',0.28,'saleRatePercent',0.4,
    'taxable',true,'taxRatePercent',15,'includeAdditionalExpenses',true,'includeOperationalExpenses',false,'declarationBasis','unconfirmed')) order by reference)
  from (values ('fc154000-0000-4000-8000-000000000003','INV-2',3,137035.77::numeric),('fc154000-0000-4000-8000-000000000004','INV-3',2,85420.60::numeric)) v(id,reference,containers,invoice)
$$;
create function pg_temp.items() returns jsonb language sql as $$
 select jsonb_agg(to_jsonb(p) order by p.id) from public.pricing_items p where quotation_id='fc153000-0000-4000-8000-000000000001' and deleted_at is null
$$;
create function pg_temp.save(certs jsonb default pg_temp.certs(), expected jsonb default null) returns void language sql as $$
 select public.save_insurance_certificates('fc153000-0000-4000-8000-000000000001',certs,coalesce(expected,pg_temp.items()),array['fc154000-0000-4000-8000-000000000001'::uuid])
$$;
create temp table before_freight as select to_jsonb(p) data from public.pricing_items p where id='fc154000-0000-4000-8000-000000000001';
create temp table stale as select pg_temp.items() data;
grant select on before_freight,stale to authenticated;

select pg_temp.ok(not has_function_privilege('anon','public.save_insurance_certificates(uuid,jsonb,jsonb,uuid[])','EXECUTE'),'Anonymous cannot save');
select pg_temp.ok(not public.valid_insurance_certificate(jsonb_set(pg_temp.certs()->0->'certificate','{declarationBasis}','null')),'Null basis is invalid');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc151000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select pg_temp.expect_error('select pg_temp.save()','permiso');
select set_config('request.jwt.claims','{"sub":"fc151000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select pg_temp.expect_error('select pg_temp.save()','permiso');
select set_config('request.jwt.claims','{"sub":"fc151000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select pg_temp.expect_error($c$select public.save_insurance_certificates('fc153000-0000-4000-8000-000000000002','[]','[]','{}')$c$,'permiso');
select pg_temp.save();
select pg_temp.ok((select sum(cost_amount)=816.37 and sum(sale_amount)=1171.31 and sum(tax_amount)=175.70 and sum(total_amount)=1347.01 from public.pricing_items where quotation_id='fc153000-0000-4000-8000-000000000001' and item_type='Seguro' and deleted_at is null),'Two certificates reconcile');
select pg_temp.ok((select sale_amount=718.46 and cost_amount=500.79 and tax_amount=107.77 and total_amount=826.23 and insurance_certificate->>'invoiceReference'='INV-2' from public.pricing_items where id='fc154000-0000-4000-8000-000000000003'),'Three-container certificate');
select pg_temp.ok((select to_jsonb(p)=(select data from before_freight) from public.pricing_items p where id='fc154000-0000-4000-8000-000000000001'),'Freight unchanged');
select pg_temp.expect_error('select pg_temp.save(pg_temp.certs(),(select data from stale))','cambiaron');
select pg_temp.expect_error($c$select pg_temp.save(jsonb_set(pg_temp.certs(),'{1,certificate,invoiceValue}','1'))$c$,'coincidir');
select pg_temp.ok((select sale_amount=718.46 from public.pricing_items where id='fc154000-0000-4000-8000-000000000003'),'Failed batch rolled back earlier updates');
select pg_temp.save();
select pg_temp.ok((select count(*)=2 from public.pricing_items where quotation_id='fc153000-0000-4000-8000-000000000001' and item_type='Seguro' and deleted_at is null),'Repeated save does not duplicate');
reset role;
select set_config('request.jwt.claims','{}',true);
-- An offered option copies its inputs once and remains frozen after builder changes.
insert into public.agent_quotes(id,quotation_id,agente_nombre,tenant_id) values
  ('fc155000-0000-4000-8000-000000000001','fc153000-0000-4000-8000-000000000001','Synthetic insurance agent','00000000-0000-4000-8000-000000000001');
insert into public.quotation_options(id,quotation_id,agent_quote_id,option_code,label,status,created_by,tenant_id) values
  ('fc156000-0000-4000-8000-000000000001','fc153000-0000-4000-8000-000000000001','fc155000-0000-4000-8000-000000000001','INS-OPT','Insurance snapshot','Ofrecida','fc151000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
insert into public.quotation_option_items(id,quotation_option_id,source_pricing_item_id,item_type,description,tenant_id) values
  ('fc157000-0000-4000-8000-000000000001','fc156000-0000-4000-8000-000000000001','fc154000-0000-4000-8000-000000000003','Seguro','Offered insurance','00000000-0000-4000-8000-000000000001');
select pg_temp.ok((select insurance_certificate->>'blReference'='INV-2-BL' from public.quotation_option_items where id='fc157000-0000-4000-8000-000000000001'),'Option copies certificate inputs');
update public.pricing_items set insurance_certificate=jsonb_set(insurance_certificate,'{blReference}','"NEW-BL"') where id='fc154000-0000-4000-8000-000000000003';
select pg_temp.ok((select insurance_certificate->>'blReference'='INV-2-BL' from public.quotation_option_items where id='fc157000-0000-4000-8000-000000000001'),'Offered snapshot stays frozen');
insert into public.pricing_items(quotation_id,item_type,description,source_option_item_id,tenant_id) values
  ('fc153000-0000-4000-8000-000000000001','Seguro','From accepted snapshot','fc157000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
select pg_temp.ok((select insurance_certificate->>'blReference'='INV-2-BL' from public.pricing_items where description='From accepted snapshot' and quotation_id='fc153000-0000-4000-8000-000000000001'),'Accepting restores snapshot inputs');
-- Duplication preserves structured inputs, while clearing the offered-option linkage.
insert into public.pricing_items(quotation_id,item_type,description,quantity,cost_amount,sale_amount,tax_amount,total_amount,insurance_certificate,tenant_id)
select 'fc153000-0000-4000-8000-000000000002',item_type,description,quantity,cost_amount,sale_amount,tax_amount,total_amount,insurance_certificate,tenant_id
from public.pricing_items where id='fc154000-0000-4000-8000-000000000003';
select pg_temp.ok((select insurance_certificate->>'invoiceReference'='INV-2' from public.pricing_items where quotation_id='fc153000-0000-4000-8000-000000000002'),'Duplicate retains certificate inputs');
rollback;
