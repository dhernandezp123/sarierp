\set ON_ERROR_STOP on
-- AI-01. Solo base desechable con el historial completo. Todos los fixtures revierten.
begin;
create function pg_temp.assert_true(value boolean, message text)
returns void language plpgsql as $$
begin
  if not coalesce(value, false) then raise exception 'ASSERTION FAILED: %', message; end if;
end;
$$;
create function pg_temp.expect_error(command text, fragment text, message text)
returns void language plpgsql as $$
begin
  begin
    execute command;
  exception when others then
    if position(fragment in sqlerrm) > 0 then return; end if;
    raise exception 'ASSERTION FAILED: % (error inesperado: %)', message, sqlerrm;
  end;
  raise exception 'ASSERTION FAILED: % (no fallo)', message;
end;
$$;
create function pg_temp.as_user(n integer)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', 'a1a10000-0000-4000-8000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text, true);
end;
$$;

-- 1 Admin A, 2 Ventas A (Gerencia), 3 Contabilidad A, 4 Cliente A, 5 Admin B, 6 Ventas B, 7 Admin A inactivo
insert into public.tenants(id, slug, name) values
  ('a1a10000-0000-4000-8000-000000000100', 'ai01-a', 'IA A'),
  ('a1a10000-0000-4000-8000-000000000200', 'ai01-b', 'IA B');
insert into auth.users(id, aud, role, email, raw_user_meta_data)
select ('a1a10000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'authenticated', 'authenticated', 'ai01-' || n || '@test.local', '{}'::jsonb
from generate_series(1, 7) n;
update public.profiles set
  rol = (case right(id::text, 3) when '001' then 'Admin' when '003' then 'Contabilidad' when '004' then 'Cliente'
    when '005' then 'Admin' when '007' then 'Admin' else 'Ventas' end)::public.user_role,
  nombre = 'Usuario ' || right(id::text, 1), status = 'Aprobado', is_active = right(id::text, 3) <> '007', is_platform_admin = false,
  tenant_id = case when right(id::text, 3) in ('005', '006') then 'a1a10000-0000-4000-8000-000000000200'::uuid else 'a1a10000-0000-4000-8000-000000000100'::uuid end
where id::text like 'a1a10000-%';

create temp table ids(name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, service_role;

set local role authenticated;

-- Estado y acceso inicial: Admin siempre; el resto solo con permiso; Cliente e inactivos nunca.
select pg_temp.as_user(1);
select pg_temp.assert_true((select has_access and is_admin and daily_limit = 40 and used_today = 0 from public.ai_assistant_my_status()), 'Admin tiene acceso por defecto');
select pg_temp.as_user(2);
select pg_temp.assert_true((select not has_access and not is_admin from public.ai_assistant_my_status()), 'Ventas sin permiso no tiene acceso');
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'No tienes acceso', 'Ventas sin permiso no pregunta');
select pg_temp.as_user(4);
select pg_temp.assert_true((select not has_access from public.ai_assistant_my_status()), 'Cliente no tiene acceso');
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'No tienes acceso', 'Cliente no pregunta');
select pg_temp.as_user(7);
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'No tienes acceso', 'Admin inactivo no pregunta');

