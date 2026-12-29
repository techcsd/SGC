-- EN3: jefe de flota ve el detalle de un chofer; un chofer no ve a otro; dos roles = un solo checklist;
-- «Recordarle» máximo 1 al día. Termina en ROLLBACK.
begin;
do $$
declare v_jefe uuid; v_a uuid; v_b uuid; v_d jsonb; n int; v_fallo boolean := false; v_dia date;
begin
  select id into v_jefe from sgc.usuarios where activo order by id limit 1;
  select id into v_a from sgc.usuarios where activo and id <> v_jefe order by id limit 1;
  select id into v_b from sgc.usuarios where activo and id not in (v_jefe, v_a) order by id limit 1;
  update sgc.usuarios set es_prueba = false where id in (v_jefe, v_a, v_b);
  delete from sgc.usuarios_roles where usuario_id in (v_jefe, v_a, v_b);
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_jefe, id from sgc.roles where codigo = 'jefe_flota';
  insert into sgc.usuarios_roles (usuario_id, rol_id)
    select v_a, id from sgc.roles where codigo in ('chofer_transportista', 'chofer_privado');
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_b, id from sgc.roles where codigo = 'chofer_transportista';
  insert into sgc.agente_personal (usuario_id, activo) values (v_a, true), (v_b, true)
    on conflict (usuario_id) do update set activo = true;
  delete from sgc.agente_entregas where usuario_id in (v_a, v_b);

  -- Próximo día laborable (lunes-sábado) para generar.
  v_dia := current_date + 1;
  if extract(isodow from v_dia) = 7 then v_dia := v_dia + 1; end if;
  perform sgc.agente_entregas_generar(v_dia, v_dia);
  select count(*) into n from sgc.agente_entregas en join sgc.agente_entregables e on e.id = en.entregable_id
   where en.usuario_id = v_a and e.detector = 'checklist_vehiculo';
  if n <> 1 then raise exception 'FALLA: con dos roles esperaba 1 checklist, hay %', n; end if;
  perform sgc.agente_entregas_generar(v_dia, v_dia);
  select count(*) into n from sgc.agente_entregas en join sgc.agente_entregables e on e.id = en.entregable_id
   where en.usuario_id = v_a and e.detector = 'checklist_vehiculo';
  if n <> 1 then raise exception 'FALLA: la segunda corrida duplicó (%)', n; end if;

  update sgc.agente_entregas set estado = 'atrasado', periodo = current_date - 1, vence_at = now() - interval '1 day'
   where usuario_id = v_a;

  perform set_config('request.jwt.claims', json_build_object('sub', v_jefe, 'role', 'authenticated')::text, true);
  v_d := sgc.agente_equipo_detalle(v_a);
  if v_d is null or jsonb_array_length(v_d -> 'atrasadas') < 1 then raise exception 'FALLA: el jefe no ve las atrasadas: %', v_d; end if;
  if v_d::text like '%evidencia_nota%' then raise exception 'FALLA: el detalle expone texto libre'; end if;

  perform sgc.agente_solicitud_crear(v_a, '¿Puedes completar lo atrasado?', '{"origen":"recordatorio_equipo"}'::jsonb);
  begin
    perform sgc.agente_solicitud_crear(v_a, 'otra vez', '{"origen":"recordatorio_equipo"}'::jsonb);
  exception when sqlstate '22023' then v_fallo := true;
  end;
  if not v_fallo then raise exception 'FALLA: dejó recordar dos veces el mismo día'; end if;
  if not (sgc.agente_equipo_detalle(v_a) ->> 'recordado_hoy')::boolean then raise exception 'FALLA: recordado_hoy'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  if sgc.agente_equipo_detalle(v_a) is not null then raise exception 'FALLA: un chofer vio a otro'; end if;
end $$;
rollback;
