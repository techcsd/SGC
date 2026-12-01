-- ============================================================================
-- ED21-ED23 (01-dic-2026) -- "Dar una tarea" al Ingeniero en español plano + cierre del lazo del reporte.
-- Aditivo sobre EA3 (sql/2026-11-24-ea3-ingeniero-cola.sql). NO toca agentes_auto_prod ni ningun tope.
--   1) origen 'xaviel' (tarea manual) + columnas adjuntos / creada_por.
--   2) sgc.ing_tarea_crear_manual(p_texto, p_repo, p_urgencia, p_adjuntos, p_desde_tarea) -- SOLO admin.
--      El texto se guarda como DATO (el trigger trg_ing_tareas_sanear lo sanea igual que un reporte).
--   3) Trigger ing_cerrar_lazo_reporte: el ciclo de la tarea mueve el reporte de usuario
--        analizando..en_dev  -> reporte 'en_progreso' (el agente lo "tomo")
--        en_prod             -> reporte 'resuelto' + respuesta_admin en español sencillo + aviso al autor
--        necesita_humano / rechazada por el runner -> el reporte SIGUE abierto/en_progreso y se avisa a Tecnologia
-- Corre en prod y en dev (el espejo prod->dev copia la tarea con el mismo id; el trigger actua donde vive el reporte).
-- ============================================================================
begin;

-- -- 1) Esquema aditivo -------------------------------------------------------
alter table sgc.agente_ingeniero_tareas drop constraint if exists agente_ingeniero_tareas_origen_check;
alter table sgc.agente_ingeniero_tareas add constraint agente_ingeniero_tareas_origen_check
  check (origen in ('reporte_usuario','crash_app','error_web','barrido','xaviel'));

alter table sgc.agente_ingeniero_tareas add column if not exists adjuntos jsonb not null default '[]'::jsonb;
alter table sgc.agente_ingeniero_tareas add column if not exists creada_por uuid references sgc.usuarios(id) on delete set null;
comment on column sgc.agente_ingeniero_tareas.adjuntos is 'ED21 -- capturas opcionales de una tarea manual: [{path, nombre}] en el bucket `reportes` (ruta <uid>/agentes/...). El runner (solo ve dev) no las lee: son referencia para la persona.';

-- -- 2) Dar una tarea (solo admin) --------------------------------------------
create or replace function sgc.ing_tarea_crear_manual(
  p_texto text,
  p_repo text default 'sgc',
  p_urgencia text default 'media',
  p_adjuntos jsonb default '[]'::jsonb,
  p_desde_tarea uuid default null
) returns uuid
language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_texto text := sgc.ing_sanear_texto(btrim(coalesce(p_texto, '')));
  v_titulo text;
  v_id uuid;
  v_origen sgc.agente_ingeniero_tareas%rowtype;
  v_reporte uuid;
  v_adj jsonb := coalesce(p_adjuntos, '[]'::jsonb);
  v_a jsonb;
  v_abiertas int;
begin
  if v_uid is null or not (select sgc.is_admin()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if char_length(v_texto) < 10 then
    raise exception 'texto_muy_corto' using errcode = '22023';
  end if;
  if p_repo not in ('sgc','csd-app') then
    raise exception 'repo_invalido' using errcode = '22023';
  end if;
  if coalesce(p_urgencia, 'media') not in ('baja','media','alta','critica') then
    raise exception 'urgencia_invalida' using errcode = '22023';
  end if;
  if jsonb_typeof(v_adj) <> 'array' or jsonb_array_length(v_adj) > 3 then
    raise exception 'adjuntos_invalidos' using errcode = '22023';
  end if;
  for v_a in select * from jsonb_array_elements(v_adj) loop
    if jsonb_typeof(v_a) <> 'object'
       or coalesce(v_a->>'path', '') not like (v_uid::text || '/agentes/%')
       or char_length(v_a->>'path') > 300
       or v_a->>'path' like '%..%' then
      raise exception 'adjuntos_invalidos' using errcode = '22023';
    end if;
  end loop;
  -- solo path + nombre (nada mas se guarda)
  select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'nombre', left(coalesce(e->>'nombre', 'captura'), 120))), '[]'::jsonb)
    into v_adj from jsonb_array_elements(v_adj) e;

  select count(*) into v_abiertas from sgc.agente_ingeniero_tareas
    where origen = 'xaviel' and estado in ('nueva','analizando','plan_listo','en_codigo','en_revision');
  if v_abiertas >= 30 then
    raise exception 'cola_manual_llena' using errcode = '55000';
  end if;

  -- Convertir una sugerencia (propuesta) en tarea: hereda el reporte (para cerrar el lazo).
  if p_desde_tarea is not null then
    select * into v_origen from sgc.agente_ingeniero_tareas where id = p_desde_tarea for update;
    if not found then raise exception 'tarea_no_existe' using errcode = 'P0002'; end if;
    if v_origen.estado <> 'propuesta' then
      raise exception 'tarea_no_convertible' using errcode = '22023';
    end if;
    v_reporte := v_origen.reporte_id;
  end if;

  v_titulo := left(btrim(regexp_replace(split_part(v_texto, E'\n', 1), '\s+', ' ', 'g')), 120);
  if v_titulo = '' then v_titulo := 'Tarea manual'; end if;

  insert into sgc.agente_ingeniero_tareas
    (origen, origen_ref, reporte_id, clasificacion, titulo, texto_origen, severidad, estado, repo, adjuntos, creada_por)
  values
    ('xaviel', 'xaviel:' || gen_random_uuid()::text, v_reporte, 'bug', v_titulo, v_texto,
     coalesce(p_urgencia, 'media'), 'nueva', p_repo, v_adj, v_uid)
  returning id into v_id;

  if p_desde_tarea is not null then
    update sgc.agente_ingeniero_tareas
       set estado = 'rechazada', cerrada_en = now(), motivo = left('Convertida en la tarea ' || v_id::text, 2000)
     where id = p_desde_tarea;
  end if;

  perform sgc._ing_evento('ingeniero', 'tarea_manual', 'observando',
    'Tarea manual: ' || left(v_titulo, 150),
    jsonb_build_object('tarea_id', v_id, 'por', v_uid, 'repo', p_repo, 'urgencia', coalesce(p_urgencia, 'media'),
                       'desde_tarea', p_desde_tarea, 'adjuntos', jsonb_array_length(v_adj)));
  return v_id;
