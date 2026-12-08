-- FLOW-087: plantillas de líneas de venta. Pricing guarda cargos recurrentes
-- (por cliente o generales) con costo y venta sugeridos; al aplicarlas se
-- insertan como pricing_items normales, sujetos a sus guardas de escritura.

create function public.pricing_line_template_lines_valid(p_lines jsonb)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(p_lines) = 'array'
    and jsonb_array_length(p_lines) between 1 and 30
    and not exists (
      select 1 from jsonb_array_elements(p_lines) line
      where not (case when jsonb_typeof(line) <> 'object' then false else
        not exists (select 1 from jsonb_object_keys(line) key
          where key not in ('item_type', 'description', 'supplier', 'cost_amount', 'sale_amount',
            'taxable', 'quantity_mode', 'quantity', 'notes'))
        and coalesce(line->>'item_type' in ('Flete', 'Origen', 'Destino', 'Seguro', 'Documentación',
          'Aduana', 'Inland', 'Profit', 'Otro') and jsonb_typeof(line->'item_type') = 'string', false)
        and coalesce(jsonb_typeof(line->'description') = 'string'
          and length(btrim(line->>'description')) between 1 and 200, false)
        and coalesce(jsonb_typeof(line->'supplier') in ('string', 'null'), true)
        and coalesce(length(line->>'supplier') <= 120, true)
        and coalesce(jsonb_typeof(line->'notes') in ('string', 'null'), true)
        and coalesce(length(line->>'notes') <= 500, true)
        and coalesce(jsonb_typeof(line->'taxable') = 'boolean', false)
        and coalesce(line->>'quantity_mode' in ('fixed', 'per_container')
          and jsonb_typeof(line->'quantity_mode') = 'string', false)
        and case when jsonb_typeof(line->'cost_amount') = 'number'
          then (line->>'cost_amount')::numeric between 0 and 999999999 else false end
        and case when jsonb_typeof(line->'sale_amount') = 'number'
          then (line->>'sale_amount')::numeric between 0 and 999999999 else false end
        and case when jsonb_typeof(line->'quantity') = 'number'
          then (line->>'quantity')::numeric > 0 and (line->>'quantity')::numeric <= 9999 else false end
      end)
    ), false)
$$;
revoke all on function public.pricing_line_template_lines_valid(jsonb) from public, anon;
grant execute on function public.pricing_line_template_lines_valid(jsonb) to authenticated, service_role;

create table public.pricing_line_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  -- Nulo: plantilla general, disponible para cualquier cliente.
  cliente_id uuid,
  name text not null check (length(btrim(name)) between 1 and 120),
  -- Nulo: cualquier modalidad. Se compara con quotations.quote_type.
  quote_type text check (quote_type is null or length(btrim(quote_type)) between 1 and 40),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  lines jsonb not null check (public.pricing_line_template_lines_valid(lines)),
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, cliente_id) references public.clientes(tenant_id, id) on delete cascade
);
create unique index pricing_line_templates_active_name
  on public.pricing_line_templates (tenant_id, coalesce(cliente_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  where is_active;
create index pricing_line_templates_lookup
  on public.pricing_line_templates (tenant_id, cliente_id) where is_active;

alter table public.pricing_line_templates enable row level security;
-- Contienen costos internos: solo Admin/Pricing. Sin DELETE: se desactivan.
create policy pricing_line_templates_read on public.pricing_line_templates for select to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_approved_active_user()
    and public.can_manage_pricing_catalogs());
create policy pricing_line_templates_insert on public.pricing_line_templates for insert to authenticated
  with check (tenant_id = public.current_tenant_id() and public.is_approved_active_user()
    and public.can_manage_pricing_catalogs());
create policy pricing_line_templates_update on public.pricing_line_templates for update to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_approved_active_user()
    and public.can_manage_pricing_catalogs())
  with check (tenant_id = public.current_tenant_id() and public.is_approved_active_user()
    and public.can_manage_pricing_catalogs());
-- Los privilegios por defecto de Supabase dan ALL a anon/authenticated: se
-- dejan solo los que usan las políticas.
revoke all on public.pricing_line_templates from public, anon, authenticated;
grant select, insert, update on public.pricing_line_templates to authenticated;

create trigger pricing_line_templates_tenant_guard before insert or update on public.pricing_line_templates
  for each row execute function public.enforce_current_tenant_row();

-- La autoría la fija la base: el cliente no puede declararla.
create function public.stamp_pricing_line_template() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  new.name := btrim(new.name);
  new.quote_type := nullif(btrim(new.quote_type), '');
  return new;
end;
$$;
revoke all on function public.stamp_pricing_line_template() from public, anon, authenticated;
create trigger pricing_line_templates_stamp before insert or update on public.pricing_line_templates
  for each row execute function public.stamp_pricing_line_template();
