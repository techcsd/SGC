create or replace function sgc.alquiler_gestor()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select auth.uid() is not null and (sgc.is_admin() or (sgc.tiene_modulo('alquiler') and not sgc.alquiler_tiene_rol_externo()))
$$;
