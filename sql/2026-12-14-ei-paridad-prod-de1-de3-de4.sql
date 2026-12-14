-- EI — PARIDAD PROD de las migraciones DE1/DE3/DE4 (30-oct-2026) que estaban en el ledger de dev y NO en prod
-- (hallazgo de salud del 14-dic-2026). Se compone de los archivos originales, con dos diferencias deliberadas:
--   · es_usuario_demo() se crea como stub (false) SOLO si no existe (prod); en dev no cambia nada.
--   · de4 sin la sección 5 (transferencias_pendientes_flota): prod ya tiene el arreglo posterior ED (2026-12-01).
-- Sobrescribe en prod 3 funciones (choferes_activos, ofrecer_transferencia_conduce, flota_documentos_emparejar):
-- las definiciones actuales de prod están en la reversa (sql/_reversa/2026-12-14-ei-paridad-prod-de1-de3-de4.reversa.sql).
-- Efecto: arregla las ofertas «fantasma» de transferencia de conduce, habilita cancelar/mis ofertas/recordatorios (los usa
-- agente-vigia-flota), badges_modulos_app y las sugerencias de documentos de Flota.

begin;

-- 0) es_usuario_demo(): lo usan de3/de4 (candado del grabador de demos, SOLO dev: ck5 dice «NUNCA a prod»). En prod no existe;
--    se crea un stub que devuelve false (= «no es usuario demo», comportamiento normal). Donde ya existe (dev) NO se toca.
do $paridad$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sgc' and p.proname = 'es_usuario_demo') then
    execute $f$create function sgc.es_usuario_demo(p_uid uuid default auth.uid()) returns boolean language sql stable security definer set search_path to 'sgc', 'pg_temp' as 'select false'$f$;
    execute 'grant execute on function sgc.es_usuario_demo(uuid) to authenticated, service_role';
  end if;
end $paridad$;

-- ===== DE1 =====
-- sql/2026-10-30-de1-sugerencias-documentos.sql — Ronda DE (PROMPT-126 F1, DE1/DE-02/DE-04)
-- Sugerencias con puntaje para documentos de flota «sin vehículo»/«revisar»
-- (Xaviel: "maybe we can add suggestions based on info that barely match").
-- Nunca asigna sola: siempre devuelve candidatos para que la persona elija.
--
--   node scripts/apply-migration.mjs sql/2026-10-30-de1-sugerencias-documentos.sql --env dev

create extension if not exists fuzzystrmatch with schema extensions;

-- ── 1) Placa "tapada" (DE-04): ≥4 X seguidas o con asterisco → no se compara ──
create or replace function sgc._placa_oculta(p text)
returns boolean language sql immutable
as $$ select coalesce(p,'') ~* 'X{4,}' or coalesce(p,'') like '%*%' $$;