end;
$$;
revoke all on function sgc.ing_tarea_crear_manual(text, text, text, jsonb, uuid) from public, anon;
grant execute on function sgc.ing_tarea_crear_manual(text, text, text, jsonb, uuid) to authenticated;

-- -- 3) Cierre del lazo del reporte (trigger sobre el cambio de estado) --------
create or replace function sgc.ing_cerrar_lazo_reporte()
returns trigger language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare
  v_rep sgc.reportes_usuario%rowtype;
  v_reporte uuid := coalesce(new.reporte_id,
                             case when new.origen = 'reporte_usuario' and new.origen_ref ~* '^[0-9a-f-]{36}$' then new.origen_ref::uuid end);
  v_resp text;
begin
  if new.estado is not distinct from old.estado then return new; end if;

  if v_reporte is not null then
    select * into v_rep from sgc.reportes_usuario where id = v_reporte for update;
  end if;

  -- El agente tomo el reporte: abierto -> en_progreso (nunca pisa a una persona que ya lo tiene).
  if v_rep.id is not null and v_rep.estado = 'abierto'
     and new.estado in ('analizando','plan_listo','en_codigo','en_revision','en_dev') then
    update sgc.reportes_usuario set estado = 'en_progreso', updated_at = now() where id = v_rep.id;
  end if;

  -- Ya esta en produccion: el reporte queda resuelto, con respuesta en español sencillo y aviso al autor.
  if new.estado = 'en_prod' and v_rep.id is not null and v_rep.estado in ('abierto','en_progreso') then
    -- No se usa borrador_respuesta: lo escribe el analisis ANTES del arreglo y puede prometer lo que no pasó.
    v_resp := 'Ya quedó corregido: ' || left(regexp_replace(new.titulo, '\s+', ' ', 'g'), 100) || '. Gracias por avisarnos. Si vuelve a pasar, cuéntanos otra vez en Reportes.';
    update sgc.reportes_usuario
       set estado = 'resuelto', resuelto_en = now(), updated_at = now(),
           respuesta_admin = coalesce(nullif(btrim(respuesta_admin), ''), v_resp)
     where id = v_rep.id;
    insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta)
    values (v_rep.usuario_id, 'info', 'Tu reporte ya está resuelto', left(coalesce(v_rep.asunto, 'Tu reporte'), 150), '/soporte');
    perform sgc._ing_evento('ingeniero', 'reporte_resuelto', 'trabajando',
      'Reporte resuelto: ' || left(new.titulo, 150), jsonb_build_object('tarea_id', new.id, 'reporte_id', v_rep.id));
  end if;

  -- Atascado o rechazado por el runner: el reporte SIGUE abierto/en progreso y se avisa a Tecnologia.
  if new.estado = 'necesita_humano'
     or (new.estado = 'rechazada' and auth.uid() is null) then
    if v_rep.id is not null or new.origen = 'xaviel' then
      perform sgc.notificar_rol('tecnologia', 'agente_necesita_humano',
        'Un agente necesita una persona',
        left(new.titulo, 120) || ' (' || new.estado || ')', '/tecnologia/agentes');
      perform sgc.notificar_rol('admin', 'agente_necesita_humano',
        'Un agente necesita una persona',
        left(new.titulo, 120) || ' (' || new.estado || ')', '/tecnologia/agentes');
    end if;
  end if;
  return new;
end;
$$;
revoke all on function sgc.ing_cerrar_lazo_reporte() from public, anon, authenticated;

drop trigger if exists trg_ing_cerrar_lazo_reporte on sgc.agente_ingeniero_tareas;
create trigger trg_ing_cerrar_lazo_reporte after update of estado on sgc.agente_ingeniero_tareas
  for each row execute function sgc.ing_cerrar_lazo_reporte();

commit;
