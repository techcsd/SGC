-- PROPUESTA (NO APLICADA) — EL6 / EL-H2: 7 funciones de `sgc` que la APP llama tenían DOS versiones en prod.
--
-- *** v2 (21-dic-2026, tras re-introspectar PROD): SGC ya borró las versiones chicas de chofer_registrar_compra_ferreteria,
-- *** chofer_registrar_devolucion, registrar_entrada_app, crear_bitacora_app (36) y registrar_salida_app (7). Esta versión SOLO hace lo
-- *** que falta: (B) crear_conduce_simple, (C) notificar_modulo, y (D) recuperar es_aproximada en crear_bitacora_app y la traza BM5 en
-- *** registrar_salida_app (ya no borra nada de lo anterior). Los md5 de las 4 definiciones vivas siguen siendo los de abajo.
-- La aplica el PADRE (SGC) con su ledger, --env dev primero (regla 18/19). Continúa EL5 (las otras 8, ya en prod, SGC 1.248.1).
--
-- Funciones: chofer_registrar_compra_ferreteria, chofer_registrar_devolucion, crear_bitacora_app, crear_conduce_simple,
--            notificar_modulo, registrar_entrada_app, registrar_salida_app.
--
-- Introspección hecha el 21-dic-2026 en PROD (solo lectura, pg_proc + comparación línea a línea de los cuerpos). Hallazgos:
--
--  A) Pares «limpios» (la grande es superconjunto y ya trae DEFAULT en los parámetros extra) → solo se borra la chica:
--       chofer_registrar_compra_ferreteria (10→11 args, +p_foto_mercancia_path)
--       chofer_registrar_devolucion        (12→13 args, +p_confirmar_almacen)
--       registrar_entrada_app              (6→8 args,  +p_firma_path, +p_ubicacion_destino_id)
--
--  B) crear_conduce_simple: la de 15 args NO tiene defaults y DELEGA en la de 14 → no se puede borrar la de 14 sin más.
--     Se re-crea la de 15 con el cuerpo de la de 14 «en línea» + el UPDATE del destino, y DEFAULT NULL en p_despachante_*,
--     p_carga_foto_path, p_firma_* y p_destino_almacen_id (los mismos que tenía la de 14 + el nuevo). Después se borra la de 14.
--     `crear_conduce_devolucion_suplidor` la llama con 14 argumentos posicionales: resuelve a la de 15 por el DEFAULT.
--
--  C) notificar_modulo: la de 7 args solo añade referencia_id/referencia_tipo y no tiene defaults (5 args hoy resuelven a la de 5).
--     Se re-crea la de 7 con DEFAULT NULL en esos dos y el payload del push IDÉNTICO para quien llama con 5 args
--     (las claves referencia_* solo viajan si vienen). Después se borra la de 5.
--
--  D) REGRESIONES REALES encontradas (la versión que la app invoca hoy es la GRANDE, y esta perdió algo que la chica sí tenía):
--       · crear_bitacora_app (41 args): el INSERT de bitacora_actividades NO guarda `es_aproximada` (AW1). La app lo manda por
--         actividad (bitacora.service.ts:291 → p_actividades[].es_aproximada); la de 36 sí lo guardaba. Hoy hay 0 filas con
--         es_aproximada=true entre 1599 (puede ser que se use poco, o que se esté perdiendo).
--       · registrar_salida_app (9 args): el INSERT de detalle_salidas NO guarda `unidad_capturada` / `factor_aplicado` (BM5, traza
--         «2 atados (240 PZA)»). La app los manda en los items (inventario.service.ts:45-51); la de 7 sí los guardaba. 0 de 942 filas.
--     Se re-crean las dos GRANDES con la definición viva + SOLO ese cambio, y luego se borran las chicas.
--     OJO al revisar: esto SÍ toca el cuerpo de dos funciones (a diferencia de EL5). El cambio es aditivo (columnas que ya existen).
--
-- Compatibilidad: quien llame con el juego de parámetros VIEJO sigue resolviendo (se comprueba al final: argumentos requeridos de
-- la que queda = los de la chica que se borra, y todos los nombres de parámetros viejos existen en la nueva).
-- Cambio de comportamiento para esos llamadores viejos: ninguno, salvo que ahora SÍ se guardan es_aproximada / traza BM5.
--
-- La migración corre en UNA transacción y se protege con dos guardas: (1) estado previo exacto (2 versiones por función, nombres de
-- parámetros viejos ⊂ nuevos), (2) hash de la definición viva de las 4 funciones que se re-crean. Si dev/prod difieren de lo
-- introspectado, ABORTA sin tocar nada (re-introspectar y ajustar el CREATE OR REPLACE antes de reintentar).
--
-- Antes de aplicar, guarda las definiciones actuales (rollback):
--   select oid::regprocedure, pg_get_functiondef(oid) from pg_proc where pronamespace='sgc'::regnamespace
--    and proname in ('chofer_registrar_compra_ferreteria','chofer_registrar_devolucion','crear_bitacora_app','crear_conduce_simple',
--                    'notificar_modulo','registrar_entrada_app','registrar_salida_app');
--
-- RLS / grants: no se crean tablas ni secuencias; CREATE OR REPLACE conserva los privilegios de la función existente.
-- Después de aplicar: vaciar `scripts/sin-sobrecargas.excepciones.json` (SGC) y correr audit-sin-sobrecargas incluyendo la app.

