-- Reversa de 2026-12-14-ei-paridad-prod-de1-de3-de4.sql
-- Restaura las 3 funciones sobrescritas a como estaban en PROD el 14-dic-2026 y quita lo nuevo.
begin;
CREATE OR REPLACE FUNCTION sgc.choferes_activos()
 RETURNS TABLE(conductor_id uuid, nombre text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
  select c.id as conductor_id, coalesce(u.nombre, c.nombre) as nombre
  from sgc.conductores c
  left join sgc.usuarios u on u.id = c.usuario_id
  where coalesce(c.activo, true)
  order by nombre;
$function$;

CREATE OR REPLACE FUNCTION sgc.ofrecer_transferencia_conduce(p_salida_id uuid, p_a_conductor_id uuid, p_notas text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_salida sgc.salidas_inventario%rowtype;
  v_chk jsonb;
  v_a_usuario uuid; v_de_nombre text; v_id uuid; v_es_prueba boolean; v_fase text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  select * into v_salida from sgc.salidas_inventario where id = p_salida_id;
  if not found then raise exception 'Conduce no encontrado'; end if;

  -- CM4: misma regla que la web/app (conduce_puede_transferir). Mensaje claro si no se puede.
  v_chk := sgc.conduce_puede_transferir(p_salida_id);
  if not coalesce((v_chk->>'puede')::boolean, false) then
    raise exception '%', coalesce(v_chk->>'motivo', 'Este conduce no se puede transferir.') using errcode = 'DR423';
  end if;

  if p_a_conductor_id = v_salida.conductor_id then
    raise exception 'El conduce ya está a cargo de ese chofer';
  end if;
  if not exists (select 1 from sgc.conductores where id = p_a_conductor_id and coalesce(activo,true)) then
    raise exception 'Chofer destino no válido';
  end if;

  v_fase := sgc.conduce_fase(p_salida_id);
  v_es_prueba := coalesce(v_salida.es_prueba, false);
  -- El receptor designado (firma_pendiente_usuario_id) NO se toca: la firma la hace la obra.
  insert into sgc.conduce_transferencias (
    salida_id, de_conductor_id, a_conductor_id, ofrecida_por, notas,
    fase_al_transferir, es_prueba, es_prueba_origen)
  values (p_salida_id, v_salida.conductor_id, p_a_conductor_id, v_uid, nullif(trim(p_notas),''),
          v_fase, v_es_prueba, case when v_es_prueba then 'heredado' else 'manual' end)
  returning id into v_id;

  select usuario_id into v_a_usuario from sgc.conductores where id = p_a_conductor_id;
  select nombre into v_de_nombre from sgc.usuarios where id = v_uid;
  if v_a_usuario is not null then
    perform sgc.notificar(v_a_usuario, 'transporte',
      'Te ofrecen un conduce',
      format('%s quiere transferirte la responsabilidad de un conduce. Revísalo y acéptalo con foto y firma.',
             coalesce(v_de_nombre,'Un chofer')),
      '/transporte/conduces');
  end if;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION sgc.flota_documentos_emparejar(p_paginas jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_out jsonb := '[]'::jsonb;
  v_pag jsonb;
  v_placa text; v_vin text;
  v_veh record;
  v_cand jsonb;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('flota')) then
    raise exception 'No tienes acceso a Flota.' using errcode = '42501';
  end if;

  for v_pag in select * from jsonb_array_elements(coalesce(p_paginas, '[]'::jsonb))
  loop
    v_placa := sgc._placa_normalizada(v_pag->'campos'->>'placa');
    v_vin   := upper(regexp_replace(coalesce(v_pag->'campos'->>'chasis',''), '[^A-Za-z0-9]', '', 'g'));

    -- reverso/otro: no se empareja
    if coalesce(v_pag->>'tipo','') in ('reverso','otro') then
      v_out := v_out || (v_pag || jsonb_build_object('match', 'sin_vehiculo'));
      continue;
    end if;

    -- (a) placa exacta
    select v.id, v.placa, v.alias into v_veh
    from sgc.vehiculos v
    where v.activo and v_placa <> '' and sgc._placa_normalizada(v.placa) = v_placa
    limit 1;
    if found then
      v_out := v_out || (v_pag || jsonb_build_object('match','exacta','vehiculo_id',v_veh.id,
        'vehiculo_placa',v_veh.placa,'vehiculo_alias',v_veh.alias));
      continue;
    end if;

    -- (b) VIN exacto
    select v.id, v.placa, v.alias into v_veh
    from sgc.vehiculos v
    where v.activo and v_vin <> ''
      and upper(regexp_replace(coalesce(v.vin,''),'[^A-Za-z0-9]','','g')) = v_vin
    limit 1;
    if found then
      v_out := v_out || (v_pag || jsonb_build_object('match','vin','vehiculo_id',v_veh.id,
        'vehiculo_placa',v_veh.placa,'vehiculo_alias',v_veh.alias));
      continue;
    end if;

    -- (c) placa a 1 carácter → «Revisar» con candidatos (caso real F0:
    --     L441680 leída vs L441660/L540986 en el sistema)
    select coalesce(jsonb_agg(jsonb_build_object('vehiculo_id', v.id, 'placa', v.placa, 'alias', v.alias)), '[]'::jsonb)
      into v_cand
    from sgc.vehiculos v
    where v.activo and v_placa <> '' and sgc._texto_distancia1(sgc._placa_normalizada(v.placa), v_placa);
    if jsonb_array_length(v_cand) > 0 then
      v_out := v_out || (v_pag || jsonb_build_object('match','revisar','candidatos',v_cand));
      continue;
    end if;

    v_out := v_out || (v_pag || jsonb_build_object('match','sin_vehiculo'));
  end loop;

  return v_out;
end $function$;


drop function if exists sgc.recordar_transferencias_pendientes();
drop function if exists sgc.mis_transferencias_ofrecidas();
drop function if exists sgc.cancelar_transferencia_conduce(uuid);
drop function if exists sgc.badges_modulos_app();
drop function if exists sgc.flota_documentos_sugerir(jsonb);
drop function if exists sgc._placa_oculta(text);
alter table sgc.conduce_transferencias drop column if exists recordada_receptor_en;
alter table sgc.conduce_transferencias drop column if exists recordada_ofertante_en;
-- el stub es_usuario_demo (false) solo se quita si es el stub (no el real de dev):
do $r$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sgc' and p.proname = 'es_usuario_demo' and p.prosrc = 'select false') then
    drop function sgc.es_usuario_demo(uuid);
  end if;
end $r$;
commit;
