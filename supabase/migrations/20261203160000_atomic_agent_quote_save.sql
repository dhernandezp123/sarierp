-- FLOW-083: guardado atómico de tarifas de agente.
--
-- Antes, guardar una tarifa eran varias operaciones desde el navegador
-- (tarifa, cotización, desglose por contenedor y motivo). Un fallo intermedio
-- dejaba una tarifa sin desglose o un motivo sin cambio. Esta RPC hace todo en
-- una sola transacción. No hay transición de estado: escribir tarifas exige que
-- la cotización ya esté en «Pendiente de Fijar Precios» (mismo criterio que las
-- políticas agent_quotes_write_*_guard).

create or replace function public.save_agent_quote(
  p_quotation_id uuid,
  p_agent_quote_id uuid,
  p_quote jsonb,
  p_container_rates jsonb default null,
  p_reason text default null,
  p_change_type text default null
)
returns public.agent_quotes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid := public.current_tenant_id();
  v_quotation public.quotations%rowtype;
  v_previous public.agent_quotes%rowtype;
  v_saved public.agent_quotes%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_was_selected boolean := false;
  v_agent_id uuid := nullif(p_quote->>'agent_id', '')::uuid;
  v_agent_name text := nullif(btrim(coalesce(p_quote->>'agente_nombre', '')), '');
  v_freight numeric := coalesce(nullif(p_quote->>'ocean_freight', '')::numeric, 0);
  v_exw numeric := coalesce(nullif(p_quote->>'exw_cost', '')::numeric, 0);
  v_mbl_fee numeric := coalesce(nullif(p_quote->>'mbl_fee', '')::numeric, 0);
  v_mbl_quantity numeric := coalesce(nullif(p_quote->>'mbl_quantity', '')::numeric, 1);
  v_profit numeric := coalesce(nullif(p_quote->>'profit_per_container', '')::numeric, 0);
  v_currency text := upper(btrim(coalesce(nullif(p_quote->>'moneda', ''), 'USD')));
  v_rates_total numeric := 0;
  v_item jsonb;