-- ── 2) Sugerir vehículo para una página (DE-02) ───────────────────────────────
-- Entrada: UNA página leída { tipo, campos: {placa, chasis, marca, modelo, anio,
--   color, poliza, aseguradora} }. Salida: jsonb array (≤5) con
--   {vehiculo_id, placa, alias, marca, modelo, anio, color, responsable, puntos,
--    nivel, razones[]}, orden desc por puntos. Menos de 40 puntos no se incluye.
create or replace function sgc.flota_documentos_sugerir(p_pagina jsonb)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_placa_leida text := p_pagina->'campos'->>'placa';
  -- La oculta la puede marcar el lector (campos.placa=null, placa_oculta=true) o,
  -- si viene suelta (caso de uso directo de sugerir), se detecta por patrón.
  v_placa_oculta boolean := coalesce((p_pagina->>'placa_oculta')::boolean, false) or sgc._placa_oculta(v_placa_leida);
  v_placa text := case when v_placa_oculta then '' else sgc._placa_normalizada(v_placa_leida) end;
  v_vin text := upper(regexp_replace(coalesce(p_pagina->'campos'->>'chasis',''), '[^A-Za-z0-9]', '', 'g'));
  v_marca text := lower(trim(coalesce(p_pagina->'campos'->>'marca','')));
  v_modelo text := lower(trim(coalesce(p_pagina->'campos'->>'modelo','')));
  v_anio int := nullif(p_pagina->'campos'->>'anio','')::int;
  v_color text := lower(trim(coalesce(p_pagina->'campos'->>'color','')));
  v_poliza text := nullif(trim(coalesce(p_pagina->'campos'->>'poliza','')),'');
  v_aseg text := lower(trim(coalesce(p_pagina->'campos'->>'aseguradora','')));
  v_out jsonb := '[]'::jsonb;
  v_veh record;
  v_puntos int;
  v_razones text[];
  v_veh_vin text;
  v_dist int;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('flota')) then
    raise exception 'No tienes acceso a Flota.' using errcode = '42501';
  end if;

  for v_veh in
    select v.id, v.placa, v.alias, v.marca, v.modelo, v.anio, v.color, v.vin,
           v.numero_seguro, v.aseguradora, u.nombre as responsable
    from sgc.vehiculos v
    left join sgc.usuarios u on u.id = v.responsable_id
    where v.activo
  loop
    v_puntos := 0;
    v_razones := array[]::text[];

    -- placa: distancia ≤2 (nunca si está tapada en el documento)
    if v_placa <> '' and v_veh.placa is not null then
      v_dist := extensions.levenshtein(sgc._placa_normalizada(v_veh.placa), v_placa);
      if v_dist = 1 then
        v_puntos := v_puntos + 40; v_razones := v_razones || 'placa difiere en 1 carácter'::text;
      elsif v_dist = 2 then
        v_puntos := v_puntos + 25; v_razones := v_razones || 'placa difiere en 2 caracteres'::text;
      end if;
    end if;

    -- VIN: últimos 6 iguales, o distancia ≤2
    if v_vin <> '' and v_veh.vin is not null and length(v_vin) >= 6 then
      v_veh_vin := upper(regexp_replace(v_veh.vin, '[^A-Za-z0-9]', '', 'g'));
      if length(v_veh_vin) >= 6 and right(v_veh_vin, 6) = right(v_vin, 6) then
        v_puntos := v_puntos + 40; v_razones := v_razones || 'VIN coincide en los últimos 6 caracteres'::text;
      elsif extensions.levenshtein(v_veh_vin, v_vin) <= 2 then
        v_puntos := v_puntos + 35; v_razones := v_razones || 'VIN muy parecido (≤2 caracteres de diferencia)'::text;
      end if;
    end if;

    -- marca + modelo
    if v_marca <> '' and v_modelo <> ''
       and lower(coalesce(v_veh.marca,'')) like '%'||v_marca||'%'
       and lower(coalesce(v_veh.modelo,'')) like '%'||v_modelo||'%' then
      v_puntos := v_puntos + 20; v_razones := v_razones || 'marca y modelo coinciden'::text;
    end if;

    -- año
    if v_anio is not null and v_veh.anio = v_anio then
      v_puntos := v_puntos + 10; v_razones := v_razones || 'año coincide'::text;
    end if;

    -- color (si se leyó)
    if v_color <> '' and lower(coalesce(v_veh.color,'')) = v_color then
      v_puntos := v_puntos + 5; v_razones := v_razones || 'color coincide'::text;
    end if;

    -- póliza ya registrada en el vehículo
    if v_poliza is not null and v_veh.numero_seguro is not null and v_veh.numero_seguro = v_poliza then
      v_puntos := v_puntos + 30; v_razones := v_razones || 'ya tiene esta póliza registrada'::text;
    end if;

    -- aseguradora igual
    if v_aseg <> '' and lower(coalesce(v_veh.aseguradora,'')) = v_aseg then
      v_puntos := v_puntos + 5; v_razones := v_razones || 'misma aseguradora'::text;
    end if;

    if v_puntos >= 40 then
      v_out := v_out || jsonb_build_object(
        'vehiculo_id', v_veh.id, 'placa', v_veh.placa, 'alias', v_veh.alias,
        'marca', v_veh.marca, 'modelo', v_veh.modelo, 'anio', v_veh.anio, 'color', v_veh.color,
        'responsable', v_veh.responsable, 'puntos', v_puntos,
        'nivel', case when v_puntos >= 70 then 'muy_probable' else 'posible' end,
        'razones', to_jsonb(v_razones));
    end if;
  end loop;

  -- top 5 por puntos desc
  select coalesce(jsonb_agg(elem order by (elem->>'puntos')::int desc), '[]'::jsonb)
  into v_out
  from (select elem from jsonb_array_elements(v_out) elem
        order by (elem->>'puntos')::int desc limit 5) s;

  return coalesce(v_out, '[]'::jsonb);
end $function$;
grant execute on function sgc.flota_documentos_sugerir(jsonb) to authenticated;

