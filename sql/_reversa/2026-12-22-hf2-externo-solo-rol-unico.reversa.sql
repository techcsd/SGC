-- Reversa de hf2: vuelve a la definición anterior (externo = tiene el rol, aunque tenga otros).
drop trigger if exists tg_alquiler_sync_es_externo on sgc.usuarios_roles;
drop function if exists sgc.tg_alquiler_sync_es_externo();
create or replace function sgc.alquiler_es_externo(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                  where ur.usuario_id = p_uid and r.codigo = 'alquiler_externo')
$$;
create or replace function sgc.alquiler_gestor()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select auth.uid() is not null and (sgc.is_admin() or (sgc.tiene_modulo('alquiler') and not sgc.alquiler_es_externo()))
$$;
drop function if exists sgc.alquiler_tiene_rol_externo(uuid);
update sgc.usuarios u set es_externo = true where sgc.alquiler_es_externo(u.id) and not u.es_externo;
