-- FLOW-084: reemplazo explícito de DTHC manual con cobertura completa.
create function public.select_agent_quote_with_dthc(
  p_quotation_id uuid, p_agent_quote_id uuid, p_pricing_lines jsonb, p_reason text, p_replace_manual_dthc boolean
) returns table(agent_quote_id uuid, valid_until date, preferred_carrier text,
  transit_time text, transshipment text, dthc_warning text)
language plpgsql security definer set search_path = public as $$
declare
  q public.quotations%rowtype;
  a public.agent_quotes%rowtype;
  selection record;
  container record;
  rate public.carrier_dthc_rates%rowtype;
  carrier text;
  carrier_matches integer;
  rate_matches integer;
  matched_rate_id uuid;
  removed_count integer;
  replaced_manual_count integer := 0;
  item_id uuid;
  applied jsonb;
  planned jsonb := '[]';
  line jsonb;
  warning text;
  tax numeric;
  today date := (now() at time zone 'America/Tegucigalpa')::date;
begin
  if auth.uid() is null or not public.can_manage_pricing_catalogs() then
    raise exception 'No tienes permiso para seleccionar tarifas' using errcode = '42501';
  end if;
  select * into q from public.quotations where id = p_quotation_id
    and tenant_id = public.current_tenant_id() and deleted_at is null for update;
  if not found then raise exception 'Cotización no disponible en esta empresa' using errcode = '42501'; end if;
  select * into a from public.agent_quotes where id = p_agent_quote_id
    and quotation_id = q.id and tenant_id = q.tenant_id and deleted_at is null for update;
  if not found then raise exception 'La tarifa no pertenece a la cotización'; end if;
  select * into selection from public.select_agent_quote_and_replace_pricing(
    p_quotation_id, p_agent_quote_id, p_pricing_lines, p_reason);

  if upper(btrim(q.quote_type)) = 'FCL' then
    perform 1 from public.pricing_items where quotation_id = q.id and tenant_id = q.tenant_id for update;
    if exists(select 1 from public.pricing_dthc_sources s join public.pricing_items pi on pi.id = s.pricing_item_id
      where s.quotation_id = q.id and s.tenant_id = q.tenant_id and not (to_jsonb(pi) @> s.applied_snapshot)) then
      if p_replace_manual_dthc then
        raise exception 'Hay DTHC automáticos con ajustes manuales. Revísalos antes de reemplazar el DTHC.';
      end if;
      warning := 'DTHC con ajustes manuales: se conservaron sin cambios. Revisa costo, venta y cantidades para la naviera seleccionada.';
    elsif not coalesce(p_replace_manual_dthc, false) and exists(select 1 from public.pricing_items pi where pi.quotation_id = q.id
      and pi.tenant_id = q.tenant_id and pi.deleted_at is null
      and (lower(pi.description) like '%dthc%' or lower(pi.description) like '%destination thc%'
        or lower(pi.description) like '%thc destino%')
      and not exists(select 1 from public.pricing_dthc_sources s where s.pricing_item_id = pi.id)) then
      warning := 'Ya hay DTHC manuales: se conservaron y no se agregaron cargos automáticos. Revisa su naviera y cantidad.';
    else
      select count(*), min(c.code) into carrier_matches, carrier from public.carrier_catalog c
        where c.tenant_id = q.tenant_id and c.type = 'ocean' and c.active
          and (lower(btrim(c.code)) = lower(btrim(a.carrier)) or lower(btrim(c.name)) = lower(btrim(a.carrier)));
      if carrier_matches <> 1 then
        warning := 'No se cargaron DTHC: la naviera no coincide de forma única con el catálogo activo.';
      elsif not exists(select 1 from public.quotation_containers qc where qc.quotation_id = q.id and qc.tenant_id = q.tenant_id) then
        warning := 'No se cargaron DTHC: faltan los contenedores de la cotización.';
      else
        for container in select qc.container_type_id, min(qc.container_type_name) as name, sum(qc.quantity) as quantity
          from public.quotation_containers qc where qc.quotation_id = q.id and qc.tenant_id = q.tenant_id
          group by qc.container_type_id
        loop
          if container.container_type_id is null or container.quantity <= 0 or container.quantity <> trunc(container.quantity) then
            warning := 'No se cargaron DTHC: revisa los tipos y cantidades de contenedores.';
            exit;
          end if;
          -- Puerto específico tiene prioridad sobre una tarifa para todos los puertos.
          select count(*), min(r.id::text)::uuid into rate_matches, matched_rate_id from public.carrier_dthc_rates r
            where r.tenant_id = q.tenant_id and r.carrier_code = carrier and r.active
              and r.container_type_id = container.container_type_id and today between r.valid_from and r.valid_until
              and (r.port_id is null or exists(select 1 from public.ports p where p.id = r.port_id
                and lower(btrim(p.name)) = lower(btrim(q.puerto_destino))))
              and (r.port_id is not null or not exists(select 1 from public.carrier_dthc_rates specific
                join public.ports p on p.id = specific.port_id
                where specific.tenant_id = q.tenant_id and specific.carrier_code = carrier and specific.active
                  and specific.container_type_id = container.container_type_id
                  and today between specific.valid_from and specific.valid_until
                  and lower(btrim(p.name)) = lower(btrim(q.puerto_destino))));
          if rate_matches <> 1 then
            warning := 'No se cargaron DTHC: falta una tarifa vigente única para ' || container.name || ' y el puerto de destino. Completa el catálogo o ingresa el cargo manualmente.';
            exit;
          end if;
          select r.* into rate from public.carrier_dthc_rates r where r.id = matched_rate_id
            and r.tenant_id = q.tenant_id and r.carrier_code = carrier
            and r.container_type_id = container.container_type_id and r.active
            and today between r.valid_from and r.valid_until
            and (r.port_id is null or exists(select 1 from public.ports p where p.id = r.port_id
              and lower(btrim(p.name)) = lower(btrim(q.puerto_destino)))) for share;
          if not found then
            raise exception 'El catálogo DTHC cambió durante la selección. Intenta nuevamente';
          end if;
          planned := planned || jsonb_build_array(jsonb_build_object('rate_id', rate.id,
            'container_type_id', container.container_type_id, 'description', 'DTHC ' || container.name,
            'quantity', container.quantity, 'cost_amount', rate.cost_amount,
            'currency', rate.currency, 'tax_rate', rate.tax_rate));
        end loop;
      end if;

      if p_replace_manual_dthc then
        if warning is not null then
          raise exception '% Se conservó el DTHC anterior y no se cambió la tarifa seleccionada.', warning;
        end if;

        if exists(select 1 from public.pricing_items pi where pi.quotation_id = q.id
          and pi.tenant_id = q.tenant_id and pi.deleted_at is null and pi.item_type <> 'Destino'
          and (lower(pi.description) like '%dthc%' or lower(pi.description) like '%destination thc%'
            or lower(pi.description) like '%thc destino%')
          and not exists(select 1 from public.pricing_dthc_sources s where s.pricing_item_id = pi.id)) then
          raise exception 'Hay DTHC fuera de los cargos de Destino. Revisa su clasificación antes de reemplazarlos.';
        end if;

        update public.pricing_items pi
        set deleted_at = now(), deleted_by = auth.uid()
        where pi.quotation_id = q.id and pi.tenant_id = q.tenant_id and pi.deleted_at is null
          and pi.item_type = 'Destino'
          and (lower(pi.description) like '%dthc%' or lower(pi.description) like '%destination thc%'
            or lower(pi.description) like '%thc destino%')
          and not exists(select 1 from public.pricing_dthc_sources s where s.pricing_item_id = pi.id);
        get diagnostics replaced_manual_count = row_count;
      end if;

      -- Retira solo automáticos intactos que ya no aplican. No deja cargos de otra naviera
      -- cuando falta cobertura. Los IDs de los tipos que permanecen se conservan.
      with removed as (
        delete from public.pricing_dthc_sources s where s.quotation_id = q.id and s.tenant_id = q.tenant_id
          and (warning is not null or not exists(select 1 from jsonb_array_elements(planned) l
            where (l->>'container_type_id')::uuid = s.container_type_id)) returning s.pricing_item_id
      ) update public.pricing_items pi set deleted_at = now() where pi.id in (select pricing_item_id from removed);
      get diagnostics removed_count = row_count;
      if warning is not null and removed_count > 0 then
        warning := warning || ' Se retiraron los DTHC automáticos anteriores que ya no aplican.';
      end if;

      if warning is null then
        for line in select value from jsonb_array_elements(planned) loop
          tax := round((line->>'cost_amount')::numeric * (line->>'quantity')::numeric * (line->>'tax_rate')::numeric / 100, 2);
          item_id := null;
          select s.pricing_item_id into item_id from public.pricing_dthc_sources s
            where s.quotation_id = q.id and s.tenant_id = q.tenant_id and s.container_type_id = (line->>'container_type_id')::uuid;
          if item_id is null then
            insert into public.pricing_items(tenant_id, quotation_id, item_type, description, cost_amount,
              sale_amount, quantity, taxable, tax_rate, tax_amount, total_amount, currency, supplier, notes, created_by)
            values(q.tenant_id, q.id, 'Destino', line->>'description', (line->>'cost_amount')::numeric,
              (line->>'cost_amount')::numeric, (line->>'quantity')::numeric, (line->>'tax_rate')::numeric > 0,
              (line->>'tax_rate')::numeric, tax, (line->>'cost_amount')::numeric * (line->>'quantity')::numeric + tax,
              line->>'currency', a.carrier, '', auth.uid()) returning id into item_id;
          else
            update public.pricing_items set description = line->>'description', cost_amount = (line->>'cost_amount')::numeric,
              sale_amount = (line->>'cost_amount')::numeric, quantity = (line->>'quantity')::numeric,
              taxable = (line->>'tax_rate')::numeric > 0, tax_rate = (line->>'tax_rate')::numeric, tax_amount = tax,
              total_amount = (line->>'cost_amount')::numeric * (line->>'quantity')::numeric + tax,
              currency = line->>'currency', supplier = a.carrier where id = item_id and tenant_id = q.tenant_id;
          end if;
          select jsonb_build_object('description', pi.description, 'item_type', pi.item_type,
            'cost_amount', pi.cost_amount, 'sale_amount', pi.sale_amount, 'quantity', pi.quantity,
            'taxable', pi.taxable, 'tax_rate', pi.tax_rate, 'tax_amount', pi.tax_amount,
            'total_amount', pi.total_amount, 'currency', pi.currency, 'supplier', pi.supplier,
            'notes', pi.notes, 'rate_code', pi.rate_code, 'deleted_at', pi.deleted_at)
          into applied from public.pricing_items pi where pi.id = item_id;
          insert into public.pricing_dthc_sources(pricing_item_id, tenant_id, quotation_id, container_type_id, rate_id, applied_snapshot)
          values(item_id, q.tenant_id, q.id, (line->>'container_type_id')::uuid, (line->>'rate_id')::uuid, applied)
          on conflict(pricing_item_id) do update set rate_id = excluded.rate_id, applied_snapshot = excluded.applied_snapshot;
        end loop;
      end if;
    end if;
    insert into public.activity_logs(user_id, module, action, entity_type, entity_id, description, metadata)
    values(auth.uid(), 'pricing', 'fcl_dthc_applied', 'quotation', q.id, 'Revisión de DTHC al seleccionar tarifa FCL',
      jsonb_build_object('agent_quote_id', a.id, 'warning', warning, 'replaced_manual_count', replaced_manual_count,
        'rates', case when warning is null then planned else '[]'::jsonb end));
  end if;
  return query select selection.agent_quote_id, selection.valid_until, selection.preferred_carrier,
    selection.transit_time, selection.transshipment, warning;
end;
$$;
revoke all on function public.select_agent_quote_with_dthc(uuid, uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.select_agent_quote_with_dthc(uuid, uuid, jsonb, text, boolean) to authenticated;

-- Conserva el contrato previo para clientes ya publicados.
create or replace function public.select_agent_quote_with_dthc(
  p_quotation_id uuid, p_agent_quote_id uuid, p_pricing_lines jsonb, p_reason text
) returns table(agent_quote_id uuid, valid_until date, preferred_carrier text,
  transit_time text, transshipment text, dthc_warning text)
language sql security invoker set search_path = public as $$
  select * from public.select_agent_quote_with_dthc(
    p_quotation_id, p_agent_quote_id, p_pricing_lines, p_reason, false
  );
$$;