-- ── 3) Emparejar: usar sugerir() para 'revisar'/'sin_vehiculo' (candidatos ricos) ──
create or replace function sgc.flota_documentos_emparejar(p_paginas jsonb)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_out jsonb := '[]'::jsonb;
  v_pag jsonb;
  v_placa text; v_vin text; v_oculta boolean;
  v_veh record;
  v_cand jsonb;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('flota')) then
    raise exception 'No tienes acceso a Flota.' using errcode = '42501';
  end if;

  for v_pag in select * from jsonb_array_elements(coalesce(p_paginas, '[]'::jsonb))
  loop
    v_oculta := coalesce((v_pag->>'placa_oculta')::boolean, false) or sgc._placa_oculta(v_pag->'campos'->>'placa');
    v_placa := case when v_oculta then '' else sgc._placa_normalizada(v_pag->'campos'->>'placa') end;
    v_vin   := upper(regexp_replace(coalesce(v_pag->'campos'->>'chasis',''), '[^A-Za-z0-9]', '', 'g'));

    -- reverso/otro: no se empareja (F3 lo vuelve a juntar con su anverso en el cliente)
    if coalesce(v_pag->>'tipo','') in ('reverso','otro') then
      v_out := v_out || (v_pag || jsonb_build_object('match', 'sin_vehiculo', 'placa_oculta', v_oculta));
      continue;
    end if;

    -- (a) placa exacta (nunca si está tapada)
    if v_placa <> '' then
      select v.id, v.placa, v.alias into v_veh
      from sgc.vehiculos v
      where v.activo and sgc._placa_normalizada(v.placa) = v_placa
      limit 1;
      if found then
        v_out := v_out || (v_pag || jsonb_build_object('match','exacta','vehiculo_id',v_veh.id,
          'vehiculo_placa',v_veh.placa,'vehiculo_alias',v_veh.alias,'placa_oculta',false));
        continue;
      end if;
    end if;

    -- (b) VIN exacto
    if v_vin <> '' then
      select v.id, v.placa, v.alias into v_veh
      from sgc.vehiculos v
      where v.activo
        and upper(regexp_replace(coalesce(v.vin,''),'[^A-Za-z0-9]','','g')) = v_vin
      limit 1;
      if found then
        v_out := v_out || (v_pag || jsonb_build_object('match','vin','vehiculo_id',v_veh.id,
          'vehiculo_placa',v_veh.placa,'vehiculo_alias',v_veh.alias,'placa_oculta',v_oculta));
        continue;
      end if;
    end if;

    -- (c) sugerencias (DE-02): ≥40 puntos → "revisar" con candidatos; si no, "sin_vehiculo"
    v_cand := sgc.flota_documentos_sugerir(v_pag);
    if jsonb_array_length(v_cand) > 0 then
      v_out := v_out || (v_pag || jsonb_build_object('match','revisar','candidatos',v_cand,'placa_oculta',v_oculta));
    else
      v_out := v_out || (v_pag || jsonb_build_object('match','sin_vehiculo','candidatos','[]'::jsonb,'placa_oculta',v_oculta));
    end if;
  end loop;

  return v_out;
end $function$;
grant execute on function sgc.flota_documentos_emparejar(jsonb) to authenticated;

