-- 2026-12-01 -- PROMPT-162 F3 (ED11): «Transferencias pendientes» fallaba en PROD porque sgc.transferencias_pendientes_flota()
-- NO existe alli: la migracion de origen (2026-10-30-de4-transferencias.sql) depende de sgc.es_usuario_demo()
-- (2026-10-08-ck5-usuarios-demo.sql, «SOLO DEV, NUNCA a prod») y por eso no se pudo promover.
-- Esta migracion es AUTOCONTENIDA: define solo la funcion que usa la pantalla, con el cuerpo VIVO de dev (regla 19), sin demo.
-- Requiere sgc.conduce_transferencias, salidas_inventario, conductores (ya en prod via ah4/ah5/am4).
-- Reversa: sql/_reversa/2026-12-01-ed-transferencias-pendientes-fix.reversa.sql
begin;
set local lock_timeout = '3s';

create or replace function sgc.transferencias_pendientes_flota()
returns table(id uuid, salida_id uuid, ofrecida_en timestamptz, antiguedad_horas numeric, de_nombre text, a_nombre text,
              a_tiene_usuario boolean, notas text, conduce_obra text, conduce_bodega text)
language sql
stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select t.id, t.salida_id, t.ofrecida_en,
         round(extract(epoch from (now() - t.ofrecida_en)) / 3600, 1),
         coalesce(ud.nombre, dc.nombre), coalesce(ua.nombre, ac.nombre), (ac.usuario_id is not null),
         t.notas, p.nombre, b.nombre
  from sgc.conduce_transferencias t
  join sgc.salidas_inventario s on s.id = t.salida_id
  left join sgc.proyectos p on p.id = s.proyecto_id
  left join sgc.bodegas b on b.id = s.bodega_id
  left join sgc.conductores dc on dc.id = t.de_conductor_id
  left join sgc.usuarios ud on ud.id = dc.usuario_id
  left join sgc.conductores ac on ac.id = t.a_conductor_id
  left join sgc.usuarios ua on ua.id = ac.usuario_id
  where t.estado = 'ofrecida'
    and (sgc.is_admin() or sgc.es_flota_elevado())
    and (not coalesce(t.es_prueba,false) or sgc.is_admin())
  order by t.ofrecida_en asc;
$function$;

revoke all on function sgc.transferencias_pendientes_flota() from public, anon;
grant execute on function sgc.transferencias_pendientes_flota() to authenticated, service_role;

commit;
