-- Prueba EK2: calendario espejo (RLS, columnas internas ocultas, eventos solo del dueño, RPCs, retención).
-- Corre en DEV dentro de una transacción (rollback).
begin;
do $$
declare
  v_a uuid; v_b uuid; v_admin uuid; n int; j jsonb; ok boolean; v_ev uuid;
begin
  select id into v_a from sgc.usuarios u where activo and not coalesce(es_prueba,false)
     and not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id where ur.usuario_id=u.id and r.codigo='admin') order by id limit 1;
  select id into v_b from sgc.usuarios u where activo and not coalesce(es_prueba,false) and id <> v_a
     and not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id where ur.usuario_id=u.id and r.codigo='admin') order by id limit 1;
  select ur.usuario_id into v_admin from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id join sgc.usuarios u on u.id=ur.usuario_id
   where r.codigo='admin' and u.activo and u.id not in (v_a, v_b) limit 1;

  -- 1) una cuenta por usuario real activo; el dominio decide pendiente / no_empresa
  if exists (select 1 from sgc.usuarios u where u.activo and not coalesce(u.es_prueba,false)
             and not exists (select 1 from sgc.calendario_cuentas c where c.usuario_id=u.id)) then
    raise exception 'FALLO: hay usuarios reales activos sin cuenta de calendario';
  end if;
  if exists (select 1 from sgc.calendario_cuentas c join sgc.usuarios u on u.id=c.usuario_id
             where lower(u.email) not like '%@constructorasd.com' and c.estado <> 'no_empresa') then
    raise exception 'FALLO: un correo fuera del dominio no quedó como no_empresa';
  end if;
  if exists (select 1 from sgc.calendario_cuentas c join sgc.usuarios u on u.id=c.usuario_id where coalesce(u.es_prueba,false)) then
    raise exception 'FALLO: un usuario de prueba tiene cuenta de calendario';
  end if;

  -- datos de prueba (como dueño de la tabla)
  insert into sgc.calendario_cuentas (usuario_id, email, estado, sync_token, canal_token)
    values (v_a, 'a@constructorasd.com', 'conectado', 'TOKEN-SECRETO', 'CANAL-SECRETO')
    on conflict (usuario_id) do update set estado='conectado', sync_token='TOKEN-SECRETO', canal_token='CANAL-SECRETO', ultimo_sync=now();
  insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio, fin) values
    (v_a, 'ek2-test-1', 'Evento de A', now() + interval '1 day', now() + interval '1 day 1 hour') returning id into v_ev;
  insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio, fin, privado) values
    (v_a, 'ek2-test-2', 'Ocupado', now() + interval '2 days', now() + interval '2 days 1 hour', true);
  insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio, fin) values
    (v_a, 'ek2-test-cancelado', 'Cancelado', now() + interval '1 day', now() + interval '1 day 1 hour');
  update sgc.calendario_eventos set estado='cancelado' where google_id='ek2-test-cancelado';
  insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio, fin) values
    (v_a, 'ek2-test-viejo', 'Viejo', now() - interval '120 days', now() - interval '120 days' + interval '1 hour');
  -- unique(usuario_id, google_id)
  begin
    insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio) values (v_a, 'ek2-test-1', 'dup', now());
    raise exception 'FALLO: permitió google_id duplicado';
  exception when unique_violation then null; end;

  -- 2) como A: ve lo suyo, nunca los tokens internos
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from sgc.calendario_eventos; if n < 3 then raise exception 'FALLO: A no ve sus eventos (%)', n; end if;
  begin
    perform sync_token from sgc.calendario_cuentas;
    raise exception 'FALLO: authenticated pudo leer sync_token';
  exception when insufficient_privilege then null; end;
  begin
    perform canal_token from sgc.calendario_cuentas;
    raise exception 'FALLO: authenticated pudo leer canal_token';
  exception when insufficient_privilege then null; end;
  begin
    insert into sgc.calendario_eventos (usuario_id, google_id, titulo, inicio) values (v_a, 'ek2-x', 'x', now());
    raise exception 'FALLO: authenticated pudo escribir eventos';
  exception when insufficient_privilege then null; end;
  j := sgc.calendario_mi_estado();
  if j->>'estado' <> 'conectado' or (j->>'minutos_desde_sync') is null then raise exception 'FALLO: mi_estado %', j; end if;
  select count(*) into n from sgc.calendario_mis_eventos(now(), now() + interval '10 days') where capa = 'google';
  if n <> 2 then raise exception 'FALLO: mis_eventos google esperaba 2 (sin cancelados), vio %', n; end if;
  if not exists (select 1 from sgc.calendario_mis_eventos(now(), now() + interval '10 days') where capa='google' and privado and titulo='Ocupado') then
    raise exception 'FALLO: el evento privado no aparece como Ocupado';
  end if;
  -- ventana > 200 días: se recorta, no falla; máximo 1000 filas
  select count(*) into n from sgc.calendario_mis_eventos(now(), now() + interval '5 years');
  if n > 1000 then raise exception 'FALLO: más de 1000 filas'; end if;
  if exists (select 1 from sgc.calendario_mis_eventos(now(), now() + interval '5 years') where inicio > now() + interval '201 days') then
    raise exception 'FALLO: la ventana no se recortó a 200 días';
  end if;
  reset role;

  -- 3) como B: no ve nada de A (ni cuenta ni eventos)
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from sgc.calendario_eventos where usuario_id = v_a; if n <> 0 then raise exception 'FALLO: B ve eventos de A'; end if;
  select count(*) into n from sgc.calendario_cuentas where usuario_id = v_a; if n <> 0 then raise exception 'FALLO: B ve la cuenta de A'; end if;
  select count(*) into n from sgc.calendario_mis_eventos(now(), now() + interval '10 days') where capa='google' and ref_id = v_ev::text;
  if n <> 0 then raise exception 'FALLO: mis_eventos de B trae eventos de A'; end if;
  reset role;

  -- 4) como admin: ve el ESTADO de la cuenta de A, nunca sus eventos
  if v_admin is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from sgc.calendario_cuentas where usuario_id = v_a; if n <> 1 then raise exception 'FALLO: admin no ve el estado de A'; end if;
    select count(*) into n from sgc.calendario_eventos where usuario_id = v_a; if n <> 0 then raise exception 'FALLO: admin ve eventos de A'; end if;
    begin
      perform canal_token from sgc.calendario_cuentas;
      raise exception 'FALLO: admin pudo leer canal_token';
    exception when insufficient_privilege then null; end;
    reset role;
  else raise notice 'sin admin distinto en dev: se omite el bloque admin';
  end if;

  -- 5) retención (misma sentencia del cron)
  delete from sgc.calendario_eventos where coalesce(fin, inicio) < now() - interval '90 days';
  if exists (select 1 from sgc.calendario_eventos where google_id = 'ek2-test-viejo') then raise exception 'FALLO: la retención no borró el evento viejo'; end if;
  if not exists (select 1 from sgc.calendario_eventos where google_id = 'ek2-test-1') then raise exception 'FALLO: la retención borró un evento vigente'; end if;

  -- 6) crons y familia
  if (select count(*) from cron.job where jobname in ('calendario-sync-respaldo','calendario-canales-renovar','calendario-retencion')) <> 3 then
    raise exception 'FALLO: faltan crons de calendario';
  end if;
  if not exists (select 1 from sgc.envios_automaticos where familia = 'calendario') then raise exception 'FALLO: falta la familia calendario'; end if;

  raise notice 'EK2 calendario espejo: OK';
end $$;
rollback;
