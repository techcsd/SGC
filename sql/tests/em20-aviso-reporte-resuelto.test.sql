-- EM20: resolver avisa UNA vez al autor, con código y ruta al reporte; reabrir o tocar otro campo no avisa. Todo se revierte.
begin;
do $$
declare v_u uuid; v_id uuid := gen_random_uuid(); v_cod text; n int;
begin
  select id into v_u from sgc.usuarios order by created_at limit 1;
  update sgc.notif_tipo set activo = true, canales = array['in_app'] where tipo = 'soporte';
  insert into sgc.reportes_usuario (id, usuario_id, tipo, asunto, descripcion)
    values (v_id, v_u, 'bug', 'em20 prueba', 'em20') returning codigo into v_cod;
  if not sgc.notif_permitida(v_u, 'soporte') then raise notice 'EM20: el usuario de prueba silenció soporte'; return; end if;

  update sgc.reportes_usuario set estado = 'resuelto' where id = v_id;
  update sgc.reportes_usuario set estado = 'resuelto', respuesta_admin = 'otra nota' where id = v_id;
  select count(*) into n from sgc.notificaciones
   where usuario_id = v_u and titulo = 'Tu reporte ' || v_cod || ' quedó resuelto' and ruta = '/soporte?id=' || v_id::text;
  if n <> 1 then raise exception 'EM20: se esperaba 1 aviso y hay %', n; end if;
  if pg_get_functiondef('sgc.ing_cerrar_lazo_reporte()'::regprocedure) like '%Tu reporte ya está resuelto%' then
    raise exception 'EM20: el agente sigue insertando su propio aviso';
  end if;
  raise notice 'EM20 OK';
end $$;
rollback;