-- ===== DE3 =====
-- sql/2026-10-30-de3-badges-modulos.sql — Ronda DE (PROMPT-126 F4, DE3/DE-07/DE-08/DE-10)
-- Fuente única de badges por módulo: el número de un icono DEBE poder abrirse y
-- listar exactamente esos elementos (regla DE-07, va también a PARIDAD.md).
--
-- Causa real de DE3 (ver docs/de-f0-verificacion.md): el badge de Inventario de
-- la app (csd-app badges.service.ts) cuenta TODO `salidas_inventario
-- estado='despachado'` sin filtrar por "mío", mientras la pantalla de adentro
-- (home "Por recibir") usa `mis_entregas_por_confirmar()` + `mis_firmas_pendientes()`
-- (predicado distinto). Esta RPC reemplaza esa cuenta por el MISMO predicado que
-- usan las pantallas reales de cada módulo (es SECURITY DEFINER: bypassa RLS,
-- por eso cada rama REPLICA explícitamente la política RLS real de su tabla —
-- ver comentario en cada rama con la política de origen).
--
-- Solo se devuelve una fila por módulo con total > 0 (DE-08: "si el número es 0
-- no hay badge").
--
--   node scripts/apply-migration.mjs sql/2026-10-30-de3-badges-modulos.sql --env dev

create or replace function sgc.badges_modulos_app()
returns table(modulo text, total int, detalle jsonb)
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_por_recibir int := 0;
  v_por_despachar int := 0;
  v_flota int := 0;
  v_compras int := 0;
  v_proyectos int := 0;
  v_admin int := 0;
begin
  -- ── Inventario (DE-08) — conduces por recibir (míos) + requisiciones que me
  -- toca aprobar/despachar (solo si tengo el módulo). NUNCA el conteo global
  -- de "despachado" (esa era la causa de DE3). ──
  select count(distinct sid) into v_por_recibir from (
    select id as sid from sgc.mis_entregas_por_confirmar()
    union
    select (elem->>'salida_id')::uuid as sid from jsonb_array_elements(sgc.mis_firmas_pendientes()) elem
  ) u;

  if sgc.tiene_modulo('inventario') or sgc.is_admin() then
    -- Política real "solicitudes_material: select": solicitante_id=auth.uid() OR puede_ver_todas_requisiciones().
    select count(*) into v_por_despachar
    from sgc.solicitudes_material sm
    where sm.estado = 'pendiente'
      and (sm.solicitante_id = auth.uid() or sgc.puede_ver_todas_requisiciones())
      and (not sgc.es_usuario_demo() or exists (
            select 1 from sgc.proyectos p where p.id = sm.proyecto_id and coalesce(p.es_prueba,false)));
  end if;

  if coalesce(v_por_recibir,0) + coalesce(v_por_despachar,0) > 0 then
    return query select 'inventario'::text, coalesce(v_por_recibir,0) + coalesce(v_por_despachar,0),
      jsonb_build_object('por_recibir', coalesce(v_por_recibir,0), 'por_despachar', coalesce(v_por_despachar,0));
  end if;

  -- ── Flota — avisos operativos pendientes. Política real "avisos_flota_sel":
  -- es_flota_elevado() OR conductor_id IN mis_conductor_ids(). ──
  select count(*) into v_flota
  from sgc.avisos_flota af
  where af.estado = 'pendiente'
    and (not af.es_prueba or sgc.is_admin() or sgc.usuario_actual_es_prueba())
    and (sgc.es_flota_elevado() or af.conductor_id in (select sgc.mis_conductor_ids()));
  if coalesce(v_flota,0) > 0 then
    return query select 'flota'::text, v_flota, jsonb_build_object('avisos_pendientes', v_flota);
  end if;

  -- ── Compras — solicitudes de compra pendientes. Política real
  -- "solicitudes_compra: select": solicitante/aprobador/admin/módulo compras
  -- (o submódulo compras.solicitudes en ver/operar). ──
  select count(*) into v_compras
  from sgc.solicitudes_compra sc
  where sc.estado = 'pendiente'
    and (sc.solicitante_id = auth.uid() or sc.aprobador_id = auth.uid()
         or sgc.is_admin() or sgc.tiene_modulo('compras')
         or sgc.submodulo_nivel_explicito('compras.solicitudes') = any(array['ver','operar']));
  if coalesce(v_compras,0) > 0 then
    return query select 'compras'::text, v_compras, jsonb_build_object('pendientes', v_compras);
  end if;

  -- ── Proyectos — avisos de cronograma pendientes. Política real
  -- "avisos_proyecto_sel": admin OR módulo proyectos OR módulo dirección. ──
  if sgc.is_admin() or sgc.tiene_modulo('proyectos') or sgc.tiene_modulo('direccion') then
    select count(*) into v_proyectos
    from sgc.avisos_proyecto ap
    where ap.estado = 'pendiente' and ap.tipo like 'cronograma_%';
    if coalesce(v_proyectos,0) > 0 then
      return query select 'proyectos'::text, v_proyectos, jsonb_build_object('avisos_cronograma', v_proyectos);
    end if;
  end if;

  -- ── Admin — reportes de soporte sin resolver. Política real
  -- "reportes_usuario: select": usuario_id=auth.uid() OR is_admin(); el badge
  -- de Admin solo tiene sentido para quien ve TODOS (is_admin). ──
  if sgc.is_admin() then
    select count(*) into v_admin from sgc.reportes_usuario where estado <> 'resuelto';
    if coalesce(v_admin,0) > 0 then
      return query select 'admin'::text, v_admin, jsonb_build_object('reportes_sin_resolver', v_admin);
    end if;
  end if;

  return;
end $function$;
grant execute on function sgc.badges_modulos_app() to authenticated;

-- ===== DE4 =====
-- sql/2026-10-30-de4-transferencias.sql — Ronda DE (PROMPT-128 F5, DE4/DE-11/DE-12)
-- Causa real (docs/de-f0-verificacion.md): la oferta de Misael nunca se creó en
-- el servidor (0 filas en conduce_transferencias en ~6 semanas de prod); Xaviel
-- SÍ es chofer válido (se descartan C1/C2 de CONTEXTO-62). El bug latente que
-- esto además destapa: `ofrecer_transferencia_conduce` insertaba la oferta
-- IGUAL aunque el destino no tuviera usuario — solo se saltaba el push, dejando
-- una oferta "fantasma" que el receptor nunca puede ver ni aceptar, y el
-- ofertante cree que funcionó. Esta migración la rechaza desde el inicio.
--
--   node scripts/apply-migration.mjs sql/2026-10-30-de4-transferencias.sql --env dev

-- ── 0) Columnas para el recordatorio (una vez por lado) ───────────────────────
alter table sgc.conduce_transferencias add column if not exists recordada_receptor_en timestamptz;
alter table sgc.conduce_transferencias add column if not exists recordada_ofertante_en timestamptz;

