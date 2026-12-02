-- Alcance de empresa antes de leer, bloquear o actualizar registros Miami.

create or replace function public.set_miami_package_location(
  p_tracking text,
  p_rack text
)
returns table (
  package_id uuid,
  tracking_number text,
  warehouse_number text,
  cliente_nombre text,
  old_rack text,
  new_rack text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid := public.current_tenant_id();
  v_tracking text := upper(btrim(coalesce(p_tracking, '')));
  v_rack text := upper(btrim(coalesce(p_rack, '')));
  v_pkg record;
  v_out_of_warehouse_status text;
begin
  if v_user_id is null or v_tenant_id is null or not public.is_admin_or_operations() then
    raise exception 'No autorizado para ubicar paquetes Miami'
      using errcode = '42501';
  end if;

  if v_tracking = '' then
    raise exception 'El tracking es requerido'
      using errcode = '22023';
  end if;

  if v_rack = '' then
    raise exception 'El rack es requerido'
      using errcode = '22023';
  end if;

  -- Solo carga aún en bodega Miami puede ubicarse; ante trackings duplicados
  -- se toma el ingreso más reciente que siga en bodega.
  select mp.id, mp.tracking_number, mp.warehouse_number, mp.rack_location, c.nombre as cliente_nombre
  into v_pkg
  from public.miami_packages mp
  left join public.clientes c on c.id = mp.cliente_id and c.tenant_id = v_tenant_id
  where mp.tenant_id = v_tenant_id
    and (upper(mp.tracking_number) = v_tracking or upper(coalesce(mp.warehouse_number, '')) = v_tracking)
    and mp.cargo_status in ('Recibido en Miami', 'En Consolidación')
  order by mp.received_at desc
  limit 1
  for update of mp;

  if v_pkg.id is null then
    select mp.cargo_status
    into v_out_of_warehouse_status
    from public.miami_packages mp
    where mp.tenant_id = v_tenant_id
      and (upper(mp.tracking_number) = v_tracking or upper(coalesce(mp.warehouse_number, '')) = v_tracking)
    order by mp.received_at desc
    limit 1;

    if v_out_of_warehouse_status is null then
      raise exception 'Paquete Miami no encontrado'
        using errcode = 'P0002';
    end if;

    raise exception 'El paquete ya no está en bodega Miami (estado: %)', v_out_of_warehouse_status
      using errcode = '23514';
  end if;

  update public.miami_packages
  set rack_location = v_rack,
      location_updated_at = now(),
      location_updated_by = v_user_id
  where id = v_pkg.id and tenant_id = v_tenant_id;

  insert into public.miami_package_events (
    package_id,
    event_type,
    notes,
    created_by,
    metadata
  )
  values (
    v_pkg.id,
    'location_change',
    'Ubicado en rack ' || v_rack,
    v_user_id,
    jsonb_build_object(
      'source', 'inventory_rack_scan',
      'old_rack', v_pkg.rack_location,
      'new_rack', v_rack
    )
  );

  insert into public.activity_logs (
    user_id,
    module,
    action,
    entity_type,
    entity_id,
    description,
    metadata
  )
  values (
    v_user_id,
    'Miami',
    'set_miami_package_location',
    'miami_package',
    v_pkg.id,
    'Paquete ' || v_pkg.tracking_number || ' ubicado en rack ' || v_rack,
    jsonb_build_object(
      'old_rack', v_pkg.rack_location,
      'new_rack', v_rack
    )
  );

  return query select
    v_pkg.id,
    v_pkg.tracking_number,
    v_pkg.warehouse_number,
    v_pkg.cliente_nombre,
    v_pkg.rack_location,
    v_rack;
end;
$$;

create or replace function public.update_miami_manifest_carrier(
  p_manifest_id uuid,
  p_carrier text
)
returns table (
  manifest_number text,
  updated_packages integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid := public.current_tenant_id();
  v_manifest record;
  v_carrier text := btrim(coalesce(p_carrier, ''));
  v_blocked_count integer;
  v_updated integer := 0;
begin
  if v_user_id is null or v_tenant_id is null or not public.is_admin_or_operations() then
    raise exception 'No autorizado para cambiar el transportista del manifiesto'
      using errcode = '42501';
  end if;

  if v_carrier = '' then
    raise exception 'El transportista es requerido'
      using errcode = '22023';
  end if;

  select mm.id, mm.manifest_number, mm.status, mm.carrier
  into v_manifest
  from public.miami_manifests mm
  where mm.id = p_manifest_id and mm.tenant_id = v_tenant_id
  for update;

  if not found then
    raise exception 'Manifiesto Miami no encontrado'
      using errcode = 'P0002';
  end if;

  if v_manifest.status <> 'Abierto' then
    raise exception 'Solo se puede cambiar el transportista de manifiestos abiertos'
      using errcode = '23514';
  end if;

  if v_carrier = coalesce(v_manifest.carrier, '') then
    return query select v_manifest.manifest_number, 0;
    return;
  end if;

  select count(*)
  into v_blocked_count
  from public.miami_packages mp
  where mp.manifest_id = p_manifest_id and mp.tenant_id = v_tenant_id
    and (
      mp.status <> 'Sin asignar'
      or mp.cliente_id is not null
      or mp.warehouse_number is not null
    );

  if v_blocked_count > 0 then
    raise exception 'El manifiesto tiene % paquete(s) asignados o procesados; no se puede cambiar el transportista', v_blocked_count
      using errcode = '23514';
  end if;

  update public.miami_manifests
  set carrier = v_carrier
  where id = p_manifest_id and tenant_id = v_tenant_id;

  update public.miami_packages
  set carrier = v_carrier
  where manifest_id = p_manifest_id and tenant_id = v_tenant_id;
  get diagnostics v_updated = row_count;

  insert into public.activity_logs (
    user_id,
    module,
    action,
    entity_type,
    entity_id,
    description,
    metadata
  )
  values (
    v_user_id,
    'Miami',
    'update_miami_manifest_carrier',
    'miami_manifest',
    p_manifest_id,
    'Transportista del manifiesto ' || v_manifest.manifest_number || ' actualizado',
    jsonb_build_object(
      'manifest_number', v_manifest.manifest_number,
      'old_carrier', v_manifest.carrier,
      'new_carrier', v_carrier,
      'updated_packages', v_updated
    )
  );

  return query select v_manifest.manifest_number, v_updated;
end;
$$;

-- Conserva la consulta desde facturación y los controles internos de operaciones.

create or replace function public.quotation_operations_complete(
  p_quotation_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*) > 0
    and bool_and(
      shipment.closed_at is not null
      and shipment.operational_status = 'Finalizado'
    )
  from public.shipments shipment
  join public.quotations q
    on q.id = shipment.quotation_id and q.tenant_id = shipment.tenant_id
  join public.shipping_instructions si
    on si.id = shipment.shipping_instruction_id
   and si.tenant_id = shipment.tenant_id
   and si.deleted_at is null
  where shipment.quotation_id = p_quotation_id
    and (
      current_setting('role', true) = 'service_role'
      or (
        q.tenant_id = public.current_tenant_id()
        and (
          public.can_select_quotation(q.id)
          or (q.deleted_at is null and public.is_role(array['Finanzas']))
        )
      )
    )
    and shipment.operational_status not in ('Cancelada', 'Cancelado')
$$;

-- La reserva mantiene las políticas y la cuota del usuario. El cierre recibe mediciones del servidor.
drop function public.ai_assistant_finish(uuid,text,integer,integer,integer,integer,numeric,integer,integer);

create function public.ai_assistant_finish(p_usage_id uuid,p_tenant_id uuid,p_profile_id uuid,p_status text,p_input_tokens integer,p_output_tokens integer,
 p_cache_read_tokens integer,p_cache_write_tokens integer,p_gateway_credits numeric,p_tool_calls integer,p_duration_ms integer) returns void
language plpgsql security invoker set search_path=public as $$
begin
 if p_status is null or p_status not in ('Respondida','Error') then raise exception 'Estado invalido';end if;
 update public.ai_assistant_usage set status=p_status,
  input_tokens=greatest(coalesce(p_input_tokens,0),0), output_tokens=greatest(coalesce(p_output_tokens,0),0),
  cache_read_tokens=greatest(coalesce(p_cache_read_tokens,0),0), cache_write_tokens=greatest(coalesce(p_cache_write_tokens,0),0),
  gateway_credits=greatest(coalesce(p_gateway_credits,0),0), tool_calls=least(greatest(coalesce(p_tool_calls,0),0),100),
  duration_ms=least(greatest(coalesce(p_duration_ms,0),0),600000), finished_at=now()
 where id=p_usage_id and tenant_id=p_tenant_id and profile_id=p_profile_id and status='En curso';
 if not found then raise exception 'Pregunta no disponible' using errcode='42501';end if;
end;
$$;

revoke all on function public.ai_assistant_finish(uuid,uuid,uuid,text,integer,integer,integer,integer,numeric,integer,integer)
  from public, anon, authenticated;
grant execute on function public.ai_assistant_finish(uuid,uuid,uuid,text,integer,integer,integer,integer,numeric,integer,integer)
  to service_role;

notify pgrst, 'reload schema';
