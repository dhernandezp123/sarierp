-- Condiciones de carga que piden agentes y navieras: fecha de carga lista,
-- mercancía peligrosa (IMO/UN) y apilable por línea de carga suelta.
-- Todas aceptan null = "Por confirmar"; las cotizaciones existentes no se
-- rellenan. Se persisten en las funciones canónicas de creación y edición
-- sin cambiar sus roles, tenancy, bloqueos de revisión ni grants.

alter table public.quotations
  add column cargo_ready_date date,
  add column dangerous_goods boolean,
  add column dg_un_numbers text,
  add column dg_imo_class text,
  add column dg_packing_group text;

alter table public.quotations
  add constraint quotations_dg_un_numbers_format
    check (dg_un_numbers ~ '^UN[0-9]{4}(; UN[0-9]{4})*$'),
  add constraint quotations_dg_imo_class_valid
    check (dg_imo_class in ('1.1','1.2','1.3','1.4','1.5','1.6','2.1','2.2','2.3',
      '3','4.1','4.2','4.3','5.1','5.2','6.1','6.2','7','8','9')),
  add constraint quotations_dg_packing_group_valid
    check (dg_packing_group in ('I','II','III')),
  add constraint quotations_dg_details_require_dangerous
    check (dangerous_goods is true
      or (dg_un_numbers is null and dg_imo_class is null and dg_packing_group is null));

comment on column public.quotations.cargo_ready_date is 'Fecha de carga lista; null = por confirmar.';
comment on column public.quotations.dangerous_goods is 'Mercancía peligrosa: true/false; null = por confirmar.';
comment on column public.quotations.dg_un_numbers is 'Números UN normalizados ("UN1263; UN1993"), solo si dangerous_goods.';

alter table public.quotation_cargo_lines add column stackable boolean;
comment on column public.quotation_cargo_lines.stackable is 'Apilable; null = por confirmar.';

do $cargo_conditions$
declare
  d text;
  sig text;
  before_text text;
  after_text text;
  cargo_cols constant text := 'dimension_unit, weight_lbs, ft3, cbm';
  cargo_value constant text := 'nullif(value->>''cbm'', '''')::numeric';
begin
  -- Creación: columnas de la cotización y de las líneas de carga.
  sig := 'public.create_quotation_with_child_lines_aud01_internal(jsonb,jsonb,jsonb,jsonb)';
  d := pg_get_functiondef(sig::regprocedure);
  before_text := 'duplicated_from, client_notes, created_at';
  if (length(d) - length(replace(d, before_text, ''))) / length(before_text) <> 1
    or strpos(d, 'dangerous_goods') > 0 then
    raise exception 'Unexpected quotation creation columns; review canonical function';
  end if;
  d := replace(d, before_text,
    'cargo_ready_date, dangerous_goods, dg_un_numbers, dg_imo_class, dg_packing_group, ' || before_text);
  before_text := 'nullif(p_quotation_data->>''duplicated_from'', '''')::uuid,';
  if (length(d) - length(replace(d, before_text, ''))) / length(before_text) <> 1 then
    raise exception 'Quotation creation values missing';
  end if;
  d := replace(d, before_text,
    'nullif(p_quotation_data->>''cargo_ready_date'', '''')::date, '
    || '(p_quotation_data->>''dangerous_goods'')::boolean, '
    || 'nullif(p_quotation_data->>''dg_un_numbers'', ''''), '
    || 'nullif(p_quotation_data->>''dg_imo_class'', ''''), '
    || 'nullif(p_quotation_data->>''dg_packing_group'', ''''), ' || before_text);
  if (length(d) - length(replace(d, cargo_cols, ''))) / length(cargo_cols) <> 1
    or (length(d) - length(replace(d, cargo_value, ''))) / length(cargo_value) <> 1 then
    raise exception 'Cargo line creation columns changed; review canonical function';
  end if;
  d := replace(d, cargo_cols, cargo_cols || ', stackable');
  d := replace(d, cargo_value, cargo_value || ', (value->>''stackable'')::boolean');
  execute d;

  -- Reemplazo de líneas desde la edición.
  sig := 'public.replace_quotation_child_lines_aud01_internal(uuid,boolean,jsonb,boolean,jsonb,boolean,jsonb)';
  d := pg_get_functiondef(sig::regprocedure);
  if (length(d) - length(replace(d, cargo_cols, ''))) / length(cargo_cols) <> 1
    or (length(d) - length(replace(d, cargo_value, ''))) / length(cargo_value) <> 1
    or strpos(d, 'stackable') > 0 then
    raise exception 'Cargo line replacement columns changed; review canonical function';
  end if;
  d := replace(d, cargo_cols, cargo_cols || ', stackable');
  d := replace(d, cargo_value, cargo_value || ', (value->>''stackable'')::boolean');
  execute d;

  -- Edición: lista permitida y asignación.
  sig := 'public.save_quotation_edit(uuid,text,jsonb,boolean,jsonb,boolean,jsonb,boolean,jsonb,boolean,bigint,text)';
  d := pg_get_functiondef(sig::regprocedure);
  before_text := '''cliente_id'', ''service_product'', ''quote_type''';
  if strpos(d, before_text) = 0 or strpos(d, 'dangerous_goods') > 0 then
    raise exception 'Quotation edit allowlist missing';
  end if;
  d := replace(d, before_text,
    '''cargo_ready_date'', ''dangerous_goods'', ''dg_un_numbers'', ''dg_imo_class'', ''dg_packing_group'', ' || before_text);
  before_text := 'client_notes = v_new.client_notes,';
  if (length(d) - length(replace(d, before_text, ''))) / length(before_text) <> 1 then
    raise exception 'Quotation edit assignment missing';
  end if;
  d := replace(d, before_text,
    'cargo_ready_date = v_new.cargo_ready_date, dangerous_goods = v_new.dangerous_goods, '
    || 'dg_un_numbers = v_new.dg_un_numbers, dg_imo_class = v_new.dg_imo_class, '
    || 'dg_packing_group = v_new.dg_packing_group, ' || before_text);
  execute d;
end
$cargo_conditions$;