-- ── 1) choferes_activos(): +tiene_usuario, +obra; solo los que PUEDEN recibir,
--      sin duplicados por usuario_id (cambia el shape → drop primero). ──────────
drop function if exists sgc.choferes_activos();
create function sgc.choferes_activos()
returns table(conductor_id uuid, nombre text, tiene_usuario boolean, obra text)
language sql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select q.conductor_id, q.nombre, true as tiene_usuario, q.obra
  from (
    select distinct on (c.usuario_id)
      c.id as conductor_id, coalesce(u.nombre, c.nombre) as nombre,
      (select p.nombre from sgc.salidas_inventario s
         join sgc.proyectos p on p.id = s.proyecto_id
        where s.conductor_id = c.id
        order by s.created_at desc limit 1) as obra
    from sgc.conductores c
    join sgc.usuarios u on u.id = c.usuario_id
    where coalesce(c.activo, true)
      and (not sgc.es_usuario_demo() or sgc.es_usuario_demo(c.usuario_id))
    order by c.usuario_id, c.updated_at desc nulls last
  ) q
  order by q.nombre;
$function$;
grant execute on function sgc.choferes_activos() to authenticated;

-- ── 2) ofrecer_transferencia_conduce: rechaza destino sin usuario (DR423) ANTES
--      de insertar nada (hoy insertaba igual y solo se saltaba el push: oferta
--      fantasma). Push apunta a /transporte/conduce-transferencias (DE-12c). ──
create or replace function sgc.ofrecer_transferencia_conduce(p_salida_id uuid, p_a_conductor_id uuid, p_notas text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_salida sgc.salidas_inventario%rowtype;
  v_chk jsonb;
  v_a_usuario uuid; v_a_nombre text; v_de_nombre text; v_id uuid; v_es_prueba boolean; v_fase text;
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

  select c.usuario_id, coalesce(u.nombre, c.nombre) into v_a_usuario, v_a_nombre
  from sgc.conductores c left join sgc.usuarios u on u.id = c.usuario_id
  where c.id = p_a_conductor_id and coalesce(c.activo,true);
  if not found then
    raise exception 'Chofer destino no válido';
  end if;
  -- DE-11 — rechazo explícito ANTES de insertar: sin esto, la oferta se creaba
  -- igual y quedaba "fantasma" (el receptor nunca podía verla ni aceptarla).
  if v_a_usuario is null then
    raise exception '% no tiene usuario en el sistema; no puede recibir transferencias.', coalesce(v_a_nombre, 'Este chofer') using errcode = 'DR423';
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

  select nombre into v_de_nombre from sgc.usuarios where id = v_uid;
  perform sgc.notificar(v_a_usuario, 'transporte',
    'Te ofrecen un conduce',
    format('%s quiere transferirte la responsabilidad de un conduce. Revísalo y acéptalo con foto y firma.',
           coalesce(v_de_nombre,'Un chofer')),
    '/transporte/conduce-transferencias');

  return v_id;
end;
$function$;
grant execute on function sgc.ofrecer_transferencia_conduce(uuid, uuid, text) to authenticated;

-- ── 3) cancelar_transferencia_conduce — DE-12a: el que ofrece puede cancelar. ──
create or replace function sgc.cancelar_transferencia_conduce(p_id uuid)
returns void
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_t sgc.conduce_transferencias%rowtype;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  select * into v_t from sgc.conduce_transferencias where id = p_id for update;
  if not found then raise exception 'Transferencia no encontrada'; end if;
  if v_t.estado <> 'ofrecida' then
    raise exception 'Esta transferencia ya no está pendiente (estado: %).', v_t.estado;
  end if;
  if not (v_t.ofrecida_por = v_uid or sgc.is_admin() or sgc.es_flota_elevado()) then
    raise exception 'Solo quien ofreció, Flota o un administrador puede cancelar esta transferencia.' using errcode = '42501';
  end if;

  update sgc.conduce_transferencias
     set estado = 'cancelada', resuelta_en = now()
   where id = p_id;
