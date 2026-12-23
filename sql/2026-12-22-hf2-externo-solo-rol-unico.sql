-- HOTFIX alquiler (hf2): el rol «Operador de alquiler (externo)» solo aísla a quien NO tiene otro rol.
-- Problema: a un chofer de la empresa (rol chofer_transportista) se le asignó alquiler_externo para operar una máquina y la app/servidor
--   lo trataron como persona externa: solo veía Alquiler y la política em10_externo_fuera le ocultaba todo lo demás. Además, por tener el
--   módulo `alquiler`, habría pasado a ser GESTOR (ver tarifas, aprobar reportes).
-- Regla nueva:
--   · externo  = tiene el rol alquiler_externo Y NINGÚN otro rol  → aislamiento total (como antes).
--   · gestor   = admin, o módulo `alquiler` SIN el rol alquiler_externo (el rol externo nunca da poderes de gestión).
--   · personal de la empresa con el rol externo añadido = su propio rol + puede operar los contratos a los que lo asignen.
-- Idempotente. Reversa en sql/_reversa/.

create or replace function sgc.alquiler_tiene_rol_externo(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                  where ur.usuario_id = p_uid and r.codigo = 'alquiler_externo')
$$;

create or replace function sgc.alquiler_es_externo(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select sgc.alquiler_tiene_rol_externo(p_uid)
     and not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                      where ur.usuario_id = p_uid and r.codigo <> 'alquiler_externo')
$$;

create or replace function sgc.alquiler_gestor()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select auth.uid() is not null and (sgc.is_admin() or (sgc.tiene_modulo('alquiler') and not sgc.alquiler_tiene_rol_externo()))
$$;

-- La bandera usuarios.es_externo (oculta del directorio/chat) sigue a la regla: se realinea y se mantiene sola.
update sgc.usuarios u set es_externo = sgc.alquiler_es_externo(u.id), updated_at = now()
 where sgc.alquiler_tiene_rol_externo(u.id) and u.es_externo is distinct from sgc.alquiler_es_externo(u.id);

create or replace function sgc.tg_alquiler_sync_es_externo()
returns trigger language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_uid uuid := coalesce(new.usuario_id, old.usuario_id);
begin
  update sgc.usuarios set es_externo = sgc.alquiler_es_externo(v_uid)
   where id = v_uid and es_externo is distinct from sgc.alquiler_es_externo(v_uid)
     and (es_externo or sgc.alquiler_tiene_rol_externo(v_uid));
  return null;
end $$;

drop trigger if exists tg_alquiler_sync_es_externo on sgc.usuarios_roles;
create trigger tg_alquiler_sync_es_externo after insert or delete or update on sgc.usuarios_roles
  for each row execute function sgc.tg_alquiler_sync_es_externo();

revoke all on function sgc.alquiler_tiene_rol_externo(uuid) from public, anon;
grant execute on function sgc.alquiler_tiene_rol_externo(uuid) to authenticated, service_role;
revoke all on function sgc.alquiler_es_externo(uuid) from public, anon;
grant execute on function sgc.alquiler_es_externo(uuid) to authenticated, service_role;
revoke all on function sgc.alquiler_gestor() from public, anon;
grant execute on function sgc.alquiler_gestor() to authenticated, service_role;
