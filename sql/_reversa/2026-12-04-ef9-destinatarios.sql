-- Reversa de EF9/EF10/EF11: vuelve a las definiciones previas y quita reglas, tipos, parámetros y tabla nuevos.
-- (Las reglas también se pueden revertir una a una desde Admin › Matriz sin tocar SQL.)

-- Reglas y tipos «solo correo»
delete from sgc.notif_regla where tipo in ('email_entrega', 'email_flota', 'email_soporte', 'email_compras', 'email_incidente');
delete from sgc.notif_tipo where tipo in ('email_entrega', 'email_flota', 'email_soporte', 'email_compras', 'email_incidente');
delete from sgc.parametros where clave in ('correo_filtro_prueba', 'correo_tope_diario', 'version_correo_activo');

-- Uso diario
drop function if exists sgc.correo_uso_hoy();
drop table if exists sgc.correo_uso;

-- Funciones: definición anterior (2026-09-27 CA1 / 2026-11-26 / base)
create or replace function sgc.destinatarios_notificacion(p_tipo text, p_modulo text default null, p_usuarios uuid[] default null, p_canal text default 'email')
returns table(usuario_id uuid, email text, nombre text, excluido_por text)
language plpgsql
stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
begin
  return query
  with base as (
    select distinct u.id, u.email::text as email, u.nombre::text as nombre
    from sgc.usuarios u
    where u.activo
      and (
        (p_usuarios is not null and u.id = any(p_usuarios))
        or (p_usuarios is null and p_modulo is not null and exists (
              select 1 from sgc.usuarios_roles ur
              join sgc.roles r on r.id = ur.rol_id
              where ur.usuario_id = u.id
                and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos))))
      )
  ),
  reglas as (
    select b.id,
           (select case
                     when nr.usuario_id is not null then 'regla_usuario'
                     when nr.rol is not null        then 'regla_rol'
                     else 'regla_global'
                   end
              from sgc.notif_regla nr
             where nr.tipo = p_tipo
               and (
                 nr.usuario_id = b.id
                 or (nr.usuario_id is null and nr.rol is null)
                 or (nr.usuario_id is null and nr.rol is not null and exists (
                       select 1 from sgc.usuarios_roles ur
                       join sgc.roles ro on ro.id = ur.rol_id
                       where ur.usuario_id = b.id and ro.codigo = nr.rol))
               )
               and nr.habilitado = false
             order by (nr.usuario_id is not null) desc, (nr.rol is not null) desc
             limit 1) as regla_bloquea
    from base b
  )
  select b.id, b.email, b.nombre,
         case
           when coalesce(sgc.notif_regla_habilitado(b.id, p_tipo), true) = false
             then coalesce(r.regla_bloquea, 'regla_global')
           when p_tipo in ('alarm-weekly-inspection','alarma-reporte-semanal')
                and not sgc.es_usuario_operativo_flota(b.id)
             then 'no_operativo'
           when exists (
                  select 1 from sgc.notif_pref_usuario np
                  where np.usuario_id = b.id and np.tipo = p_tipo and np.silenciado
                    and (np.definida_por is not null or sgc.puede_silenciar_notif(b.id, p_tipo)))
             then 'pref_usuario'
           else null
         end as excluido_por
  from base b
  left join reglas r on r.id = b.id;
end;
$function$;

create or replace function sgc.usuarios_con_modulo(p_modulo text)
returns table(email text, nombre text)
language sql
stable
as $function$
  select distinct u.email, u.nombre
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos));
$function$;

create or replace function sgc.usuarios_destinatarios_requisicion()
returns table(email text, nombre text)
language sql
stable
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select distinct u.email, u.nombre
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo
    and u.email is not null
    and not coalesce(u.es_prueba, false)
    and u.email not like 'qa\_%' and u.email not like '%.local'
    and ('inventario' = any(r.modulos) or 'admin' = any(r.modulos))
  union
  select distinct u.email, u.nombre
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo
    and u.email is not null
    and not coalesce(u.es_prueba, false)
    and u.email not like 'qa\_%' and u.email not like '%.local'
    and r.codigo in ('gerente_produccion', 'gerente_proyectos', 'jefe_ingenieros');
$function$;

drop function if exists sgc.es_correo_entregable(text, boolean);