end;
$function$;
grant execute on function sgc.cancelar_transferencia_conduce(uuid) to authenticated;

-- ── 4) mis_transferencias_ofrecidas — DE-12a: lo que YO ofrecí, con estado. ───
create or replace function sgc.mis_transferencias_ofrecidas()
returns table(
  id uuid, salida_id uuid, estado text, ofrecida_en timestamptz, resuelta_en timestamptz,
  a_conductor_id uuid, a_nombre text, a_tiene_usuario boolean, notas text,
  conduce_obra text, conduce_bodega text
)
language sql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select t.id, t.salida_id, t.estado, t.ofrecida_en, t.resuelta_en,
         t.a_conductor_id, coalesce(ua.nombre, ac.nombre), (ac.usuario_id is not null), t.notas,
         p.nombre, b.nombre
  from sgc.conduce_transferencias t
  join sgc.salidas_inventario s on s.id = t.salida_id
  left join sgc.proyectos p on p.id = s.proyecto_id
  left join sgc.bodegas b on b.id = s.bodega_id
  left join sgc.conductores ac on ac.id = t.a_conductor_id
  left join sgc.usuarios ua on ua.id = ac.usuario_id
  where t.ofrecida_por = auth.uid()
    and (not coalesce(t.es_prueba,false) or sgc.is_admin())
  order by t.ofrecida_en desc
  limit 100;
$function$;
grant execute on function sgc.mis_transferencias_ofrecidas() to authenticated;

-- (sección 5 omitida a propósito: transferencias_pendientes_flota ya está en prod con el arreglo ED de 2026-12-01 y esta versión la REGRESARÍA)

-- ── 6) Cron de recordatorio — DE-12d: 4h receptor, 12h ofertante, una vez c/u. ──
create or replace function sgc.recordar_transferencias_pendientes()
returns void
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare v_t record;
begin
  for v_t in
    select t.id, t.salida_id, t.ofrecida_en, ac.usuario_id as a_usuario, t.ofrecida_por,
           coalesce(ud.nombre, dc.nombre) as de_nombre
    from sgc.conduce_transferencias t
    left join sgc.conductores ac on ac.id = t.a_conductor_id
    left join sgc.conductores dc on dc.id = t.de_conductor_id
    left join sgc.usuarios ud on ud.id = dc.usuario_id
    where t.estado = 'ofrecida' and not coalesce(t.es_prueba,false)
      and (
        (t.recordada_receptor_en is null and t.ofrecida_en <= now() - interval '4 hours' and ac.usuario_id is not null)
        or
        (t.recordada_ofertante_en is null and t.ofrecida_en <= now() - interval '12 hours')
      )
  loop
    if v_t.a_usuario is not null then
      perform sgc.notificar(v_t.a_usuario, 'transporte',
        'Tienes una transferencia sin responder',
        format('%s te ofreció un conduce hace horas. Acéptalo o recházalo.', coalesce(v_t.de_nombre,'Un chofer')),
        '/transporte/conduce-transferencias');
      update sgc.conduce_transferencias set recordada_receptor_en = now() where id = v_t.id and recordada_receptor_en is null;
    end if;
    if v_t.ofrecida_en <= now() - interval '12 hours' then
      perform sgc.notificar(v_t.ofrecida_por, 'transporte',
        'Tu transferencia sigue sin respuesta',
        'La oferta de conduce que hiciste lleva más de 12 horas sin que el chofer la acepte. Puedes cancelarla.',
        '/transporte/conduce-transferencias');
      update sgc.conduce_transferencias set recordada_ofertante_en = now() where id = v_t.id and recordada_ofertante_en is null;
    end if;
  end loop;
end;
$function$;

select cron.schedule(
  'sgc-recordar-transferencias',
  '*/30 * * * *',
  $cron$ select sgc.recordar_transferencias_pendientes(); $cron$
);

commit;