begin;
set local search_path = sgc, public;

-- ───────────────────────── Guarda 1: estado previo ─────────────────────────
do $$
declare
  r record;
begin
  -- Aún con DOS versiones (se unifican aquí).
  for r in
    select * from (values
      ('crear_conduce_simple', 14, 15),
      ('notificar_modulo',      5,  7)
    ) v(nombre, n_chica, n_grande)
  loop
    if (select count(*) from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre) <> 2 then
      raise exception 'EL6: % no tiene exactamente 2 versiones (¿ya se aplicó?)', r.nombre;
    end if;
    if not exists (select 1 from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre and pronargs = r.n_chica)
       or not exists (select 1 from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre and pronargs = r.n_grande) then
      raise exception 'EL6: % no tiene las versiones de % y % argumentos', r.nombre, r.n_chica, r.n_grande;
    end if;
    -- todos los nombres de parámetros de la chica existen en la grande
    if exists (
      select 1
        from pg_proc c, pg_proc g
       where c.pronamespace = 'sgc'::regnamespace and g.pronamespace = 'sgc'::regnamespace
         and c.proname = r.nombre and g.proname = r.nombre and c.pronargs = r.n_chica and g.pronargs = r.n_grande
         and not (c.proargnames::text[] <@ g.proargnames::text[])
    ) then
      raise exception 'EL6: % — la versión chica tiene parámetros que la grande no tiene', r.nombre;
    end if;
  end loop;

  -- Ya con UNA versión (la unificó SGC): aquí solo se corrige el cuerpo.
  for r in
    select * from (values ('crear_bitacora_app', 41), ('registrar_salida_app', 9)) v(nombre, n)
  loop
    if (select count(*) from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre) <> 1
       or not exists (select 1 from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre and pronargs = r.n) then
      raise exception 'EL6: % debería tener una sola versión de % argumentos', r.nombre, r.n;
    end if;
  end loop;
end $$;

-- ───────────────────────── Guarda 2: definiciones vivas esperadas ─────────────────────────
do $$
declare
  r record; v_hash text;
begin
  for r in
    select * from (values
      ('crear_bitacora_app',  41, 'baa277ec665989b336a03762549cd5ba'),
      ('registrar_salida_app', 9, '5a97832dd96b31050145070ef5a24947'),
      ('crear_conduce_simple', 15, 'f52e189bbcbca4cca8fd845a188d103d'),
      ('notificar_modulo',      7, '1d59e4b347494700e7148b5ce3786d44')
    ) v(nombre, nargs, md5_esperado)
  loop
    select md5(pg_get_functiondef(oid)) into v_hash
      from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre and pronargs = r.nargs;
    if v_hash is distinct from r.md5_esperado then
      raise exception 'EL6: la definición viva de %(% args) no es la introspectada en prod (md5 %, esperado %). Re-introspectar antes de reemplazar.',
        r.nombre, r.nargs, v_hash, r.md5_esperado;
    end if;
  end loop;
end $$;