-- Permisos: solo Admin, solo usuarios internos activos de su empresa que no sean Admin.
select pg_temp.as_user(2);
select pg_temp.expect_error($$select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000002', true)$$, 'No autorizado', 'Ventas no se otorga acceso');
select pg_temp.expect_error($$select public.ai_assistant_set_daily_limit(100)$$, 'No autorizado', 'Ventas no cambia el limite');
select pg_temp.as_user(1);
select pg_temp.expect_error($$select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000006', true)$$, 'Usuario no disponible', 'no otorga a usuarios de otra empresa');
select pg_temp.expect_error($$select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000004', true)$$, 'Usuario no disponible', 'no otorga a clientes');
select pg_temp.expect_error($$select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000001', true)$$, 'Usuario no disponible', 'Admin no necesita permiso');
select pg_temp.expect_error($$select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000002', null)$$, 'Indica si', 'permiso sin valor');
select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000002', true);
select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000002', true);
select pg_temp.assert_true((select count(*) = 1 from public.ai_assistant_access), 'permiso idempotente y visible para Admin');
select pg_temp.expect_error($$select public.ai_assistant_set_daily_limit(0)$$, 'entre 1 y 500', 'limite minimo');
select pg_temp.expect_error($$select public.ai_assistant_set_daily_limit(501)$$, 'entre 1 y 500', 'limite maximo');
select public.ai_assistant_set_daily_limit(2);
select pg_temp.as_user(5);
select public.ai_assistant_set_daily_limit(300);
select pg_temp.assert_true((select count(*) = 0 from public.ai_assistant_access), 'Admin de otra empresa no ve permisos ajenos');
select pg_temp.assert_true((select daily_limit = 300 from public.ai_assistant_my_status()), 'cada empresa tiene su limite');

-- Preguntas: limite diario atomico por usuario.
select pg_temp.as_user(2);
select pg_temp.assert_true((select has_access and daily_limit = 2 and used_today = 0 from public.ai_assistant_my_status()), 'Ventas con permiso y limite de su empresa');
insert into ids select 'u1', public.ai_assistant_begin('claude-haiku-4-5');
insert into ids select 'u2', public.ai_assistant_begin('claude-haiku-4-5');
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'Alcanzaste el limite de 2', 'tercera pregunta del dia bloqueada');
select pg_temp.expect_error($$select public.ai_assistant_begin('')$$, 'Modelo invalido', 'modelo vacio');
select pg_temp.assert_true((select used_today = 2 from public.ai_assistant_my_status()), 'uso del dia contado');
select pg_temp.as_user(1);
insert into ids select 'u3', public.ai_assistant_begin('claude-haiku-4-5');
select pg_temp.assert_true((select used_today = 1 from public.ai_assistant_my_status()), 'el limite es por usuario');

-- Cierre: solo el servidor, con el perfil y la empresa de la reserva.
select pg_temp.as_user(2);
select pg_temp.expect_error(
  $$select public.ai_assistant_finish((select id from ids where name = 'u1'), 'a1a10000-0000-4000-8000-000000000100', auth.uid(), 'Respondida', 1, 1, 0, 0, 0, 0, 1)$$,
  'permission denied', 'usuario no puede cerrar una reserva propia'
);
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.ai_assistant_finish((select id from ids where name = 'u1'),
  'a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000002',
  'Respondida', 1200, 300, 5000, 900, 0.0135, 2, 4200);
select pg_temp.assert_true((select status = 'Respondida' and input_tokens = 1200 and gateway_credits = 0.0135 and tool_calls = 2 and finished_at is not null
  from public.ai_assistant_usage where id = (select id from ids where name = 'u1')), 'consumo del servidor registrado');
select pg_temp.expect_error(
  $$select public.ai_assistant_finish((select id from ids where name = 'u1'), 'a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000002', 'Respondida', 1, 1, 0, 0, 0, 0, 1)$$,
  'Pregunta no disponible', 'no se cierra dos veces'
);
select pg_temp.expect_error(
  $$select public.ai_assistant_finish((select id from ids where name = 'u2'), 'a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000002', 'En curso', 1, 1, 0, 0, 0, 0, 1)$$,
  'Estado invalido', 'estado final invalido'
);
select pg_temp.expect_error(
  $$select public.ai_assistant_finish((select id from ids where name = 'u3'), 'a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000002', 'Error', 1, 1, 0, 0, 0, 0, 1)$$,
  'Pregunta no disponible', 'la reserva pertenece a otro perfil'
);
select pg_temp.expect_error(
  $$select public.ai_assistant_finish((select id from ids where name = 'u2'), 'a1a10000-0000-4000-8000-000000000200', 'a1a10000-0000-4000-8000-000000000002', 'Error', 1, 1, 0, 0, 0, 0, 1)$$,
  'Pregunta no disponible', 'la reserva pertenece a otra empresa'
);
select public.ai_assistant_finish((select id from ids where name = 'u2'),
  'a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000002',
  'Error', -5, 10, 0, 0, -1, 999, 9999999);
select pg_temp.assert_true((select input_tokens = 0 and gateway_credits = 0 and tool_calls = 100 and duration_ms = 600000
  from public.ai_assistant_usage where id = (select id from ids where name = 'u2')), 'valores fuera de rango acotados');
reset role;
set local role authenticated;

-- Lectura por RLS: Admin ve su empresa; cada usuario solo lo propio; otra empresa nada.
select pg_temp.as_user(1);
select pg_temp.assert_true((select count(*) = 3 from public.ai_assistant_usage), 'Admin ve el consumo de su empresa');
select pg_temp.as_user(2);
select pg_temp.assert_true((select count(*) = 2 and bool_and(profile_id = auth.uid()) from public.ai_assistant_usage), 'usuario ve solo su consumo');
select pg_temp.assert_true((select count(*) = 1 from public.ai_assistant_access), 'usuario ve su propio permiso');
select pg_temp.as_user(3);
select pg_temp.assert_true((select count(*) = 0 from public.ai_assistant_usage), 'Contabilidad no ve consumo ajeno');
select pg_temp.assert_true((select count(*) = 0 from public.ai_assistant_access), 'Contabilidad no ve permisos ajenos');
select pg_temp.as_user(5);
select pg_temp.assert_true((select count(*) = 0 from public.ai_assistant_usage), 'otra empresa no ve consumo');
select pg_temp.as_user(4);
select pg_temp.assert_true((select count(*) = 0 from public.ai_assistant_settings), 'Cliente no lee configuracion');

-- Sin escrituras directas: todo pasa por RPC.
select pg_temp.as_user(1);
select pg_temp.expect_error($$insert into public.ai_assistant_usage(tenant_id, profile_id) values ('a1a10000-0000-4000-8000-000000000100', 'a1a10000-0000-4000-8000-000000000001')$$, 'permission denied', 'sin insert directo de consumo');
select pg_temp.expect_error($$update public.ai_assistant_usage set status = 'Respondida'$$, 'permission denied', 'sin update directo de consumo');
select pg_temp.expect_error($$delete from public.ai_assistant_access$$, 'permission denied', 'sin delete directo de permisos');
select pg_temp.expect_error($$insert into public.ai_assistant_settings(tenant_id, daily_question_limit) values ('a1a10000-0000-4000-8000-000000000100', 500)$$, 'permission denied', 'sin insert directo de limite');

-- Retirar el permiso corta el acceso de inmediato.
select public.ai_assistant_set_access('a1a10000-0000-4000-8000-000000000002', false);
select pg_temp.as_user(2);
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'No tienes acceso', 'permiso retirado');

-- El limite se reinicia al dia siguiente (hora de Honduras).
reset role;
update public.ai_assistant_usage set created_at = created_at - interval '1 day' where profile_id = 'a1a10000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.as_user(1);
select pg_temp.assert_true((select used_today = 0 from public.ai_assistant_my_status()), 'preguntas de ayer no cuentan hoy');

-- Anonimo sin acceso a las funciones.
reset role;
set local role anon;
select pg_temp.expect_error($$select public.ai_assistant_begin('claude-haiku-4-5')$$, 'permission denied', 'anon no ejecuta begin');
select pg_temp.expect_error($$select * from public.ai_assistant_my_status()$$, 'permission denied', 'anon no consulta estado');
reset role;
select pg_temp.assert_true(not has_function_privilege('anon', 'public.ai_assistant_set_access(uuid,boolean)', 'EXECUTE'), 'anon sin set_access');
select pg_temp.assert_true(not has_table_privilege('authenticated', 'public.ai_assistant_usage', 'INSERT'), 'authenticated sin INSERT');

rollback;
