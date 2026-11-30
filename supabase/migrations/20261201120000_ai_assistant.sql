-- AI-01. Asistente de IA para consultar datos del ERP.
-- Acceso: Admin siempre; otros usuarios internos solo con el permiso individual que otorga un Admin
-- (Gerencia). El asistente lee datos con la sesion del usuario, asi RLS y el filtro explicito por
-- tenant del servidor limitan cada consulta a la empresa de quien pregunta.
-- El consumo se registra por pregunta (tokens y creditos del gateway), sin guardar el texto.
-- Lecturas por RLS; todas las escrituras pasan por RPC security definer.

-- Perfil del usuario actual: aprobado, activo, interno y del tenant actual.
create function public.ai_assistant_current_role() returns text
language sql stable security definer set search_path=public as $$
 select p.rol::text from public.profiles p where p.id=auth.uid() and auth.uid() is not null
  and p.tenant_id=public.current_tenant_id() and p.status='Aprobado' and p.is_active is true
  and p.is_platform_admin is false and p.rol::text<>'Cliente';
$$;

create table public.ai_assistant_access (
 tenant_id uuid not null references public.tenants(id),
 profile_id uuid not null,
 granted_by uuid references auth.users(id), granted_at timestamptz not null default now(),
 primary key(tenant_id,profile_id),
 foreign key(tenant_id,profile_id) references public.profiles(tenant_id,id) on delete cascade
);

create table public.ai_assistant_settings (
 tenant_id uuid primary key references public.tenants(id),
 daily_question_limit integer not null default 40 check(daily_question_limit between 1 and 500),
 updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);

create table public.ai_assistant_usage (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
 profile_id uuid not null,
 status text not null default 'En curso' check(status in ('En curso','Respondida','Error')),
 model text check(length(model)<=80),
 input_tokens integer not null default 0 check(input_tokens>=0),
 output_tokens integer not null default 0 check(output_tokens>=0),
 cache_read_tokens integer not null default 0 check(cache_read_tokens>=0),
 cache_write_tokens integer not null default 0 check(cache_write_tokens>=0),
 gateway_credits numeric(14,6) not null default 0 check(gateway_credits>=0),
 tool_calls integer not null default 0 check(tool_calls between 0 and 100),
 duration_ms integer check(duration_ms between 0 and 600000),
 created_at timestamptz not null default now(), finished_at timestamptz,
 foreign key(tenant_id,profile_id) references public.profiles(tenant_id,id) on delete cascade
);
create index ai_assistant_usage_user_day on public.ai_assistant_usage(tenant_id,profile_id,created_at desc);

alter table public.ai_assistant_access enable row level security;
alter table public.ai_assistant_settings enable row level security;
alter table public.ai_assistant_usage enable row level security;

-- Admin ve permisos y consumo de su empresa; cada usuario ve su propio permiso y consumo.
create policy ai_assistant_access_read on public.ai_assistant_access for select to authenticated using(
 tenant_id=public.current_tenant_id() and (public.ai_assistant_current_role()='Admin'
  or (profile_id=auth.uid() and public.ai_assistant_current_role() is not null)));
create policy ai_assistant_settings_read on public.ai_assistant_settings for select to authenticated using(
 tenant_id=public.current_tenant_id() and public.ai_assistant_current_role() is not null);
create policy ai_assistant_usage_read on public.ai_assistant_usage for select to authenticated using(
 tenant_id=public.current_tenant_id() and (public.ai_assistant_current_role()='Admin'
  or (profile_id=auth.uid() and public.ai_assistant_current_role() is not null)));

revoke all on public.ai_assistant_access,public.ai_assistant_settings,public.ai_assistant_usage from public,anon,authenticated;
grant select on public.ai_assistant_access,public.ai_assistant_settings,public.ai_assistant_usage to authenticated;
grant all on public.ai_assistant_access,public.ai_assistant_settings,public.ai_assistant_usage to service_role;

-- Inicio del dia en Honduras, para el limite diario.
create function public.ai_assistant_day_start() returns timestamptz
language sql stable set search_path=public as $$
 select (date_trunc('day', now() at time zone 'America/Tegucigalpa')) at time zone 'America/Tegucigalpa';
$$;

-- Estado del usuario actual: si puede usar el asistente, su limite diario y lo usado hoy.
create function public.ai_assistant_my_status()
returns table(has_access boolean, is_admin boolean, daily_limit integer, used_today integer)
language plpgsql stable security definer set search_path=public as $$
declare v_role text:=public.ai_assistant_current_role(); v_tenant uuid:=public.current_tenant_id();
begin
 return query select
  v_role is not null and (v_role='Admin' or exists(select 1 from public.ai_assistant_access a where a.tenant_id=v_tenant and a.profile_id=auth.uid())),
  coalesce(v_role='Admin',false),
  coalesce((select s.daily_question_limit from public.ai_assistant_settings s where s.tenant_id=v_tenant),40),
  (select count(*)::integer from public.ai_assistant_usage u where u.tenant_id=v_tenant and u.profile_id=auth.uid()
    and u.created_at>=public.ai_assistant_day_start());
end;
$$;