-- ───────────────────────── B) crear_conduce_simple (15 args, con el cuerpo de la de 14 en línea) ─────────────────────────
create or replace function sgc.crear_conduce_simple(
  p_id uuid, p_fecha date, p_bodega_id uuid, p_proyecto_id uuid, p_observaciones text, p_vehiculo_id uuid, p_ruta_id uuid, p_items jsonb,
  p_despachante_nombre text default null, p_despachante_usuario_id uuid default null, p_despachante_empleado_id uuid default null,
  p_carga_foto_path text default null, p_firma_chofer_path text default null, p_firma_despachante_path text default null,
  p_destino_almacen_id uuid default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_id            uuid;
  v_chofer_nombre text;
  v_desp_nombre   text;
begin
  v_id := sgc.crear_conduce_transportista(
    p_id, p_fecha, p_bodega_id, p_proyecto_id, p_observaciones,
    p_vehiculo_id, p_ruta_id, p_items
  );

  update sgc.salidas_inventario set
    despachante_nombre      = nullif(p_despachante_nombre, ''),
    despachante_usuario_id  = p_despachante_usuario_id,
    despachante_empleado_id = p_despachante_empleado_id,
    carga_foto_path         = nullif(p_carga_foto_path, '')
  where id = v_id;

  if nullif(p_firma_chofer_path, '') is not null then
    select nombre into v_chofer_nombre from sgc.usuarios where id = auth.uid();
    perform sgc.firmar_conduce(
      v_id, 'transportista', coalesce(nullif(v_chofer_nombre, ''), 'Chofer'),
      p_firma_chofer_path, null, 'Chofer', 'pad', auth.uid()
    );
  end if;

  -- Firma del despachante: si vino (flujo legacy en el mismo teléfono) se registra;
  -- si NO vino y el despachante es usuario del sistema → queda pendiente de su
  -- firma remota (AS2) y se le avisa.
  if nullif(p_firma_despachante_path, '') is not null then
    v_desp_nombre := coalesce(
      nullif(p_despachante_nombre, ''),
      (select nombre from sgc.usuarios  where id = p_despachante_usuario_id),
      (select nombre from sgc.empleados where id = p_despachante_empleado_id),
      'Despachante');
    perform sgc.firmar_conduce(
      v_id, 'emisor', v_desp_nombre,
      p_firma_despachante_path, null, 'Despachante', 'pad', p_despachante_usuario_id);
  elsif p_despachante_usuario_id is not null then
    perform sgc.notificar(
      p_despachante_usuario_id, 'conduce_firma',
      'Tienes un conduce por firmar',
      'Se emitió un conduce contigo como despachante. Revísalo y fírmalo desde tu app.',
      '/transporte/por-firmar');
  end if;

  -- Destino almacén (AL10): proyecto_id y destino_almacen_id son excluyentes como destino.
  if p_destino_almacen_id is not null then
    update sgc.salidas_inventario
      set destino_almacen_id = p_destino_almacen_id,
          motivo = case when p_proyecto_id is null then 'traslado_almacen' else motivo end
      where id = v_id;
  end if;

  return v_id;
end;
$function$;

drop function sgc.crear_conduce_simple(uuid, date, uuid, uuid, text, uuid, uuid, jsonb, text, uuid, uuid, text, text, text);

-- ───────────────────────── C) notificar_modulo (7 args con DEFAULT; payload igual para 5 args) ─────────────────────────
create or replace function sgc.notificar_modulo(
  p_modulo text, p_tipo text, p_titulo text, p_mensaje text, p_ruta text,
  p_referencia_id uuid default null, p_referencia_tipo text default null)
 returns void
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare v_ids uuid[];
begin
  with ins as (
    insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta, referencia_id, referencia_tipo)
    select u.id, coalesce(p_tipo,'info'),
           coalesce(nt.titulo_i18n ->> u.idioma, p_titulo),
           p_mensaje, p_ruta, p_referencia_id, p_referencia_tipo
    from sgc.usuarios u
    left join sgc.notif_tipo nt on nt.tipo = coalesce(p_tipo,'info')
    where u.activo and sgc.notif_permitida(u.id, coalesce(p_tipo,'info')) and exists (
      select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
      where ur.usuario_id = u.id and not coalesce(r.es_operativo,false)
        and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos)))
    returning usuario_id)
  select array_agg(usuario_id) into v_ids from ins;
  perform sgc.send_push(
    (select array_agg(u.id) from sgc.usuarios u where u.activo and exists (
       select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
       where ur.usuario_id = u.id and not coalesce(r.es_operativo,false)
         and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos)))),
    p_titulo, coalesce(p_mensaje,''),
    jsonb_build_object('tipo', coalesce(p_tipo,'info'), 'ruta', p_ruta)
    -- las claves referencia_* solo viajan si vienen (igual que la versión de 5 args que se borra)
    || case when p_referencia_id is not null or p_referencia_tipo is not null
            then jsonb_build_object('referencia_id', p_referencia_id, 'referencia_tipo', p_referencia_tipo)
            else '{}'::jsonb end);
