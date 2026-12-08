-- EH13b — corrige eh13: el ayudante de SQL dinámico (_cuenta_segura) no se puede exponer a authenticated (ejecutaría SQL arbitrario).
-- shell_contadores() pasa a plpgsql con un bloque protegido por pieza (sin SQL dinámico) y el ayudante se elimina.
-- Reversa: sql/_reversa/2026-12-08-eh13-shell-contadores.sql (borra la función).
create or replace function sgc.shell_contadores()
returns jsonb language plpgsql stable security invoker set search_path to 'sgc','pg_temp'
as $$
declare r jsonb := '{}'::jsonb; v bigint;
begin
  begin select count(*) into v from sgc.solicitudes_compra where estado = 'pendiente'; r := r || jsonb_build_object('solicitudes_compra', v); exception when others then null; end;
  begin select count(*) into v from sgc.salidas_inventario where estado = 'despachado'; r := r || jsonb_build_object('salidas_despachadas', v); exception when others then null; end;
  begin select count(*) into v from sgc.aprobaciones_legales where estado = 'pendiente'; r := r || jsonb_build_object('aprobaciones_legales', v); exception when others then null; end;
  begin select count(*) into v from sgc.solicitudes_ausencia where estado = 'pendiente'; r := r || jsonb_build_object('solicitudes_ausencia', v); exception when others then null; end;
  begin select count(*) into v from sgc.alertas_cuadre where estado <> 'resuelta'; r := r || jsonb_build_object('alertas_cuadre', v); exception when others then null; end;
  begin select count(*) into v from sgc.reportes_usuario where estado <> 'resuelto'; r := r || jsonb_build_object('soporte', v); exception when others then null; end;
  begin select count(*) into v from sgc.tareas where asignado_a = auth.uid() and estado in ('pendiente','en_progreso'); r := r || jsonb_build_object('tareas', v); exception when others then null; end;
  begin v := sgc.contar_mensajes_no_leidos(); r := r || jsonb_build_object('mensajes', v); exception when others then null; end;
  begin v := sgc.mis_conduces_por_firmar_count(); r := r || jsonb_build_object('conduces_por_firmar', v); exception when others then null; end;
  begin v := sgc.material_no_catalogado_pendientes_count(); r := r || jsonb_build_object('material_no_catalogado', v); exception when others then null; end;
  begin v := sgc.conduces_por_implementar_count(); r := r || jsonb_build_object('conduces_por_implementar', v); exception when others then null; end;
  begin v := sgc.productos_por_dar_de_alta_count(); r := r || jsonb_build_object('productos_por_dar_de_alta', v); exception when others then null; end;
  begin select coalesce(sum(total), 0) into v from sgc.badges_modulos_app() where modulo = 'inventario'; r := r || jsonb_build_object('badges_inventario', v); exception when others then null; end;
  return r;
end $$;
revoke all on function sgc.shell_contadores() from public, anon;
grant execute on function sgc.shell_contadores() to authenticated;
drop function if exists sgc._cuenta_segura(text);