begin
  if v_user_id is null or v_tenant_id is null
    or not public.is_approved_active_user()
    or not public.can_manage_pricing_catalogs() then
    raise exception 'No tienes permiso para gestionar tarifas de agentes' using errcode = '42501';
  end if;

  select * into v_quotation
  from public.quotations q
  where q.id = p_quotation_id and q.tenant_id = v_tenant_id and q.deleted_at is null
  for update;

  if not found then
    raise exception 'No tienes permiso para modificar esta cotización' using errcode = '42501';
  end if;

  if v_quotation.status <> 'Pendiente de Fijar Precios' then
    raise exception 'La cotización debe estar en Pendiente de Fijar Precios para guardar tarifas';
  end if;

  if jsonb_typeof(coalesce(p_quote, 'null'::jsonb)) <> 'object' then
    raise exception 'Datos de tarifa inválidos';
  end if;

  if v_agent_id is null and v_agent_name is null then
    raise exception 'Selecciona el agente o proveedor de la tarifa';
  end if;

  if v_agent_id is not null and not exists (
    select 1 from public.agents a where a.id = v_agent_id and a.tenant_id = v_tenant_id
  ) then
    raise exception 'El agente seleccionado no existe en esta empresa';
  end if;

  if v_freight <= 0 then
    raise exception 'El costo del flete debe ser mayor a cero';
  end if;

  if v_exw < 0 or v_mbl_fee < 0 or v_profit < 0 then
    raise exception 'EXW, MBL y profit no pueden ser negativos';
  end if;

  if v_mbl_quantity < 1 or v_mbl_quantity <> trunc(v_mbl_quantity) then
    raise exception 'La cantidad de MBL debe ser un número entero mayor o igual a 1';
  end if;

  if v_currency !~ '^[A-Z]{3}$' then
    raise exception 'Moneda inválida';
  end if;

  if p_agent_quote_id is not null then
    select * into v_previous
    from public.agent_quotes aq
    where aq.id = p_agent_quote_id and aq.quotation_id = p_quotation_id
      and aq.tenant_id = v_tenant_id and aq.deleted_at is null
    for update;

    if not found then
      raise exception 'La tarifa no pertenece a esta cotización' using errcode = '42501';
    end if;

    v_was_selected := coalesce(v_previous.is_selected, false);
    if v_was_selected and v_reason is null then
      raise exception 'Registra el motivo para editar la tarifa seleccionada';
    end if;
  end if;

  -- Desglose por contenedor: null = no se modifica; arreglo = reemplazo completo.
  if p_container_rates is not null then
    if jsonb_typeof(p_container_rates) <> 'array' then
      raise exception 'Las tarifas de contenedor deben enviarse como arreglo';
    end if;

    for v_item in select value from jsonb_array_elements(p_container_rates) loop
      if nullif(btrim(coalesce(v_item->>'container_type_name', '')), '') is null
        or coalesce(nullif(v_item->>'quantity', '')::numeric, 0) <= 0
        or coalesce(nullif(v_item->>'ocean_freight', '')::numeric, 0) <= 0 then
        raise exception 'Ingresa un costo mayor a cero para cada tipo de contenedor';
      end if;

      if nullif(v_item->>'quotation_container_id', '') is not null and not exists (
        select 1 from public.quotation_containers qc
        where qc.id = (v_item->>'quotation_container_id')::uuid
          and qc.quotation_id = p_quotation_id
      ) then
        raise exception 'Un contenedor del desglose no pertenece a esta cotización';
      end if;

      v_rates_total := v_rates_total
        + (v_item->>'quantity')::numeric * (v_item->>'ocean_freight')::numeric;
    end loop;

    if jsonb_array_length(p_container_rates) > 0 and abs(v_rates_total - v_freight) > 0.01 then
      raise exception 'El flete total no coincide con el desglose por contenedor';
    end if;
  end if;

  if p_agent_quote_id is null then
    insert into public.agent_quotes (
      quotation_id, agent_id, agente_nombre, costo, ocean_freight, exw_cost, mbl_fee,
      mbl_quantity, profit_per_container, containers_qty, free_days_destination, carrier,
      transshipment, moneda, transit_time, valid_until, etd, suggested_sale, internal_notes,
      rate_per_kg, actual_weight_kg, volumetric_weight_kg, chargeable_weight_kg, is_selected
    ) values (
      p_quotation_id, v_agent_id, v_agent_name, v_freight, v_freight, v_exw, v_mbl_fee,
      v_mbl_quantity::integer, v_profit,
      coalesce(nullif(p_quote->>'containers_qty', '')::integer, 1),
      coalesce(nullif(p_quote->>'free_days_destination', '')::integer, 0),
      nullif(btrim(coalesce(p_quote->>'carrier', '')), ''),
      nullif(btrim(coalesce(p_quote->>'transshipment', '')), ''),
      v_currency,
      nullif(btrim(coalesce(p_quote->>'transit_time', '')), ''),
      nullif(p_quote->>'valid_until', '')::date,
      nullif(p_quote->>'etd', '')::date,
      coalesce(nullif(p_quote->>'suggested_sale', '')::numeric, 0),
      nullif(btrim(coalesce(p_quote->>'internal_notes', '')), ''),
      nullif(p_quote->>'rate_per_kg', '')::numeric,
      nullif(p_quote->>'actual_weight_kg', '')::numeric,
      nullif(p_quote->>'volumetric_weight_kg', '')::numeric,
      nullif(p_quote->>'chargeable_weight_kg', '')::numeric,
      false
    )
    returning * into v_saved;
  else
    update public.agent_quotes aq set
      agent_id = v_agent_id,
      agente_nombre = v_agent_name,
      costo = v_freight,
      ocean_freight = v_freight,
      exw_cost = v_exw,
      mbl_fee = v_mbl_fee,
      mbl_quantity = v_mbl_quantity::integer,
      profit_per_container = v_profit,
      containers_qty = coalesce(nullif(p_quote->>'containers_qty', '')::integer, 1),
      free_days_destination = coalesce(nullif(p_quote->>'free_days_destination', '')::integer, 0),
      carrier = nullif(btrim(coalesce(p_quote->>'carrier', '')), ''),
      transshipment = nullif(btrim(coalesce(p_quote->>'transshipment', '')), ''),
      moneda = v_currency,
      transit_time = nullif(btrim(coalesce(p_quote->>'transit_time', '')), ''),
      valid_until = nullif(p_quote->>'valid_until', '')::date,
      etd = nullif(p_quote->>'etd', '')::date,
      suggested_sale = coalesce(nullif(p_quote->>'suggested_sale', '')::numeric, 0),
      internal_notes = nullif(btrim(coalesce(p_quote->>'internal_notes', '')), ''),
      rate_per_kg = nullif(p_quote->>'rate_per_kg', '')::numeric,
      actual_weight_kg = nullif(p_quote->>'actual_weight_kg', '')::numeric,
      volumetric_weight_kg = nullif(p_quote->>'volumetric_weight_kg', '')::numeric,
      chargeable_weight_kg = nullif(p_quote->>'chargeable_weight_kg', '')::numeric
    where aq.id = p_agent_quote_id
    returning * into v_saved;
  end if;

  if p_container_rates is not null then
    delete from public.agent_quote_container_rates r where r.agent_quote_id = v_saved.id;

    insert into public.agent_quote_container_rates (
      agent_quote_id, quotation_container_id, container_type_name,
      quantity, ocean_freight, total_ocean_freight
    )
    select
      v_saved.id,
      nullif(value->>'quotation_container_id', '')::uuid,
      btrim(value->>'container_type_name'),
      (value->>'quantity')::numeric,
      (value->>'ocean_freight')::numeric,
      (value->>'quantity')::numeric * (value->>'ocean_freight')::numeric
    from jsonb_array_elements(p_container_rates);
  end if;

  -- La tarifa seleccionada alimenta datos comerciales de la cotización.
  if v_was_selected then
    update public.quotations q set
      valid_until = coalesce(v_saved.valid_until, q.valid_until),
      preferred_carrier = coalesce(v_saved.carrier, q.preferred_carrier),
      transit_time = coalesce(v_saved.transit_time, q.transit_time),
      transshipment = coalesce(v_saved.transshipment, q.transshipment)
    where q.id = p_quotation_id;
  end if;

  if v_reason is not null then
    insert into public.quotation_change_logs (quotation_id, change_type, reason, changed_by)
    values (
      p_quotation_id,
      coalesce(nullif(btrim(coalesce(p_change_type, '')), ''),
        case when p_agent_quote_id is null then 'Agregar tarifa de agente' else 'Actualizar tarifa de agente' end),
      v_reason,
      v_user_id
    );
  end if;

  insert into public.activity_logs (
    user_id, module, action, entity_type, entity_id, description, metadata
  ) values (
    v_user_id, 'pricing',
    case when v_was_selected then 'selected_agent_quote_updated'
      when p_agent_quote_id is null then 'agent_quote_created'
      else 'agent_quote_updated' end,
    'agent_quote', v_saved.id,
    case when v_was_selected then 'Se editó la tarifa seleccionada de '
      when p_agent_quote_id is null then 'Se agregó la tarifa de '
      else 'Se actualizó la tarifa de ' end
      || coalesce(v_saved.agente_nombre, 'agente') || ' para la cotización '
      || coalesce(v_quotation.quotation_number, p_quotation_id::text),
    jsonb_build_object(
      'quotationId', p_quotation_id,
      'reason', v_reason,
      'agent', v_saved.agente_nombre,
      'carrier', v_saved.carrier,
      'previousFreight', case when p_agent_quote_id is null then null else v_previous.ocean_freight end,
      'newFreight', v_saved.ocean_freight,
      'containerRates', case when p_container_rates is null then null else jsonb_array_length(p_container_rates) end
    )
  );

  return v_saved;