end $function$;

drop function sgc.notificar_modulo(text, text, text, text, text);

-- ───────────────────────── D) crear_bitacora_app: la grande + es_aproximada (AW1) ─────────────────────────
create or replace function sgc.crear_bitacora_app(
  p_id uuid, p_proyecto_id uuid, p_fecha date, p_tipo text, p_comentarios text default null::text,
  p_personal_carpinteria smallint default 0, p_personal_acero smallint default 0, p_trabajadores_casa smallint default 0,
  p_otro_personal text default null::text, p_actividades jsonb default '[]'::jsonb, p_restricciones jsonb default '[]'::jsonb,
  p_incidente_tipo text default null::text, p_incidente_gravedad text default null::text, p_incidente_lesionados smallint default 0,
  p_incidente_descripcion text default null::text, p_incidente_acciones text default null::text, p_fotos jsonb default '[]'::jsonb,
  p_capturado_en timestamp with time zone default now(), p_llovio boolean default null::boolean, p_lluvia_detalle text default null::text,
  p_hubo_migracion boolean default null::boolean, p_migracion_obreros jsonb default null::jsonb, p_hubo_equipos boolean default null::boolean,
  p_equipos_alquilados jsonb default '[]'::jsonb, p_bloque_entrepiso text default null::text, p_ingeniero_responsable text default null::text,
  p_hora_fin_trabajo time without time zone default null::time without time zone, p_incidente_subcontratista text default null::text,
  p_visita_tipo_visitante text default null::text, p_visita_nombre text default null::text, p_visita_organizacion text default null::text,
  p_visita_motivo text default null::text, p_incidente_equipo_nombre text default null::text, p_incidente_equipo_alquilado boolean default null::boolean,
  p_incidente_equipo_operativo boolean default null::boolean, p_incidente_suceso text default null::text,
  p_incidente_equipo_operativo_comentario text default null::text, p_sin_actividad boolean default false,
  p_motivo_sin_actividad text default null::text, p_motivo_sin_actividad_detalle text default null::text, p_horas_lluvia numeric default null::numeric)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  c_min_fotos_parte     constant int := 2;
  c_min_fotos_incidente constant int := 1;
  v_uid    uuid := auth.uid();
  v_nfotos int  := jsonb_array_length(coalesce(p_fotos,'[]'::jsonb));
  v_obra   text;
  v_eq     jsonb;
  v_equipo text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if not sgc.tiene_modulo('bitacora') then
    raise exception 'Tu usuario no tiene el módulo Bitácora';
  end if;

  if exists (select 1 from sgc.bitacoras where id = p_id) then
    return p_id;
  end if;

  if coalesce(p_sin_actividad, false) and coalesce(trim(p_motivo_sin_actividad), '') = '' then
    raise exception 'Indica el motivo de por qué no se trabajó en obra';
  end if;

  -- Un parte "sin actividad" no exige fotos mínimas.
  if not coalesce(p_sin_actividad, false) then
    if p_tipo = 'parte_diario' and v_nfotos < c_min_fotos_parte then
      raise exception 'Agrega al menos % fotos del trabajo realizado', c_min_fotos_parte;
    end if;
    if p_tipo = 'incidente' and v_nfotos < c_min_fotos_incidente then
      raise exception 'Agrega al menos % foto del incidente', c_min_fotos_incidente;
    end if;
  end if;

  insert into sgc.bitacoras (
    id, usuario_id, proyecto_id, fecha, tipo, comentarios,
    bloque_entrepiso, ingeniero_responsable, hora_fin_trabajo,
    personal_carpinteria, personal_acero, trabajadores_casa, otro_personal,
    visita_tipo_visitante, visita_nombre, visita_organizacion, visita_motivo,
    incidente_tipo, incidente_gravedad, incidente_subcontratista, incidente_lesionados,
    incidente_descripcion, incidente_acciones,
    incidente_equipo_nombre, incidente_equipo_alquilado, incidente_equipo_operativo,
    incidente_equipo_operativo_comentario, incidente_suceso,
    llovio, lluvia_detalle, hubo_migracion, migracion_obreros, hubo_equipos_alquilados,
    sin_actividad, motivo_sin_actividad, motivo_sin_actividad_detalle, horas_lluvia
  ) values (
    p_id, v_uid, p_proyecto_id, p_fecha, p_tipo, p_comentarios,
    nullif(trim(p_bloque_entrepiso),''), nullif(trim(p_ingeniero_responsable),''), p_hora_fin_trabajo,
    coalesce(p_personal_carpinteria, 0), coalesce(p_personal_acero, 0),
    coalesce(p_trabajadores_casa, 0), p_otro_personal,
    nullif(trim(p_visita_tipo_visitante),''), nullif(trim(p_visita_nombre),''),
    nullif(trim(p_visita_organizacion),''), nullif(trim(p_visita_motivo),''),
    p_incidente_tipo, p_incidente_gravedad, nullif(trim(p_incidente_subcontratista),''),
    coalesce(p_incidente_lesionados, 0),
    p_incidente_descripcion, p_incidente_acciones,
    nullif(trim(p_incidente_equipo_nombre),''), p_incidente_equipo_alquilado, p_incidente_equipo_operativo,
    nullif(trim(p_incidente_equipo_operativo_comentario),''), nullif(trim(p_incidente_suceso),''),
    p_llovio, p_lluvia_detalle, p_hubo_migracion, p_migracion_obreros, p_hubo_equipos,
    coalesce(p_sin_actividad, false), nullif(trim(p_motivo_sin_actividad),''),
    nullif(trim(p_motivo_sin_actividad_detalle),''),
    case when coalesce(p_llovio,false) then p_horas_lluvia else null end
  );

  if p_tipo = 'parte_diario' and not coalesce(p_sin_actividad, false) then
    if jsonb_array_length(coalesce(p_actividades, '[]'::jsonb)) > 0 then
      -- EL6 — se vuelve a guardar es_aproximada (AW1): la versión de 36 args lo hacía y esta (41) lo había perdido.
      insert into sgc.bitacora_actividades (bitacora_id, estructura, actividad, cantidad, unidad, bloque, es_aproximada)
      select p_id, i->>'estructura', i->>'actividad',
             nullif(i->>'cantidad','')::numeric, nullif(i->>'unidad',''), nullif(trim(i->>'bloque'),''),
             coalesce((i->>'es_aproximada')::boolean, false)
      from jsonb_array_elements(p_actividades) as i;

      insert into sgc.bitacora_catalogo_usos (proyecto_id, tipo, valor, usos, ultimo_uso)
      select p_proyecto_id, 'estructura', s.v, s.cnt, now() from (
        select trim(i->>'estructura') v, count(*) cnt
        from jsonb_array_elements(p_actividades) i
        where coalesce(trim(i->>'estructura'),'') <> '' group by trim(i->>'estructura')
      ) s
      on conflict (proyecto_id, tipo, valor)
      do update set usos = sgc.bitacora_catalogo_usos.usos + excluded.usos, ultimo_uso = now();

      insert into sgc.bitacora_catalogo_usos (proyecto_id, tipo, valor, usos, ultimo_uso)
      select p_proyecto_id, 'actividad', s.v, s.cnt, now() from (
        select trim(i->>'actividad') v, count(*) cnt
        from jsonb_array_elements(p_actividades) i
        where coalesce(trim(i->>'actividad'),'') <> '' group by trim(i->>'actividad')
      ) s
      on conflict (proyecto_id, tipo, valor)
      do update set usos = sgc.bitacora_catalogo_usos.usos + excluded.usos, ultimo_uso = now();
    end if;

    if jsonb_array_length(coalesce(p_restricciones, '[]'::jsonb)) > 0 then
      insert into sgc.bitacora_restricciones (bitacora_id, tipo_restriccion, descripcion_otro, foto_path, audio_path)
      select p_id, i->>'tipo_restriccion', i->>'descripcion_otro', i->>'foto_path', i->>'audio_path'
      from jsonb_array_elements(p_restricciones) as i;
    end if;
  end if;

  if v_nfotos > 0 then
    insert into sgc.bitacora_archivos (bitacora_id, nombre, url, tipo_mime)
    select p_id, coalesce(i->>'nombre', 'foto.jpg'), i->>'path', coalesce(i->>'tipo_mime', 'image/jpeg')
    from jsonb_array_elements(p_fotos) as i;
  end if;

  if p_tipo = 'incidente' and coalesce(trim(p_incidente_suceso),'') <> '' then
    if not exists (
      select 1 from sgc.bitacora_catalogos c
      where c.tipo in ('suceso_incidente','suceso_accidente','suceso_equipo')
        and upper(c.valor) = upper(trim(p_incidente_suceso))
    ) then
      begin perform sgc.registrar_otro_valor('bitacora_suceso', trim(p_incidente_suceso), p_id);
      exception when others then null; end;
    end if;
  end if;

  if coalesce(p_hubo_equipos, false) and p_equipos_alquilados is not null
     and jsonb_array_length(p_equipos_alquilados) > 0 then
    select nombre into v_obra from sgc.proyectos where id = p_proyecto_id;
    for v_eq in select * from jsonb_array_elements(p_equipos_alquilados) loop
      v_equipo := trim(v_eq->>'equipo');
      if coalesce(v_equipo, '') <> '' then
        -- Z22 — foto_path opcional del equipo dañado (retrocompatible: nulo desde clientes viejos).
        insert into sgc.bitacora_equipos_alquilados
          (bitacora_id, equipo, uso, proveedor, para_retirar, danado, dano_detalle, foto_path, fotos_paths)
        values (p_id, v_equipo, nullif(trim(v_eq->>'uso'),''), nullif(trim(v_eq->>'proveedor'),''),
                coalesce((v_eq->>'para_retirar')::boolean, false),
                coalesce((v_eq->>'danado')::boolean, false),
                nullif(trim(v_eq->>'dano_detalle'),''),
                nullif(trim(v_eq->>'foto_path'),''), (select array_agg(value) from jsonb_array_elements_text(coalesce(v_eq->'fotos_paths','[]'::jsonb))));
        begin perform sgc.registrar_otro_valor('bitacora_equipo_alquilado', v_equipo, p_id);
        exception when others then null; end;

        if coalesce((v_eq->>'para_retirar')::boolean, false) then
          perform sgc.notificar_rol('chofer_transportista', 'flota',
            'Retirar ' || v_equipo,
            'Retirar ' || v_equipo || ' de ' || coalesce(v_obra, 'la obra'),
            '/bitacora/historial?item=' || p_id::text);
          perform sgc.notificar_flota_elevado('flota',
            'Equipo para retirar',
            v_equipo || ' — ' || coalesce(v_obra, 'obra'),
            '/bitacora/historial?item=' || p_id::text);
        end if;
        if coalesce((v_eq->>'danado')::boolean, false) then
          perform sgc.notificar_flota_elevado('alerta',
            'Equipo dañado',
            v_equipo || coalesce(': ' || nullif(trim(v_eq->>'dano_detalle'),''), '') || ' — ' || coalesce(v_obra, 'obra'),
            '/bitacora/historial?item=' || p_id::text);
        end if;
      end if;
    end loop;
  end if;

  return p_id;