-- Reserva una pregunta: valida acceso y limite diario de forma atomica por usuario.
create function public.ai_assistant_begin(p_model text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=public.current_tenant_id(); v_role text:=public.ai_assistant_current_role();
 v_limit integer; v_used integer; v_id uuid;
begin
 if v_role is null or (v_role<>'Admin' and not exists(select 1 from public.ai_assistant_access a
  where a.tenant_id=v_tenant and a.profile_id=auth.uid())) then
  raise exception 'No tienes acceso al asistente de IA' using errcode='42501';
 end if;
 if p_model is null or length(p_model) not between 1 and 80 then raise exception 'Modelo invalido';end if;
 perform pg_advisory_xact_lock(hashtextextended('ai-assistant:'||v_tenant||':'||auth.uid(),0));
 select coalesce((select s.daily_question_limit from public.ai_assistant_settings s where s.tenant_id=v_tenant),40) into v_limit;
 select count(*) into v_used from public.ai_assistant_usage u where u.tenant_id=v_tenant and u.profile_id=auth.uid()
  and u.created_at>=public.ai_assistant_day_start();
 if v_used>=v_limit then
  raise exception 'Alcanzaste el limite de % preguntas de hoy. Vuelve a intentarlo manana.', v_limit using errcode='P0001', hint='ai_daily_limit';
 end if;
 insert into public.ai_assistant_usage(tenant_id,profile_id,model) values(v_tenant,auth.uid(),p_model) returning id into v_id;
 return v_id;
end;
$$;

-- Cierra una pregunta propia en curso con el consumo reportado por el gateway.
create function public.ai_assistant_finish(p_usage_id uuid,p_status text,p_input_tokens integer,p_output_tokens integer,
 p_cache_read_tokens integer,p_cache_write_tokens integer,p_gateway_credits numeric,p_tool_calls integer,p_duration_ms integer) returns void
language plpgsql security definer set search_path=public as $$
begin
 if public.ai_assistant_current_role() is null then raise exception 'No autorizado' using errcode='42501';end if;
 if p_status is null or p_status not in ('Respondida','Error') then raise exception 'Estado invalido';end if;
 update public.ai_assistant_usage set status=p_status,
  input_tokens=greatest(coalesce(p_input_tokens,0),0), output_tokens=greatest(coalesce(p_output_tokens,0),0),
  cache_read_tokens=greatest(coalesce(p_cache_read_tokens,0),0), cache_write_tokens=greatest(coalesce(p_cache_write_tokens,0),0),
  gateway_credits=greatest(coalesce(p_gateway_credits,0),0), tool_calls=least(greatest(coalesce(p_tool_calls,0),0),100),
  duration_ms=least(greatest(coalesce(p_duration_ms,0),0),600000), finished_at=now()
 where id=p_usage_id and tenant_id=public.current_tenant_id() and profile_id=auth.uid() and status='En curso';
 if not found then raise exception 'Pregunta no disponible' using errcode='42501';end if;
end;
$$;

-- Admin: otorga o retira el permiso a un usuario interno de su empresa (Admin ya lo tiene siempre).
create function public.ai_assistant_set_access(p_profile_id uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=public.current_tenant_id();
begin
 if public.ai_assistant_current_role() is distinct from 'Admin' then raise exception 'No autorizado' using errcode='42501';end if;
 if p_enabled is null then raise exception 'Indica si se otorga o se retira el acceso';end if;
 if p_profile_id is null or not exists(select 1 from public.profiles p where p.id=p_profile_id and p.tenant_id=v_tenant
  and p.status='Aprobado' and p.is_active is true and p.is_platform_admin is false and p.rol::text not in ('Cliente','Admin'))
 then raise exception 'Usuario no disponible: debe ser un usuario interno activo que no sea Admin';end if;
 if p_enabled then
  insert into public.ai_assistant_access(tenant_id,profile_id,granted_by) values(v_tenant,p_profile_id,auth.uid())
  on conflict(tenant_id,profile_id) do nothing;
 else
  delete from public.ai_assistant_access where tenant_id=v_tenant and profile_id=p_profile_id;
 end if;
end;
$$;

-- Admin: limite diario de preguntas por usuario para su empresa.
create function public.ai_assistant_set_daily_limit(p_limit integer) returns void
language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=public.current_tenant_id();
begin
 if public.ai_assistant_current_role() is distinct from 'Admin' then raise exception 'No autorizado' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 500 then raise exception 'El limite debe estar entre 1 y 500 preguntas por dia';end if;
 insert into public.ai_assistant_settings(tenant_id,daily_question_limit,updated_by) values(v_tenant,p_limit,auth.uid())
 on conflict(tenant_id) do update set daily_question_limit=excluded.daily_question_limit,updated_by=auth.uid(),updated_at=now();
end;
$$;

revoke all on function public.ai_assistant_current_role(),public.ai_assistant_day_start(),public.ai_assistant_my_status(),
 public.ai_assistant_begin(text),public.ai_assistant_finish(uuid,text,integer,integer,integer,integer,numeric,integer,integer),
 public.ai_assistant_set_access(uuid,boolean),public.ai_assistant_set_daily_limit(integer) from public,anon;
grant execute on function public.ai_assistant_my_status(),public.ai_assistant_begin(text),
 public.ai_assistant_finish(uuid,text,integer,integer,integer,integer,numeric,integer,integer),
 public.ai_assistant_set_access(uuid,boolean),public.ai_assistant_set_daily_limit(integer) to authenticated;
-- Las policies RLS ejecutan el helper de rol con los permisos del usuario; solo devuelve su propio rol.
grant execute on function public.ai_assistant_current_role(),public.ai_assistant_day_start() to authenticated;