end;
$$;

revoke all on function public.save_agent_quote(uuid, uuid, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.save_agent_quote(uuid, uuid, jsonb, jsonb, text, text) to authenticated, service_role;

-- Corrección de autorización: el reemplazo del desglose exigía solo poder
-- consultar la cotización (can_select_quotation). Como es security definer,
-- saltaba los guards de escritura. Ahora exige poder escribir la tarifa.
create or replace function public.replace_agent_quote_container_rates(
  p_agent_quote_id uuid,
  p_rates jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quotation_id uuid;
  v_item jsonb;
  v_count integer := 0;
begin
  select aq.quotation_id into v_quotation_id
  from public.agent_quotes aq
  where aq.id = p_agent_quote_id
  for update;

  if v_quotation_id is null
    or auth.uid() is null
    or not public.is_approved_active_user()
    or not public.can_write_agent_quote(p_agent_quote_id) then
    raise exception 'No tienes permiso para modificar las tarifas del agente'
      using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_rates, '[]'::jsonb)) <> 'array' then
    raise exception 'Las tarifas de contenedor deben enviarse como arreglo';
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_rates, '[]'::jsonb))
  loop
    if nullif(btrim(coalesce(v_item->>'container_type_name', '')), '') is null
      or coalesce((v_item->>'quantity')::numeric, 0) <= 0
      or coalesce((v_item->>'ocean_freight')::numeric, 0) < 0 then
      raise exception 'Las tarifas de contenedor contienen valores invalidos';
    end if;
  end loop;

  delete from public.agent_quote_container_rates aqcr
  where aqcr.agent_quote_id = p_agent_quote_id;

  insert into public.agent_quote_container_rates (
    agent_quote_id, quotation_container_id, container_type_name,
    quantity, ocean_freight, total_ocean_freight
  )
  select
    p_agent_quote_id,
    nullif(value->>'quotation_container_id', '')::uuid,
    btrim(value->>'container_type_name'),
    coalesce((value->>'quantity')::numeric, 1),
    coalesce((value->>'ocean_freight')::numeric, 0),
    coalesce((value->>'total_ocean_freight')::numeric, 0)
  from jsonb_array_elements(coalesce(p_rates, '[]'::jsonb));

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

notify pgrst, 'reload schema';
