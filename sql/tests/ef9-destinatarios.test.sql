-- Pruebas EF9 destinatarios (DEV). Solo lectura + rollback. Termina en excepción 'RESULT: ...'.
do $$
declare
  res jsonb := '{}'::jsonb; n int; r record;
begin
  res := res || jsonb_build_object(
    'entregable_ok',        sgc.es_correo_entregable('ana@constructorasd.com', false),
    'entregable_qa',        sgc.es_correo_entregable('qa_admin@constructorasd.com', false),
    'entregable_local',     sgc.es_correo_entregable('chofer@csd.local', false),
    'entregable_test',      sgc.es_correo_entregable('test.user@gmail.com', false),
    'entregable_prueba',    sgc.es_correo_entregable('ana@constructorasd.com', true),
    'entregable_invalido',  sgc.es_correo_entregable('no-es-correo', false),
    'entregable_null',      sgc.es_correo_entregable(null, false));

  -- el filtro se puede apagar (dev): sigue exigiendo un correo con forma válida
  update sgc.parametros set valor = 'false' where clave = 'correo_filtro_prueba';
  res := res || jsonb_build_object('filtro_off_qa', sgc.es_correo_entregable('qa_admin@constructorasd.com', false),
                                   'filtro_off_invalido', sgc.es_correo_entregable('xx', false));
  update sgc.parametros set valor = 'true' where clave = 'correo_filtro_prueba';

  -- requisición «creada»: nadie de prueba y solo quien aprueba/despacha/compra
  select count(*) into n from sgc.usuarios_destinatarios_requisicion() x
    where x.email ~* '^qa_' or x.email ~* '\.local$';
  res := res || jsonb_build_object('req_destinatarios_no_entregables', n);
  select count(*) into n from sgc.usuarios_destinatarios_requisicion() x
    join sgc.usuarios u on u.email = x.email
    where not (coalesce(u.puede_despachar, false) or exists (select 1 from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id
         where ur.usuario_id = u.id and (ro.codigo in ('guarda_almacen','logistica','coord_compras') or 'admin' = any(ro.modulos))));
  res := res || jsonb_build_object('req_destinatarios_fuera_de_lista', n);

  -- entrega por correo: un rol fuera de la lista queda excluido con regla_correo; en in_app NO se excluye por esa regla
  select count(*) into n from sgc.destinatarios_notificacion('entrega', 'inventario', null, 'email') d where d.excluido_por = 'regla_correo';
  res := res || jsonb_build_object('entrega_email_excluidos_por_regla', n > 0);
  select count(*) into n from sgc.destinatarios_notificacion('entrega', 'inventario', null, 'in_app') d where d.excluido_por in ('regla_correo', 'no_entregable');
  res := res || jsonb_build_object('entrega_inapp_excluidos_por_regla_correo', n);
  select count(*) into n from sgc.destinatarios_notificacion('entrega', 'inventario', null, 'email') d where d.excluido_por is null;
  res := res || jsonb_build_object('entrega_email_incluidos', n);

  -- la regla «solo correo» no toca la notificación dentro de la app
  select count(*) into n from sgc.usuarios u where u.activo and sgc.notif_regla_habilitado(u.id, 'entrega') = false;
  res := res || jsonb_build_object('entrega_inapp_deshabilitados', n);

  -- uso del día (estructura)
  perform set_config('request.jwt.claim.role', 'service_role', true);
  res := res || jsonb_build_object('uso_hoy_tiene_tope', (sgc.correo_uso_hoy() ? 'tope'));
  raise exception 'RESULT: %', res;
end $$;
