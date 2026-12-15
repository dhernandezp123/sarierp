-- Per-certificate inputs; historical prices and offered snapshots are not recalculated.
alter table public.pricing_items add column if not exists insurance_certificate jsonb;
alter table public.quotation_option_items add column if not exists insurance_certificate jsonb;

create or replace function public.valid_insurance_certificate(c jsonb)
returns boolean language plpgsql immutable set search_path=public as $$
declare k text;
begin
  if c is null then return true; end if;
  if jsonb_typeof(c) is distinct from 'object' or (c->>'version') is distinct from '1'
    or jsonb_typeof(c->'invoiceReference') is distinct from 'string' or nullif(btrim(c->>'invoiceReference'),'') is null
    or jsonb_typeof(c->'blReference') is distinct from 'string'
    or coalesce(c->>'declarationBasis','') not in ('cost','sale','unconfirmed') then return false; end if;
  foreach k in array array['taxable','includeAdditionalExpenses','includeOperationalExpenses'] loop
    if jsonb_typeof(c->k) is distinct from 'boolean' then return false; end if;
  end loop;
  foreach k in array array['invoiceValue','freightCost','freightSale','costRatePercent','saleRatePercent','taxRatePercent','containerCount'] loop
    if jsonb_typeof(c->k) is distinct from 'number' or (c->>k)::numeric<0 or (c->>k)::numeric>1e12 then return false; end if;
  end loop;
  return coalesce((c->>'invoiceValue')::numeric>0
    and (c->>'costRatePercent')::numeric>0 and (c->>'costRatePercent')::numeric<=5
    and (c->>'saleRatePercent')::numeric>0 and (c->>'saleRatePercent')::numeric<=100
    and (c->>'taxRatePercent')::numeric<=100
    and (c->>'containerCount')::numeric=trunc((c->>'containerCount')::numeric)
    and c ?& array['version','invoiceReference','blReference','declarationBasis'],false);
exception when others then return false;
end $$;

alter table public.pricing_items add constraint pricing_items_insurance_certificate_valid
  check (public.valid_insurance_certificate(insurance_certificate));
alter table public.quotation_option_items add constraint quotation_option_items_insurance_certificate_valid
  check (public.valid_insurance_certificate(insurance_certificate));

-- Snapshots copy metadata only at creation. An offered option is never rewritten.
create or replace function public.copy_insurance_certificate_snapshot()
returns trigger language plpgsql security definer set search_path=public as $$
declare snapshot jsonb;
begin
  if tg_table_name='quotation_option_items' then
    if new.source_pricing_item_id is not null then
      select p.insurance_certificate into snapshot
        from public.pricing_items p join public.quotation_options o on o.id=new.quotation_option_id
        where p.id=new.source_pricing_item_id and p.quotation_id=o.quotation_id and p.tenant_id=new.tenant_id;
      if found then new.insurance_certificate:=snapshot; end if;
    end if;
  elsif tg_table_name='pricing_items' then
    if new.source_option_item_id is not null then
      select i.insurance_certificate into snapshot
        from public.quotation_option_items i join public.quotation_options o on o.id=i.quotation_option_id
        where i.id=new.source_option_item_id and o.quotation_id=new.quotation_id and i.tenant_id=new.tenant_id;
      if found then new.insurance_certificate:=snapshot; end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.copy_insurance_certificate_snapshot() from public, anon, authenticated;
create trigger zz_copy_insurance_certificate_snapshot before insert on public.quotation_option_items
  for each row execute function public.copy_insurance_certificate_snapshot();
create trigger zz_copy_insurance_certificate_snapshot before insert on public.pricing_items
  for each row execute function public.copy_insurance_certificate_snapshot();

create or replace function public.save_insurance_certificates(
  p_quotation_id uuid, p_certificates jsonb, p_expected_items jsonb, p_covered_item_ids uuid[]
) returns void language plpgsql security definer set search_path=public as $$
declare
  q public.quotations%rowtype;
  entry jsonb; c jsonb; old_item public.pricing_items%rowtype;
  row_id uuid; retained uuid[] := '{}';
  cost_base numeric; sale_base numeric; multiplier numeric;
  premium_cost numeric; premium_sale numeric; tax numeric;
  invoice_total numeric:=0; freight_cost numeric:=0; freight_sale numeric:=0;
  covered_cost numeric; covered_sale numeric; actual jsonb;
  v_notes text; expected jsonb;
