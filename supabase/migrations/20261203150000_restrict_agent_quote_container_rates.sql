-- SEC-027: replace_agent_quote_container_rates es security definer y solo
-- exigía poder consultar la cotización (can_select_quotation). Así saltaba los
-- guards RLS de escritura (agent_container_rates_write_*_guard): un usuario que
-- solo consulta la cotización, como Ventas creador, podía reemplazar el
-- desglose por contenedor de una tarifa de agente, incluso con pricing aprobado.
--
-- Corrección mínima: misma firma, mismo comportamiento y permisos de EXECUTE;
-- la autorización pasa a can_write_agent_quote (Admin/Pricing activos, misma
-- empresa, cotización en «Pendiente de Fijar Precios»), el mismo criterio de
-- los guards de la tabla.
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
