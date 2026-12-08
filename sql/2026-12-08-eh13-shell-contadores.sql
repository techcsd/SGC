-- EH13 — los contadores (badges) del menú se pedían con ~17 llamadas separadas cada 60 s y al entrar.
-- shell_contadores() las devuelve en UNA llamada. SECURITY INVOKER: la RLS de cada tabla sigue aplicando como al usuario.
-- Cada pieza va protegida: si el usuario no tiene permiso para una, esa clave sale null (el cliente la pide aparte como antes).
-- Aditiva. Reversa: sql/_reversa/2026-12-08-eh13-shell-contadores.sql.
create or replace function sgc._cuenta_segura(p_sql text)
returns bigint language plpgsql stable security invoker set search_path to 'sgc','pg_temp'
as $$
declare v bigint;
begin
  execute p_sql into v;
  return v;
exception when others then
  return null;
end $$;

create or replace function sgc.shell_contadores()
returns jsonb language sql stable security invoker set search_path to 'sgc','pg_temp'
as $$
  select jsonb_build_object(
    'solicitudes_compra',      sgc._cuenta_segura($q$select count(*) from sgc.solicitudes_compra where estado = 'pendiente'$q$),
    'salidas_despachadas',     sgc._cuenta_segura($q$select count(*) from sgc.salidas_inventario where estado = 'despachado'$q$),
    'aprobaciones_legales',    sgc._cuenta_segura($q$select count(*) from sgc.aprobaciones_legales where estado = 'pendiente'$q$),
    'solicitudes_ausencia',    sgc._cuenta_segura($q$select count(*) from sgc.solicitudes_ausencia where estado = 'pendiente'$q$),
    'alertas_cuadre',          sgc._cuenta_segura($q$select count(*) from sgc.alertas_cuadre where estado <> 'resuelta'$q$),
    'soporte',                 sgc._cuenta_segura($q$select count(*) from sgc.reportes_usuario where estado <> 'resuelto'$q$),
    'tareas',                  sgc._cuenta_segura($q$select count(*) from sgc.tareas where asignado_a = auth.uid() and estado in ('pendiente','en_progreso')$q$),
    'mensajes',                sgc._cuenta_segura($q$select sgc.contar_mensajes_no_leidos()$q$),
    'conduces_por_firmar',     sgc._cuenta_segura($q$select sgc.mis_conduces_por_firmar_count()$q$),
    'material_no_catalogado',  sgc._cuenta_segura($q$select sgc.material_no_catalogado_pendientes_count()$q$),
    'conduces_por_implementar',sgc._cuenta_segura($q$select sgc.conduces_por_implementar_count()$q$),
    'productos_por_dar_de_alta',sgc._cuenta_segura($q$select sgc.productos_por_dar_de_alta_count()$q$),
    'badges_inventario',       sgc._cuenta_segura($q$select coalesce(sum(total), 0) from sgc.badges_modulos_app() where modulo = 'inventario'$q$)
  );
$$;
revoke all on function sgc.shell_contadores() from public, anon;
grant execute on function sgc.shell_contadores() to authenticated;
revoke all on function sgc._cuenta_segura(text) from public, anon, authenticated;