end;
$function$;

-- ───────────────────────── D) registrar_salida_app: la grande + traza BM5 ─────────────────────────
create or replace function sgc.registrar_salida_app(
  p_id uuid, p_bodega_id uuid, p_proyecto_id uuid, p_motivo text, p_items jsonb,
  p_foto_path text default null::text, p_capturado_en timestamp with time zone default now(),
  p_firma_path text default null::text, p_ubicacion_origen_id uuid default null::uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_item jsonb; v_stock numeric; v_nombre text; v_bodega_nombre text;
  v_solicitado numeric; v_faltantes text[] := array[]::text[]; v_faltantes_j jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not sgc.tiene_modulo('inventario') then raise exception 'Tu usuario no tiene el módulo Inventario'; end if;
  if exists (select 1 from sgc.salidas_inventario where id = p_id) then return p_id; end if;

  select nombre into v_bodega_nombre from sgc.bodegas where id = p_bodega_id;
  v_bodega_nombre := coalesce(v_bodega_nombre, 'el almacén');

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_solicitado := coalesce((v_item->>'cantidad')::numeric, 0);
    select a.nombre, coalesce(s.cantidad, 0) into v_nombre, v_stock
    from sgc.articulos a
    left join sgc.stock_por_bodega s on s.articulo_id = a.id and s.bodega_id = p_bodega_id
    where a.id = (v_item->>'articulo_id')::uuid;
    v_nombre := coalesce(v_nombre, 'artículo desconocido');
    v_stock := coalesce(v_stock, 0);
    if v_stock < v_solicitado then
      v_faltantes := v_faltantes || format(
        'No hay existencia de %s en %s — disponible: %s, solicitado: %s',
        v_nombre, v_bodega_nombre,
        trim(to_char(v_stock, 'FM999999990.###')), trim(to_char(v_solicitado, 'FM999999990.###')));
      v_faltantes_j := v_faltantes_j || jsonb_build_object(
        'articulo_id', v_item->>'articulo_id', 'articulo', v_nombre, 'bodega', v_bodega_nombre,
        'disponible', v_stock, 'solicitado', v_solicitado);
    end if;
  end loop;

  if array_length(v_faltantes, 1) > 0 then
    raise exception '%', array_to_string(v_faltantes, E'\n')
      using hint = 'sin_existencias', detail = jsonb_build_object('faltantes', v_faltantes_j)::text;
  end if;

  insert into sgc.salidas_inventario (id, fecha, bodega_id, proyecto_id, motivo, creado_por, foto_path, firma_path, ubicacion_origen_id)
  values (p_id, p_capturado_en::date, p_bodega_id, p_proyecto_id, coalesce(p_motivo, 'Consumo en obra'),
          auth.uid(), p_foto_path, nullif(p_firma_path, ''), p_ubicacion_origen_id);

  -- EL6 — se vuelve a guardar la traza BM5 (unidad_capturada / factor_aplicado): la versión de 7 args lo hacía y esta (9) lo había perdido.
  insert into sgc.detalle_salidas (salida_id, articulo_id, cantidad, talla, unidad_capturada, factor_aplicado)
  select p_id, (i->>'articulo_id')::uuid, (i->>'cantidad')::numeric, nullif(i->>'talla', ''),
         nullif(i->>'unidad_capturada', ''), coalesce(nullif(i->>'factor_aplicado', '')::numeric, 1)
  from jsonb_array_elements(p_items) as i;

  return p_id;
end;
$function$;

-- ───────────────────────── Verificación final (aborta toda la transacción si algo no cuadra) ─────────────────────────
do $$
declare
  r record; n int; req int;
begin
  for r in
    select * from (values
      ('chofer_registrar_compra_ferreteria', 3),
      ('chofer_registrar_devolucion',        9),
      ('crear_bitacora_app',                 4),
      ('crear_conduce_simple',               8),
      ('notificar_modulo',                   5),
      ('registrar_entrada_app',              4),
      ('registrar_salida_app',               5)
    ) v(nombre, requeridos_antes)
  loop
    select count(*) into n from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre;
    if n <> 1 then raise exception 'EL6: % quedó con % versiones (debe ser 1)', r.nombre, n; end if;
    select pronargs - pronargdefaults into req from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre;
    if req > r.requeridos_antes then
      raise exception 'EL6: % exige % argumentos y antes se podía llamar con %', r.nombre, req, r.requeridos_antes;
    end if;
  end loop;

  if (select prosrc from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'crear_bitacora_app') !~ 'es_aproximada' then
    raise exception 'EL6: crear_bitacora_app no guarda es_aproximada';
  end if;
  if (select prosrc from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'registrar_salida_app') !~ 'unidad_capturada' then
    raise exception 'EL6: registrar_salida_app no guarda unidad_capturada';
  end if;
  if (select prosrc from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'crear_conduce_simple') ~ 'sgc\.crear_conduce_simple\s*\(' then
    raise exception 'EL6: crear_conduce_simple todavía se llama a sí misma';
  end if;
end $$;

commit;
