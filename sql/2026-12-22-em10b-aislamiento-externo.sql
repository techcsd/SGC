-- EM10b: AISLAMIENTO del usuario externo de alquiler (rol `alquiler_externo`).
-- Hallazgo de la prueba: ~80 tablas/vistas de sgc se leen con «cualquier autenticado» (stock, proyectos, bodegas, artículos…).
-- Un externo NO debe ver nada de eso. Se agrega una política RESTRICTIVA a cada tabla (se suma con AND a las existentes:
-- no cambia lo que ven los usuarios de la empresa) y las vistas SECURITY DEFINER se filtran por la misma regla.
-- Tablas nuevas a futuro: la prueba sql/tests/em10-alquiler-maquinaria.test.sql las detecta; agrégales la política con
-- select sgc.alquiler_cerrar_tabla('nombre');

-- Rápida y estable (se evalúa una vez por consulta con el select envolvente).
create or replace function sgc.alquiler_cerrar_tabla(p_tabla text)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  execute format('drop policy if exists em10_externo_fuera on sgc.%I', p_tabla);
  execute format('create policy em10_externo_fuera on sgc.%I as restrictive for all to authenticated using ((select not sgc.alquiler_es_externo())) with check ((select not sgc.alquiler_es_externo()))', p_tabla);
end $$;
revoke all on function sgc.alquiler_cerrar_tabla(text) from public, anon, authenticated;
grant execute on function sgc.alquiler_cerrar_tabla(text) to service_role;

do $$
declare
  t record;
  -- Referencia inofensiva que la app necesita para arrancar, más las propias del módulo.
  libres text[] := array['roles','app_versiones','app_module_order','notif_tipo','zonas_horarias','config_entorno','ayuda_contenido',
                         'usuarios','usuarios_roles','clientes','alquiler_contratos','alquiler_contrato_personas',
                         'alquiler_reportes_diarios','alquiler_combustible'];
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'sgc' and c.relkind in ('r','p') and c.relrowsecurity and c.relname <> all (libres)
  loop
    perform sgc.alquiler_cerrar_tabla(t.relname);
  end loop;
end $$;

-- usuarios y usuarios_roles: el externo solo se ve a sí mismo.
drop policy if exists em10_externo_fuera on sgc.usuarios;
create policy em10_externo_fuera on sgc.usuarios as restrictive for select to authenticated
  using ((select not sgc.alquiler_es_externo()) or id = auth.uid());
drop policy if exists em10_externo_fuera on sgc.usuarios_roles;
create policy em10_externo_fuera on sgc.usuarios_roles as restrictive for select to authenticated
  using ((select not sgc.alquiler_es_externo()) or usuario_id = auth.uid());

-- Vistas que corren con los permisos de su dueño (saltan la RLS): se envuelven con el filtro.
do $$
declare v record; def text;
begin
  for v in select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'sgc' and c.relkind = 'v'
              and coalesce(c.reloptions::text, '') !~ 'security_invoker=(true|on)'
  loop
    def := rtrim(trim(pg_get_viewdef(v.oid, true)), ';');
    if def like '%alquiler_es_externo%' then continue; end if;
    execute format('create or replace view sgc.%I as select * from (%s) _x where not sgc.alquiler_es_externo()', v.relname, def);
  end loop;
end $$;
