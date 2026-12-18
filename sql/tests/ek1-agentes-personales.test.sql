-- Prueba EK1: agentes personales (RLS, dedupe de entregas, trigger que no rompe, permisos de hechos, EK-H2).
-- Corre en DEV dentro de una transacción (rollback).
begin;
do $$
declare
  v_a uuid; v_b uuid; v_eng uuid; v_chofer uuid; v_rrhh uuid; v_gp uuid;
  v_h uuid; v_t uuid; n int; v_old uuid[]; v_new uuid[]; v_id uuid; v_proy uuid; v_e uuid;
begin
  select ur.usuario_id into v_eng    from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id join sgc.usuarios u on u.id=ur.usuario_id where r.codigo='ingeniero_campo' and not exists (select 1 from sgc.usuarios_roles x join sgc.roles rx on rx.id=x.rol_id where x.usuario_id=u.id and rx.codigo in ('admin','jefe_rrhh','abogado','gerencia','direccion')) and u.activo and not coalesce(u.es_prueba,false) limit 1;
  select ur.usuario_id into v_chofer from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id join sgc.usuarios u on u.id=ur.usuario_id where r.codigo='chofer_transportista' and u.id <> v_eng and not exists (select 1 from sgc.usuarios_roles x join sgc.roles rx on rx.id=x.rol_id where x.usuario_id=u.id and rx.codigo in ('admin','jefe_rrhh','abogado','gerencia','direccion')) and u.activo and not coalesce(u.es_prueba,false) limit 1;
  select ur.usuario_id into v_rrhh   from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id join sgc.usuarios u on u.id=ur.usuario_id where r.codigo='jefe_rrhh' and u.activo limit 1;
  select ur.usuario_id into v_gp     from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id join sgc.usuarios u on u.id=ur.usuario_id where r.codigo='gerente_proyectos' and u.id <> v_eng and not exists (select 1 from sgc.usuarios_roles x join sgc.roles rx on rx.id=x.rol_id where x.usuario_id=u.id and rx.codigo in ('admin','jefe_rrhh','abogado','gerencia','direccion')) and u.activo limit 1;
  select id into v_a from sgc.usuarios where activo and not coalesce(es_prueba,false) order by id limit 1;
  select id into v_b from sgc.usuarios where activo and not coalesce(es_prueba,false) and id <> v_a order by id limit 1;
  select id into v_proy from sgc.proyectos limit 1;

  -- 1) Un agente por usuario real activo (backfill + trigger)
  if exists (select 1 from sgc.usuarios u where u.activo and not coalesce(u.es_prueba,false) and not exists (select 1 from sgc.agente_personal ap where ap.usuario_id = u.id)) then
    raise exception 'FALLO: hay usuarios reales activos sin agente personal';
  end if;
  if exists (select 1 from sgc.agente_personal ap join sgc.usuarios u on u.id=ap.usuario_id where coalesce(u.es_prueba,false)) then
    raise exception 'FALLO: un usuario de prueba tiene agente personal';
  end if;

  -- 2) Dedupe de entregas: generar dos veces no duplica
  perform sgc.agente_entregas_generar(current_date, current_date + 7);
  select count(*) into n from sgc.agente_entregas;
  perform sgc.agente_entregas_generar(current_date, current_date + 7);
  if (select count(*) from sgc.agente_entregas) <> n then raise exception 'FALLO: generar entregas duplicó filas'; end if;

  -- 3) Un hecho cierra la entrega que corresponde (bitácora del ingeniero)
  select en.id, en.entregable_id into v_id, v_e from sgc.agente_entregas en join sgc.agente_entregables e on e.id=en.entregable_id
   where en.usuario_id = v_eng and e.detector = 'bitacora_dia' and en.estado in ('pendiente','atrasado') and e.frecuencia='diaria' order by en.periodo limit 1;
  if v_id is not null then
    v_h := sgc.agente_registrar_hecho('bitacora_dia', v_eng, v_proy, 'bitacoras', gen_random_uuid(), 'Parte diario de prueba',
             ((select periodo from sgc.agente_entregas where id=v_id)::timestamp + interval '10 hours') at time zone 'America/Santo_Domingo');
    if (select estado from sgc.agente_entregas where id = v_id) <> 'entregado' then raise exception 'FALLO: el hecho no cerró la entrega'; end if;
  else
    raise notice 'sin entrega de bitácora abierta para el ingeniero: se omite el cierre';
  end if;

  -- 4) El trigger detector NO rompe la escritura original aunque el libro de hechos falle
  insert into sgc.tareas (titulo, estado, asignado_a, asignado_por) values ('Tarea de prueba EK1', 'pendiente', v_a, v_b) returning id into v_t;
  alter table sgc.agente_hechos add constraint ek1_boom check (false) not valid;
  update sgc.tareas set estado = 'completada' where id = v_t;
  if (select estado from sgc.tareas where id = v_t) <> 'completada' then raise exception 'FALLO: el trigger rompió la escritura original'; end if;
  alter table sgc.agente_hechos drop constraint ek1_boom;

  -- 5) Permisos de hechos: 3 casos
  insert into sgc.agente_hechos (id, tipo, usuario_id, proyecto_id, resumen) values
    ('00000000-0000-0000-0000-00000000e101', 'bitacora_dia', v_eng, v_proy, 'Parte diario'),
    ('00000000-0000-0000-0000-00000000e102', 'personal_doc_firmado', v_eng, null, 'Documento de personal firmado');
  if v_gp is not null and not sgc.agente_puede_ver_hecho(v_gp, '00000000-0000-0000-0000-00000000e101') then
    raise exception 'FALLO: el gerente de proyectos (módulo proyectos) debía ver la bitácora';
  end if;
  if v_chofer is not null and sgc.agente_puede_ver_hecho(v_chofer, '00000000-0000-0000-0000-00000000e101') then
    raise exception 'FALLO: un chofer sin vínculo con la obra NO debía ver la bitácora';
  end if;
  if v_chofer is not null and sgc.agente_puede_ver_hecho(v_chofer, '00000000-0000-0000-0000-00000000e102') then
    raise exception 'FALLO: RRHH sensible visible para un chofer';
  end if;
  if v_gp is not null and sgc.agente_puede_ver_hecho(v_gp, '00000000-0000-0000-0000-00000000e102') then
    raise exception 'FALLO: RRHH sensible visible para gerente de proyectos';
  end if;
  if v_rrhh is not null and not sgc.agente_puede_ver_hecho(v_rrhh, '00000000-0000-0000-0000-00000000e102') then
    raise exception 'FALLO: Jefe de RRHH debía ver el documento firmado';
  end if;
  if not sgc.agente_puede_ver_hecho(v_eng, '00000000-0000-0000-0000-00000000e102') then raise exception 'FALLO: el dueño debía ver su hecho'; end if;

  -- 6) EK-H2: destinatarios por ámbito = EXACTAMENTE los de la regla vieja escrita en SQL
  select coalesce(array_agg(distinct u.id order by u.id), '{}') into v_old
    from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id=u.id join sgc.roles r on r.id=ur.rol_id
   where u.activo and not coalesce(u.es_prueba,false) and r.codigo in ('jefe_flota','logistica');
  select coalesce(array_agg(x order by x), '{}') into v_new from unnest(sgc.agente_destinatarios('flota')) x;
  if v_old <> v_new then raise exception 'FALLO EK-H2 (flota): %  vs  %', v_old, v_new; end if;
  select coalesce(array_agg(distinct u.id order by u.id), '{}') into v_old
    from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id=u.id join sgc.roles r on r.id=ur.rol_id
   where u.activo and not coalesce(u.es_prueba,false)
     and (r.codigo in ('guarda_almacen','coord_compras','logistica') or (r.codigo='jefe_flota' and 'inventario' = any(r.modulos)));
  select coalesce(array_agg(x order by x), '{}') into v_new from unnest(sgc.agente_destinatarios('inventario')) x;
  if v_old <> v_new then raise exception 'FALLO EK-H2 (inventario): %  vs  %', v_old, v_new; end if;

  -- 7) RLS y RPC como usuario autenticado: recordatorios y preguntas son privados
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_id := sgc.agente_recordatorio_crear('Llamar al proveedor', now() + interval '1 hour');
  perform sgc.agente_recordatorio_posponer(v_id, 30);
  if (select count(*) from sgc.agente_recordatorios) <> 1 then raise exception 'FALLO: el usuario debe ver solo sus recordatorios'; end if;
  v_id := sgc.agente_solicitud_crear(v_b, '¿Ya mandaste la requisición?');
  begin
    perform sgc.agente_solicitud_crear(v_a, 'a mí mismo');
    raise exception 'FALLO: se permitió preguntarse a sí mismo';
  exception when sqlstate '22023' then null; end;
  perform sgc.agente_mi_panel();
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from sgc.agente_recordatorios) <> 0 then raise exception 'FALLO: otro usuario ve recordatorios ajenos'; end if;
  if (select count(*) from sgc.agente_solicitudes) <> 1 then raise exception 'FALLO: el destinatario debe ver la pregunta'; end if;
  perform sgc.agente_solicitud_responder(v_id, 'Sí, ya salió');
  reset role;
  if (select respondida_por from sgc.agente_solicitudes where id = v_id) <> 'persona' then raise exception 'FALLO: respuesta mal registrada'; end if;
end $$;
rollback;