begin
  if auth.uid() is null or not public.can_write_quotation_pricing(p_quotation_id) then
    raise exception 'No tienes permiso para modificar estos seguros' using errcode='42501';
  end if;
  select * into strict q from public.quotations where id=p_quotation_id and tenant_id=public.current_tenant_id() and deleted_at is null for update;
  if q.status not in ('Borrador','Pendiente de Fijar Precios','Pricing Aprobado') then
    raise exception 'La cotización está bloqueada. Solicita ajuste de Pricing.';
  end if;
  if jsonb_typeof(p_certificates) is distinct from 'array' or jsonb_array_length(p_certificates) not between 1 and 30
    or jsonb_typeof(p_expected_items) is distinct from 'array' then raise exception 'Certificados inválidos'; end if;
  perform id from public.pricing_items where quotation_id=q.id and deleted_at is null order by id for update;
  -- Compare the complete active builder, not just its totals. Reject concurrent edits.
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'item_type',p.item_type,'supplier',p.supplier,'rate_code',p.rate_code,'description',p.description,'quantity',p.quantity,
    'cost_amount',p.cost_amount,'sale_amount',p.sale_amount,'taxable',p.taxable,'tax_rate',p.tax_rate,
    'tax_amount',p.tax_amount,'total_amount',p.total_amount,'notes',p.notes,'currency',p.currency,
    'insurance_coverage_override',p.insurance_coverage_override,'insurance_certificate',p.insurance_certificate) order by p.id),'[]'::jsonb)
    into actual from public.pricing_items p where quotation_id=q.id and deleted_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',e->'id','item_type',e->'item_type','supplier',e->'supplier','rate_code',e->'rate_code','description',e->'description','quantity',to_jsonb((e->>'quantity')::numeric),
    'cost_amount',to_jsonb((e->>'cost_amount')::numeric),'sale_amount',to_jsonb((e->>'sale_amount')::numeric),
    'taxable',e->'taxable','tax_rate',to_jsonb((e->>'tax_rate')::numeric),'tax_amount',to_jsonb((e->>'tax_amount')::numeric),
    'total_amount',to_jsonb((e->>'total_amount')::numeric),'notes',e->'notes','currency',e->'currency',
    'insurance_coverage_override',e->'insurance_coverage_override','insurance_certificate',e->'insurance_certificate') order by (e->>'id')::uuid),'[]'::jsonb)
    into expected from jsonb_array_elements(p_expected_items) e;
  if actual is distinct from expected then raise exception 'Los cargos cambiaron. Recarga antes de guardar.' using errcode='40001'; end if;
  if coalesce(cardinality(p_covered_item_ids),0)=0 or cardinality(p_covered_item_ids)<>(select count(distinct x) from unnest(p_covered_item_ids) x)
    or exists(select 1 from unnest(p_covered_item_ids) i where not exists(select 1 from public.pricing_items p
      where p.id=i and p.quotation_id=q.id and p.deleted_at is null and p.currency='USD'
      and lower(p.item_type)<>'seguro' and lower(p.description) not like '%seguro de carga%')) then
    raise exception 'Servicios cubiertos inválidos';
  end if;
  select sum(cost_amount*quantity),sum(sale_amount*quantity) into covered_cost,covered_sale
    from public.pricing_items where id=any(p_covered_item_ids) and quotation_id=q.id;
  for entry in select value from jsonb_array_elements(p_certificates) loop
    c:=entry->'certificate';
    if c is null or not public.valid_insurance_certificate(c) or nullif(btrim(entry->>'description'),'') is null then
      raise exception 'Completa los datos de cada certificado';
    end if;
    row_id:=nullif(entry->>'id','')::uuid;
    if row_id=any(retained) then raise exception 'Certificado repetido'; end if;
    if row_id is not null then
      select * into strict old_item from public.pricing_items where id=row_id and quotation_id=q.id and deleted_at is null;
      if old_item.currency<>'USD' or old_item.quantity<>1 or (lower(old_item.item_type)<>'seguro' and lower(old_item.description) not like '%seguro de carga%') then
        raise exception 'La línea no es un certificado USD con cantidad 1';
      end if;
    end if;
    multiplier:=1+case when (c->>'includeAdditionalExpenses')::boolean then 0.1 else 0 end
      +case when (c->>'includeOperationalExpenses')::boolean then 0.1 else 0 end;
    cost_base:=((c->>'invoiceValue')::numeric+(c->>'freightCost')::numeric)*multiplier;
    sale_base:=((c->>'invoiceValue')::numeric+(c->>'freightSale')::numeric)*multiplier;
    premium_cost:=round(greatest(75,cost_base*(c->>'costRatePercent')::numeric/100),2);
    premium_sale:=round(greatest(75,sale_base*(c->>'saleRatePercent')::numeric/100),2);
    tax:=case when (c->>'taxable')::boolean then round(premium_sale*(c->>'taxRatePercent')::numeric/100,2) else 0 end;
    invoice_total:=invoice_total+(c->>'invoiceValue')::numeric;
    freight_cost:=freight_cost+(c->>'freightCost')::numeric;
    freight_sale:=freight_sale+(c->>'freightSale')::numeric;
    -- Human-readable audit plus structured inputs, both generated from the same values.
    v_notes:=format(E'Factura comercial: %s\nBL: %s; contenedores: %s\nValor factura / FOB: USD %s\nServicios cubiertos costo: USD %s; venta: USD %s\nValor asegurado costo: USD %s × %s%%\nCosto final: USD %s\nValor asegurado venta: USD %s × %s%%\nVenta final: USD %s\nISV: USD %s\nTotal cliente: USD %s\nAdicionales 10%%: %s; operacionales 10%%: %s\nBase declaración aseguradora: %s',
      c->>'invoiceReference',coalesce(nullif(c->>'blReference',''),'Pendiente'),c->>'containerCount',c->>'invoiceValue',c->>'freightCost',c->>'freightSale',
      round(cost_base,2),c->>'costRatePercent',premium_cost,round(sale_base,2),c->>'saleRatePercent',premium_sale,tax,premium_sale+tax,
      c->>'includeAdditionalExpenses',c->>'includeOperationalExpenses',c->>'declarationBasis');
    if row_id is null then
      insert into public.pricing_items(quotation_id,tenant_id,item_type,description,quantity,currency,supplier,created_by,
        cost_amount,sale_amount,taxable,tax_rate,tax_amount,total_amount,notes,insurance_certificate)
      values(q.id,q.tenant_id,'Seguro',btrim(entry->>'description'),1,'USD','JAH Insurance',auth.uid(),premium_cost,premium_sale,
        (c->>'taxable')::boolean,case when (c->>'taxable')::boolean then (c->>'taxRatePercent')::numeric else 0 end,tax,premium_sale+tax,v_notes,c)
      returning id into row_id;
    else
      update public.pricing_items set description=btrim(entry->>'description'),insurance_certificate=c,
        cost_amount=premium_cost,sale_amount=premium_sale,taxable=(c->>'taxable')::boolean,
        tax_rate=case when (c->>'taxable')::boolean then (c->>'taxRatePercent')::numeric else 0 end,
        tax_amount=tax,total_amount=premium_sale+tax,notes=v_notes where id=row_id and quotation_id=q.id;
    end if;
    retained:=array_append(retained,row_id);
  end loop;
  if round(invoice_total,2)<>round(q.commercial_value,2) or round(freight_cost,2)<>round(covered_cost,2) or round(freight_sale,2)<>round(covered_sale,2) then
    raise exception 'Las facturas y los fletes asignados deben coincidir con los totales de la cotización y cobertura.';
  end if;
  if exists(select 1 from jsonb_array_elements(p_certificates) x group by lower(btrim(x->'certificate'->>'invoiceReference')) having count(*)>1) then
    raise exception 'Las referencias de factura deben ser distintas';
  end if;
  update public.pricing_items set deleted_at=now(),deleted_by=auth.uid()
    where quotation_id=q.id and deleted_at is null and not(id=any(retained))
      and (lower(item_type)='seguro' or lower(description) like '%seguro de carga%');
  update public.quotations set requires_insurance=true,
    insurance_cost=(select sum(cost_amount*quantity) from public.pricing_items where id=any(retained)),
    total_cost=t.cost,total_sale=t.sale,profit_amount=t.sale-t.cost,
    gp_percentage=case when t.sale>0 then (t.sale-t.cost)/t.sale*100 else 0 end
  from (select sum(cost_amount*quantity) cost,sum(sale_amount*quantity) sale from public.pricing_items where quotation_id=q.id and deleted_at is null) t
  where id=q.id;
end $$;
revoke all on function public.save_insurance_certificates(uuid,jsonb,jsonb,uuid[]) from public,anon;
grant execute on function public.save_insurance_certificates(uuid,jsonb,jsonb,uuid[]) to authenticated;
