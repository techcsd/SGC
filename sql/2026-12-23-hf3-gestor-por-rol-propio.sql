-- HOTFIX alquiler (hf3): gestor = admin, o un rol DISTINTO del externo que aporte el módulo `alquiler`.
-- Problema (hf2): `not alquiler_tiene_rol_externo()` le quitaba el gestor a personal con logística/jefe de flota
-- al que se le añadió el rol externo para probar el módulo (caso Raykler).
create or replace function sgc.alquiler_gestor()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select auth.uid() is not null and (sgc.is_admin() or exists (
    select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
     where ur.usuario_id = auth.uid() and r.codigo <> 'alquiler_externo' and 'alquiler' = any(r.modulos)))
$$;
revoke all on function sgc.alquiler_gestor() from public, anon;
grant execute on function sgc.alquiler_gestor() to authenticated, service_role;
