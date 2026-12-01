-- ED (01-dic-2026) — VETO de personal de obra (nota 1 de Xaviel; pide Sonia/Legal).
-- "Bloquear + alerta, pero no solo Sonia puede vetar."
-- Modelo, permisos y auditoría: docs/VETO-PERSONAL-OBRA.md. Reversa: sql/_reversa/2026-12-01-ed-veto-personal-obra.reversa.sql
-- 100% aditivo: tablas nuevas, funciones nuevas, trigger nuevo en personal_obra, y 4 funciones
-- reemplazadas copiando el cuerpo VIVO (dev == prod salvo CRLF en fusionar/importar_listado).
--
-- CÓMO SOBREVIVE EL REGISTRO DEL INTENTO AL ROLLBACK (decisión documentada):
--   El trigger lanza 'persona_vetada' (P0001) y eso revierte la sentencia, incluido cualquier INSERT de evento hecho
--   dentro del mismo trigger. Por eso el evento 'intento_bloqueado' se escribe FUERA de la sentencia fallida:
--   (a) importadores: el bloque `exception when others` por fila ya corre tras el rollback del subtransaction y
--       llama a sgc._veto_log_intento(); además verifican el veto ANTES de insertar (sin lanzar).
--   (b) inserción directa desde la web/app: el cliente, al recibir 'persona_vetada', llama a la RPC
--       personal_obra_veto_registrar_intento() (transacción nueva). Sin dblink.

-- ───────────── 1. Tablas ─────────────
create table if not exists sgc.personal_obra_vetos (
  id uuid primary key default gen_random_uuid(),
  doc_normalizado text,
  doc_tipo text,
  nombre text not null,
  apellido text,
  documento_numero text,
  personal_obra_id uuid references sgc.personal_obra(id) on delete set null,
  categoria text not null check (categoria in (
    'conducta_violenta','acoso','robo_hurto','fraude','falsificacion_documentos',
    'abandono_obra','seguridad_grave','consumo_sustancias','otro')),
  motivo text not null check (char_length(btrim(motivo)) >= 15),
  vetado_por uuid references sgc.usuarios(id),
  vetado_at timestamptz not null default now(),
  estado text not null default 'vigente' check (estado in ('vigente','levantado')),
  levantado_por uuid references sgc.usuarios(id),
  levantado_at timestamptz,
  levantado_motivo text check (levantado_motivo is null or char_length(btrim(levantado_motivo)) >= 15),
  es_prueba boolean not null default false,
  check (doc_normalizado is not null or nombre is not null)
);
-- un solo veto VIGENTE por documento (las fichas de prueba viven aparte de las reales)
create unique index if not exists uq_personal_obra_vetos_vigente
  on sgc.personal_obra_vetos (doc_normalizado, es_prueba)
  where estado = 'vigente' and doc_normalizado is not null;
create index if not exists ix_personal_obra_vetos_doc on sgc.personal_obra_vetos (doc_normalizado);
create index if not exists ix_personal_obra_vetos_estado on sgc.personal_obra_vetos (estado);

create table if not exists sgc.personal_obra_veto_eventos (
  id bigint generated always as identity primary key,
  veto_id uuid not null references sgc.personal_obra_vetos(id) on delete cascade,
  tipo text not null check (tipo in ('vetó','levantó','intento_bloqueado','alerta_candidato','motivo_leido')),
  actor uuid references sgc.usuarios(id),
  detalle jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now(),
  proyecto_id uuid references sgc.proyectos(id) on delete set null
);
create index if not exists ix_veto_eventos_veto on sgc.personal_obra_veto_eventos (veto_id, creado_en desc);

-- append-only: nadie actualiza ni borra eventos (ni siquiera vía RPC)
create or replace function sgc.tg_veto_eventos_append_only() returns trigger
language plpgsql set search_path = sgc, pg_temp as $$
begin raise exception 'personal_obra_veto_eventos es append-only' using errcode = '42501'; end $$;
drop trigger if exists trg_veto_eventos_append_only on sgc.personal_obra_veto_eventos;
create trigger trg_veto_eventos_append_only before update or delete on sgc.personal_obra_veto_eventos
  for each row execute function sgc.tg_veto_eventos_append_only();

-- auditoría general (sgc.auditoria): vetar/levantar = INSERT/UPDATE del veto; intento/lectura = INSERT del evento
drop trigger if exists trg_auditoria on sgc.personal_obra_vetos;
create trigger trg_auditoria after insert or update or delete on sgc.personal_obra_vetos
  for each row execute function sgc.fn_auditoria();
drop trigger if exists trg_auditoria on sgc.personal_obra_veto_eventos;
create trigger trg_auditoria after insert on sgc.personal_obra_veto_eventos
  for each row execute function sgc.fn_auditoria();

-- ───────────── 2. Permisos (helpers) ─────────────
-- Operar = admin o submódulo proyectos.vetos EXPLÍCITO 'operar' (NO el compat "tener el módulo padre", que daría
-- operar a Subadmin/Logística sin querer: aquí se decide rol por rol).
create or replace function sgc.veto_puede_operar() returns boolean
language sql stable security definer set search_path = sgc, pg_temp as $$
  select coalesce(sgc.is_admin(), false) or sgc.submodulo_nivel_explicito('proyectos.vetos') = 'operar';
$$;
-- Leer = admin, vetos ver/operar, proyectos.personal ver/operar, o los módulos que ya ven personal de obra.
create or replace function sgc.veto_puede_ver() returns boolean
language sql stable security definer set search_path = sgc, pg_temp as $$
  select coalesce(sgc.is_admin(), false)
      or sgc.submodulo_nivel_explicito('proyectos.vetos') in ('ver','operar')
      or sgc.submodulo_nivel_explicito('proyectos.personal') in ('ver','operar')
      or sgc.tiene_modulo('proyectos') or sgc.tiene_modulo('rrhh') or sgc.tiene_modulo('direccion') or sgc.tiene_modulo('legal');
$$;

alter table sgc.personal_obra_vetos enable row level security;
alter table sgc.personal_obra_veto_eventos enable row level security;
drop policy if exists "veto: ver" on sgc.personal_obra_vetos;
create policy "veto: ver" on sgc.personal_obra_vetos for select to authenticated using ((select sgc.veto_puede_ver()));
drop policy if exists "veto_eventos: ver" on sgc.personal_obra_veto_eventos;
create policy "veto_eventos: ver" on sgc.personal_obra_veto_eventos for select to authenticated using ((select sgc.veto_puede_ver()));
-- escritura: SIN políticas de insert/update/delete → solo las RPC security definer
revoke all on sgc.personal_obra_vetos, sgc.personal_obra_veto_eventos from anon, authenticated, public;
grant select on sgc.personal_obra_vetos, sgc.personal_obra_veto_eventos to authenticated;
grant all on sgc.personal_obra_vetos, sgc.personal_obra_veto_eventos to service_role;
grant usage, select on sequence sgc.personal_obra_veto_eventos_id_seq to authenticated, service_role;

-- ───────────── 3. Utilidades internas ─────────────
create or replace function sgc._veto_nombre_norm(p_nombre text, p_apellido text) returns text
language sql stable set search_path = sgc, public, pg_temp as $$
  select nullif(btrim(regexp_replace(lower(extensions.unaccent(coalesce(p_nombre,'') || ' ' || coalesce(p_apellido,''))), '\s+', ' ', 'g')), '');
$$;

create or replace function sgc.veto_vigente_id(p_tipo text, p_numero text, p_es_prueba boolean default false) returns uuid
language sql stable security definer set search_path = sgc, pg_temp as $$
  select v.id from sgc.personal_obra_vetos v
   where v.estado = 'vigente' and v.es_prueba = coalesce(p_es_prueba,false)
     and sgc.doc_normalizado(p_tipo, p_numero) is not null
     and v.doc_normalizado = sgc.doc_normalizado(p_tipo, p_numero)
   limit 1;
$$;
revoke all on function sgc.veto_vigente_id(text,text,boolean) from public, anon, authenticated;

create or replace function sgc._veto_log_intento(p_veto_id uuid, p_proyecto_id uuid, p_detalle jsonb) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if p_veto_id is null then return; end if;
  insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle, proyecto_id)
  values (p_veto_id, 'intento_bloqueado', auth.uid(), coalesce(p_detalle,'{}'::jsonb), p_proyecto_id);
end $$;
revoke all on function sgc._veto_log_intento(uuid,uuid,jsonb) from public, anon, authenticated;

-- ───────────── 4. Trigger de bloqueo en personal_obra ─────────────
create or replace function sgc.tg_personal_obra_veto() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_norm text; v_veto sgc.personal_obra_vetos%rowtype; v_chequear boolean := false;
begin
  if new.eliminado_at is not null then return new; end if;   -- registros en papelera no cuentan
  if tg_op = 'INSERT' then
    v_chequear := true;
  else
    -- cambia el documento, o se reactiva (estado -> activo / activo_en_obra -> true / sale de la papelera)
    v_chequear := sgc.doc_normalizado(new.tipo_documento, new.documento_numero)
                    is distinct from sgc.doc_normalizado(old.tipo_documento, old.documento_numero)
               or (new.estado = 'activo' and old.estado is distinct from 'activo')
               or (new.activo_en_obra and not old.activo_en_obra)
               or old.eliminado_at is not null;
  end if;
  if not v_chequear then return new; end if;
  v_norm := sgc.doc_normalizado(new.tipo_documento, new.documento_numero);
  if v_norm is null then return new; end if;
  select * into v_veto from sgc.personal_obra_vetos v
   where v.estado = 'vigente' and v.doc_normalizado = v_norm
     and v.es_prueba = coalesce(new.es_prueba,false) limit 1;
  if found then
    -- el evento NO se escribe aquí (se revertiría con la excepción): ver cabecera del archivo.
    raise exception 'persona_vetada' using errcode = 'P0001', detail = v_veto.motivo, hint = v_veto.id::text;
  end if;
  return new;
end $$;
-- nombre posterior a trg_personal_obra_es_prueba (orden alfabético) para ver es_prueba ya resuelto
drop trigger if exists trg_personal_obra_veto on sgc.personal_obra;
create trigger trg_personal_obra_veto before insert or update on sgc.personal_obra
  for each row execute function sgc.tg_personal_obra_veto();

-- ───────────── 5. RPC: vetar ─────────────
create or replace function sgc.personal_obra_vetar(
  p_personal_obra_id uuid default null, p_tipo_doc text default 'cedula', p_numero text default null,
  p_nombre text default null, p_apellido text default null,
  p_categoria text default 'otro', p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_po sgc.personal_obra%rowtype; v_nombre text; v_apellido text; v_tipo text; v_num text;
  v_norm text; v_prueba boolean := false; v_id uuid; v_notif int := 0; r record; v_nombre_c text;
begin
  if not sgc.veto_puede_operar() then
    raise exception 'No tienes permiso para vetar personal.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_motivo,''))) < 15 then
    raise exception 'motivo_corto' using errcode = '22023', detail = 'El motivo debe tener al menos 15 caracteres.';
  end if;
  if p_categoria is null or p_categoria not in ('conducta_violenta','acoso','robo_hurto','fraude','falsificacion_documentos','abandono_obra','seguridad_grave','consumo_sustancias','otro') then
    raise exception 'categoria_invalida' using errcode = '22023';
  end if;
  if p_personal_obra_id is not null then
    select * into v_po from sgc.personal_obra where id = p_personal_obra_id;
    if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
    v_nombre := v_po.nombre; v_apellido := v_po.apellido; v_tipo := v_po.tipo_documento; v_num := v_po.documento_numero;
    v_prueba := coalesce(v_po.es_prueba,false);
  else
    v_nombre := nullif(btrim(p_nombre),''); v_apellido := nullif(btrim(p_apellido),'');
    v_tipo := coalesce(nullif(btrim(p_tipo_doc),''),'cedula'); v_num := nullif(btrim(p_numero),'');
  end if;
  if v_nombre is null then raise exception 'Falta el nombre de la persona.' using errcode = '22023'; end if;
  v_norm := sgc.doc_normalizado(v_tipo, v_num);
  if v_norm is not null and exists (select 1 from sgc.personal_obra_vetos where doc_normalizado = v_norm and estado = 'vigente' and es_prueba = v_prueba) then
    raise exception 'veto_duplicado' using errcode = 'P0001', detail = 'Esa persona ya tiene un veto vigente.';
  end if;
  insert into sgc.personal_obra_vetos (doc_normalizado, doc_tipo, nombre, apellido, documento_numero, personal_obra_id,
                                       categoria, motivo, vetado_por, es_prueba)
  values (v_norm, v_tipo, v_nombre, v_apellido, v_num, p_personal_obra_id, p_categoria, btrim(p_motivo), v_uid, v_prueba)
  returning id into v_id;
  insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle)
  values (v_id, 'vetó', v_uid, jsonb_build_object('categoria', p_categoria));

  -- Notificar (NO cambia estado ni borra nada): quienes operan vetos + Legal/RRHH + responsable de cada obra con ficha activa.
  v_nombre_c := btrim(v_nombre || ' ' || coalesce(v_apellido,''));
  for r in
    select distinct x.uid from (
      select ur.usuario_id uid from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id
       where ro.codigo in ('abogado','legal','jefe_rrhh') or coalesce(ro.permisos->>'proyectos.vetos','') = 'operar'
      union
      select p.responsable_id from sgc.personal_obra po join sgc.proyectos p on p.id = po.proyecto_id
       where v_norm is not null and sgc.doc_normalizado(po.tipo_documento, po.documento_numero) = v_norm
         and po.eliminado_at is null and po.activo_en_obra and coalesce(po.es_prueba,false) = v_prueba
      union
      select pr.usuario_id from sgc.personal_obra po join sgc.proyecto_responsables pr on pr.proyecto_id = po.proyecto_id and pr.activo
       where v_norm is not null and sgc.doc_normalizado(po.tipo_documento, po.documento_numero) = v_norm
         and po.eliminado_at is null and po.activo_en_obra and coalesce(po.es_prueba,false) = v_prueba
    ) x where x.uid is not null and x.uid is distinct from v_uid
  loop
    perform sgc.notificar(r.uid, 'alerta', 'Persona vetada', v_nombre_c || ' fue vetada de la empresa. Abre la ficha para leer el motivo.', '/proyectos/personal/vetados');
    v_notif := v_notif + 1;
  end loop;
  return jsonb_build_object('veto_id', v_id, 'notificados', v_notif);
end $$;

-- ───────────── 6. RPC: levantar ─────────────
create or replace function sgc.personal_obra_veto_levantar(p_veto_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if not sgc.veto_puede_operar() then
    raise exception 'No tienes permiso para levantar vetos.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_motivo,''))) < 15 then
    raise exception 'motivo_corto' using errcode = '22023', detail = 'El motivo debe tener al menos 15 caracteres.';
  end if;
  update sgc.personal_obra_vetos set estado = 'levantado', levantado_por = auth.uid(), levantado_at = now(), levantado_motivo = btrim(p_motivo)
   where id = p_veto_id and estado = 'vigente';
  if not found then raise exception 'El veto no existe o ya fue levantado.' using errcode = 'P0002'; end if;
  insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle) values (p_veto_id, 'levantó', auth.uid(), '{}'::jsonb);
end $$;

-- ───────────── 7. RPC: consultar (preventiva) ─────────────
-- Devuelve el motivo solo si el documento coincide con un veto VIGENTE y deja rastro 'motivo_leido'.
-- La coincidencia solo por nombre (sin documento) NUNCA devuelve motivo.
create or replace function sgc.personal_obra_veto_consultar(
  p_tipo text default 'cedula', p_numero text default null, p_nombre text default null, p_apellido text default null,
  p_contexto text default 'consulta') returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare v_norm text := sgc.doc_normalizado(p_tipo, p_numero); v sgc.personal_obra_vetos%rowtype; v_nn text := sgc._veto_nombre_norm(p_nombre, p_apellido);
        v_pos jsonb := '[]'::jsonb; v_quien text;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if v_norm is not null then
    select * into v from sgc.personal_obra_vetos where doc_normalizado = v_norm and estado = 'vigente' order by es_prueba limit 1;
    if found then
      insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle) values (v.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto', p_contexto));
      select u.nombre into v_quien from sgc.usuarios u where u.id = v.vetado_por;
      return jsonb_build_object('vetado', true, 'posible_coincidencia', '[]'::jsonb, 'veto', jsonb_build_object(
        'id', v.id, 'nombre', btrim(v.nombre || ' ' || coalesce(v.apellido,'')), 'categoria', v.categoria, 'motivo', v.motivo,
        'vetado_por', v.vetado_por, 'vetado_por_nombre', v_quien, 'vetado_at', v.vetado_at));
    end if;
  end if;
  if v_nn is not null then
    select coalesce(jsonb_agg(jsonb_build_object('veto_id', x.id, 'nombre', btrim(x.nombre || ' ' || coalesce(x.apellido,'')), 'categoria', x.categoria, 'tiene_documento', x.doc_normalizado is not null)), '[]'::jsonb)
      into v_pos from sgc.personal_obra_vetos x
     where x.estado = 'vigente' and sgc._veto_nombre_norm(x.nombre, x.apellido) = v_nn
       and (v_norm is null or x.doc_normalizado is distinct from v_norm);
  end if;
  return jsonb_build_object('vetado', false, 'veto', null, 'posible_coincidencia', v_pos);
end $$;

-- ───────────── 8. RPC: registrar intento (cliente, tras 'persona_vetada') ─────────────
create or replace function sgc.personal_obra_veto_registrar_intento(
  p_tipo text default 'cedula', p_numero text default null, p_proyecto_id uuid default null, p_origen text default null) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid; v_prueba boolean := false;
begin
  if auth.uid() is null then raise exception 'Sin sesión.' using errcode = '42501'; end if;
  if p_proyecto_id is not null then select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id; end if;
  v_id := sgc.veto_vigente_id(p_tipo, p_numero, coalesce(v_prueba,false));
  perform sgc._veto_log_intento(v_id, p_proyecto_id, jsonb_build_object('origen', coalesce(p_origen,'cliente')));
end $$;

-- ───────────── 9. RPC: vetados en obra / listado de vetos ─────────────
create or replace function sgc.personal_obra_vetados_en_obra(p_proyecto_id uuid default null) returns jsonb
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_res jsonb; v_ids uuid[];
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'personal_id', po.id, 'proyecto_id', po.proyecto_id, 'proyecto_nombre', pr.nombre,
      'nombre', btrim(po.nombre || ' ' || coalesce(po.apellido,'')), 'documento', po.documento_numero,
      'veto_id', v.id, 'categoria', v.categoria, 'motivo', v.motivo, 'vetado_por', v.vetado_por, 'vetado_por_nombre', u.nombre,
      'vetado_at', v.vetado_at, 'activo_en_obra', po.activo_en_obra) order by v.vetado_at desc), '[]'::jsonb),
    coalesce(array_agg(distinct v.id), '{}')
    into v_res, v_ids
    from sgc.personal_obra po
    join sgc.proyectos pr on pr.id = po.proyecto_id
    join sgc.personal_obra_vetos v on v.estado = 'vigente' and v.doc_normalizado = sgc.doc_normalizado(po.tipo_documento, po.documento_numero)
                                  and v.es_prueba = coalesce(po.es_prueba,false)
    left join sgc.usuarios u on u.id = v.vetado_por
   where po.eliminado_at is null and po.activo_en_obra
     and (p_proyecto_id is null or po.proyecto_id = p_proyecto_id)
     and sgc.puede_ver_personal_obra(po.proyecto_id);
  if coalesce(array_length(v_ids,1),0) > 0 then
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle, proyecto_id)
    select x, 'motivo_leido', auth.uid(), jsonb_build_object('contexto', case when p_proyecto_id is null then 'lista_global' else 'lista_obra' end), p_proyecto_id
      from unnest(v_ids) x;
  end if;
  return v_res;
end $$;

-- Vista "Vetados": todos los vetos con filtros (estado, obra donde está registrado, búsqueda).
create or replace function sgc.personal_obra_vetos_listar(p_estado text default 'vigente', p_proyecto_id uuid default null, p_buscar text default null) returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(row order by (row->>'vetado_at') desc) from (
      select jsonb_build_object(
        'id', v.id, 'nombre', btrim(v.nombre || ' ' || coalesce(v.apellido,'')), 'documento', v.documento_numero,
        'categoria', v.categoria, 'motivo', v.motivo, 'estado', v.estado, 'vetado_at', v.vetado_at,
        'vetado_por_nombre', u.nombre, 'levantado_at', v.levantado_at, 'levantado_motivo', v.levantado_motivo,
        'obras_activas', coalesce((select jsonb_agg(jsonb_build_object('personal_id', po.id, 'proyecto_id', po.proyecto_id, 'proyecto_nombre', pr.nombre))
            from sgc.personal_obra po join sgc.proyectos pr on pr.id = po.proyecto_id
           where v.doc_normalizado is not null and sgc.doc_normalizado(po.tipo_documento, po.documento_numero) = v.doc_normalizado
             and po.eliminado_at is null and po.activo_en_obra and coalesce(po.es_prueba,false) = v.es_prueba
             and sgc.puede_ver_personal_obra(po.proyecto_id)), '[]'::jsonb)) as row
        from sgc.personal_obra_vetos v left join sgc.usuarios u on u.id = v.vetado_por
       where (p_estado is null or p_estado = 'todos' or v.estado = p_estado)
         and (p_buscar is null or sgc._veto_nombre_norm(v.nombre, v.apellido) like '%' || lower(extensions.unaccent(btrim(p_buscar))) || '%'
              or coalesce(v.doc_normalizado,'') like '%' || regexp_replace(p_buscar, '\W', '', 'g') || '%')
         and (p_proyecto_id is null or exists (select 1 from sgc.personal_obra po
                where v.doc_normalizado is not null and po.proyecto_id = p_proyecto_id and po.eliminado_at is null
                  and sgc.doc_normalizado(po.tipo_documento, po.documento_numero) = v.doc_normalizado))
    ) s), '[]'::jsonb);
end $$;

-- ───────────── 10. Reclutamiento: alerta SIN bloqueo ─────────────
create or replace function sgc.rrhh_candidato_veto_alerta(p_candidato_id uuid, p_documento text default null, p_tipo text default 'cedula') returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare c sgc.rrhh_candidatos%rowtype; v_doc text; v_id uuid; v_cat text; v_pos boolean := false; v_nn text;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('rrhh') or sgc.submodulo_nivel_explicito('proyectos.vetos') is not null) then
    raise exception 'Sin acceso.' using errcode = '42501';
  end if;
  select * into c from sgc.rrhh_candidatos where id = p_candidato_id;
  if not found then raise exception 'Candidato no encontrado.' using errcode = 'P0002'; end if;
  v_doc := coalesce(nullif(btrim(p_documento),''), c.cv_extraido->>'cedula', c.cv_extraido->>'documento');
  if sgc.doc_normalizado(p_tipo, v_doc) is not null then
    select v.id, v.categoria into v_id, v_cat from sgc.personal_obra_vetos v
     where v.estado = 'vigente' and v.doc_normalizado = sgc.doc_normalizado(p_tipo, v_doc) order by v.es_prueba limit 1;
  end if;
  if v_id is null then
    v_nn := sgc._veto_nombre_norm(c.nombre, null);
    v_pos := v_nn is not null and exists (select 1 from sgc.personal_obra_vetos v where v.estado = 'vigente' and sgc._veto_nombre_norm(v.nombre, v.apellido) = v_nn);
  end if;
  if v_id is not null then
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle)
    values (v_id, 'alerta_candidato', auth.uid(), jsonb_build_object('candidato_id', p_candidato_id));
    -- RRHH no ve el motivo aquí (no se abre información sensible): lo consulta Legal desde Proyectos › Personal › Vetados.
    return jsonb_build_object('alerta', true, 'nivel', 'documento', 'categoria', v_cat);
  end if;
  return jsonb_build_object('alerta', v_pos, 'nivel', case when v_pos then 'nombre' else null end, 'categoria', null);
end $$;

-- ───────────── 11. Importadores / fusión / levantamiento (cuerpo VIVO + veto) ─────────────
create or replace function sgc.importar_personal_obra(p_proyecto_id uuid, p_rows jsonb, p_lote uuid, p_modo text DEFAULT 'actualizar'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'public'
AS $function$
declare
  v_row jsonb; v_i int := 0;
  v_creados int := 0; v_actualizados int := 0; v_saltados int := 0; v_vetados int := 0;
  v_errores jsonb := '[]'::jsonb;
  v_doc text; v_nombre text; v_existe uuid; v_veto uuid; v_prueba boolean; v_motivo text;
begin
  if not sgc.puede_gestionar_personal_obra(p_proyecto_id) then
    raise exception 'No autorizado para gestionar el personal de esta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo' using errcode = 'AT400';
  end if;
  select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_nombre := nullif(trim(v_row->>'nombre'), '');
    v_doc := nullif(trim(v_row->>'documento_numero'), '');
    begin
      if v_nombre is null then
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'Falta el nombre');
        continue;
      end if;

      -- ED — veto: una fila vetada NO tumba el lote; se informa con el código estable.
      v_veto := sgc.veto_vigente_id(coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'), v_doc, v_prueba);
      if v_veto is not null then
        select motivo into v_motivo from sgc.personal_obra_vetos where id = v_veto;
        perform sgc._veto_log_intento(v_veto, p_proyecto_id, jsonb_build_object('origen', 'importar_personal_obra', 'fila', v_i));
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada',
                       'codigo', 'persona_vetada', 'veto_id', v_veto, 'motivo', v_motivo);
        v_vetados := v_vetados + 1;
        continue;
      end if;

      v_existe := null;
      if v_doc is not null then
        select id into v_existe from sgc.personal_obra
         where proyecto_id = p_proyecto_id and documento_numero = v_doc limit 1;
      end if;

      if v_existe is not null then
        if p_modo = 'saltar' then
          v_saltados := v_saltados + 1;
          continue;
        end if;
        update sgc.personal_obra set
          nombre = v_nombre,
          apellido = nullif(trim(v_row->>'apellido'), ''),
          nacionalidad = coalesce(nullif(trim(v_row->>'nacionalidad'), ''), nacionalidad),
          tipo_documento = coalesce(nullif(trim(v_row->>'tipo_documento'), ''), tipo_documento),
          cargo_id = coalesce(nullif(v_row->>'cargo_id','')::uuid, cargo_id),
          notas = coalesce(nullif(trim(v_row->>'notas'), ''), notas),
          updated_at = now()
        where id = v_existe;
        v_actualizados := v_actualizados + 1;
      else
        insert into sgc.personal_obra
          (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero,
           cargo_id, notas, registrado_por, lote_import)
        values (
          p_proyecto_id, v_nombre, nullif(trim(v_row->>'apellido'), ''),
          coalesce(nullif(trim(v_row->>'nacionalidad'), ''), 'dominicano'),
          coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'),
          v_doc, nullif(v_row->>'cargo_id','')::uuid,
          nullif(trim(v_row->>'notas'), ''), auth.uid(), p_lote);
        v_creados := v_creados + 1;
      end if;
    exception when others then
      -- red de seguridad: si el trigger lanzó persona_vetada (p. ej. documento con otro formato), el evento se escribe aquí.
      if SQLERRM = 'persona_vetada' then
        perform sgc._veto_log_intento(sgc.veto_vigente_id(coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'), v_doc, v_prueba), p_proyecto_id, jsonb_build_object('origen', 'importar_personal_obra', 'fila', v_i));
        v_vetados := v_vetados + 1;
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada', 'codigo', 'persona_vetada');
      else
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', SQLERRM);
      end if;
    end;
  end loop;

  return jsonb_build_object('creados', v_creados, 'actualizados', v_actualizados,
                            'saltados', v_saltados, 'vetados', v_vetados, 'errores', v_errores);
end;
$function$;

create or replace function sgc.importar_listado_personal_obra(p_proyecto_id uuid, p_rows jsonb, p_lote uuid, p_fecha_listado date DEFAULT NULL::date, p_enc_obra text DEFAULT NULL::text, p_archivo text DEFAULT NULL::text, p_bajas uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'public'
AS $function$
declare
  v_row jsonb; v_i int := 0;
  v_creados int := 0; v_actualizados int := 0; v_bajas int := 0; v_vetados int := 0;
  v_errores jsonb := '[]'::jsonb;
  v_doc text; v_nombre text; v_existe uuid; v_es_prueba boolean;
  v_cargo uuid; v_permiso date; v_veto uuid; v_motivo text;
begin
  if not sgc.puede_gestionar_personal_obra(p_proyecto_id) then
    raise exception 'No autorizado para gestionar el personal de esta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo' using errcode = 'AT400';
  end if;

  select coalesce(es_prueba, false) into v_es_prueba from sgc.proyectos where id = p_proyecto_id;

  insert into sgc.personal_obra_listados (id, proyecto_id, fecha_listado, enc_obra, archivo_nombre, es_prueba, importado_por)
  values (coalesce(p_lote, gen_random_uuid()), p_proyecto_id, p_fecha_listado, nullif(trim(p_enc_obra),''), nullif(trim(p_archivo),''), coalesce(v_es_prueba,false), auth.uid())
  on conflict (id) do update set fecha_listado = excluded.fecha_listado, enc_obra = excluded.enc_obra, archivo_nombre = excluded.archivo_nombre;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_nombre := nullif(trim(v_row->>'nombre'), '');
    v_doc := nullif(trim(v_row->>'documento_numero'), '');
    v_veto := null;
    begin
      if v_nombre is null then
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'Falta el nombre');
        continue;
      end if;

      -- ED — veto: la fila vetada se informa con código estable y NO tumba el lote.
      v_veto := sgc.veto_vigente_id(coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'), v_doc, coalesce(v_es_prueba,false));
      if v_veto is not null then
        select motivo into v_motivo from sgc.personal_obra_vetos where id = v_veto;
        perform sgc._veto_log_intento(v_veto, p_proyecto_id, jsonb_build_object('origen', 'importar_listado_personal_obra', 'fila', v_i));
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada',
                       'codigo', 'persona_vetada', 'veto_id', v_veto, 'motivo', v_motivo);
        v_vetados := v_vetados + 1;
        continue;
      end if;

      -- CG2 — cargo: usa el cargo_id del cliente; si falta, lo resuelve por alias/código/nombre.
      v_cargo := nullif(v_row->>'cargo_id','')::uuid;
      if v_cargo is null then
        v_cargo := sgc.resolver_cargo(coalesce(v_row->>'cargo_texto', v_row->>'cuadrilla'));
      end if;
      v_permiso := nullif(v_row->>'permiso_vencimiento','')::date;

      v_existe := null;
      if v_doc is not null then
        select id into v_existe from sgc.personal_obra
         where proyecto_id = p_proyecto_id and documento_numero = v_doc limit 1;
      end if;

      if v_existe is not null then
        update sgc.personal_obra set
          nombre = v_nombre,
          apellido = coalesce(nullif(trim(v_row->>'apellido'), ''), apellido),
          nacionalidad = coalesce(nullif(trim(v_row->>'nacionalidad'), ''), nacionalidad),
          tipo_documento = coalesce(nullif(trim(v_row->>'tipo_documento'), ''), tipo_documento),
          cargo_id = coalesce(v_cargo, cargo_id),
          cuadrilla = coalesce(nullif(trim(v_row->>'cuadrilla'), ''), cuadrilla),
          notas = coalesce(nullif(trim(v_row->>'notas'), ''), notas),
          permiso_vencimiento = coalesce(v_permiso, permiso_vencimiento),
          activo_en_obra = true,
          estado = coalesce(nullif(estado,''), 'activo'),
          lote_import = coalesce(p_lote, lote_import),
          updated_at = now()
        where id = v_existe;
        v_actualizados := v_actualizados + 1;
      else
        insert into sgc.personal_obra
          (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero,
           cargo_id, cuadrilla, notas, permiso_vencimiento, activo_en_obra, estado, registrado_por, lote_import)
        values (
          p_proyecto_id, v_nombre, nullif(trim(v_row->>'apellido'), ''),
          coalesce(nullif(trim(v_row->>'nacionalidad'), ''), 'dominicano'),
          coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'),
          v_doc, v_cargo, nullif(trim(v_row->>'cuadrilla'), ''),
          nullif(trim(v_row->>'notas'), ''), v_permiso, true, 'activo', auth.uid(), p_lote);
        v_creados := v_creados + 1;
      end if;
    exception when others then
      if SQLERRM = 'persona_vetada' then
        v_vetados := v_vetados + 1;
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada', 'codigo', 'persona_vetada');
      else
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', SQLERRM);
      end if;
    end;
  end loop;

  if p_bajas is not null and array_length(p_bajas, 1) is not null then
    update sgc.personal_obra
       set activo_en_obra = false, estado = 'inactivo', updated_at = now()
     where proyecto_id = p_proyecto_id and id = any(p_bajas);
    get diagnostics v_bajas = row_count;
  end if;

  update sgc.personal_obra_listados
     set total_altas = v_creados, total_actualizados = v_actualizados, total_bajas = v_bajas
   where id = p_lote;

  return jsonb_build_object('creados', v_creados, 'actualizados', v_actualizados,
                            'bajas', v_bajas, 'vetados', v_vetados, 'errores', v_errores);
end;
$function$;

-- Fusión: solo quita duplicados (no puede registrar a nadie nuevo). Único ajuste: el veto sigue apuntando a una ficha viva.
create or replace function sgc.fusionar_personal_obra(p_keep uuid, p_drop uuid, p_motivo text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid();
begin
  if not (sgc.is_admin()
          or exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id
                     where ur.usuario_id = v_uid and r.codigo in ('legal','abogado'))) then
    raise exception 'Solo admin o Legal pueden fusionar registros de personal' using errcode = '42501';
  end if;
  if p_keep = p_drop then raise exception 'No se puede fusionar un registro consigo mismo'; end if;
  if not exists (select 1 from sgc.personal_obra where id = p_keep and eliminado_at is null) then
    raise exception 'El registro a conservar no existe o ya fue eliminado'; end if;
  if not exists (select 1 from sgc.personal_obra where id = p_drop and eliminado_at is null) then
    raise exception 'El registro a descartar no existe o ya fue eliminado'; end if;

  -- Fotos: mover las que el que se conserva NO tenga (unique personal_id,tipo).
  update sgc.personal_obra_fotos f set personal_id = p_keep
   where f.personal_id = p_drop
     and not exists (select 1 from sgc.personal_obra_fotos k where k.personal_id = p_keep and k.tipo = f.tipo);
  delete from sgc.personal_obra_fotos where personal_id = p_drop;
  -- Firmas: todas al que se conserva.
  update sgc.personal_obra_firmas set personal_id = p_keep where personal_id = p_drop;

  -- Descartar en lógico con rastro.
  update sgc.personal_obra
     set eliminado_at = now(), eliminado_por = v_uid,
         eliminado_motivo = coalesce(nullif(trim(p_motivo),''), 'Fusionado con ' || p_keep::text)
   where id = p_drop;

  -- ED — el veto (si lo hay) conserva su referencia a la ficha que sigue viva.
  update sgc.personal_obra_vetos set personal_obra_id = p_keep where personal_obra_id = p_drop;
end;
$function$;

create or replace function sgc.levantamiento_marcar(p_personal_id uuid, p_presente boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
  v_proyecto uuid;
  v_lev uuid;
  v_cerrado timestamptz;
  v_tipo text; v_num text; v_prueba boolean;
begin
  select proyecto_id, tipo_documento, documento_numero, coalesce(es_prueba,false)
    into v_proyecto, v_tipo, v_num, v_prueba
    from sgc.personal_obra where id = p_personal_id and eliminado_at is null;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  if not sgc.puede_gestionar_personal_obra(v_proyecto) then
    raise exception 'No puedes gestionar el personal de esta obra.' using errcode = '42501';
  end if;
  -- ED — no se marca PRESENTE a una persona vetada (marcar ausente sí se permite).
  -- El cliente registra el intento con personal_obra_veto_registrar_intento() (esta excepción revierte la transacción).
  if p_presente and sgc.veto_vigente_id(v_tipo, v_num, v_prueba) is not null then
    raise exception 'persona_vetada' using errcode = 'P0001',
      detail = (select motivo from sgc.personal_obra_vetos where id = sgc.veto_vigente_id(v_tipo, v_num, v_prueba));
  end if;

  insert into sgc.personal_obra_levantamientos (proyecto_id, fecha, registrado_por)
  values (v_proyecto, v_hoy, auth.uid())
  on conflict (proyecto_id, fecha) do update set proyecto_id = excluded.proyecto_id
  returning id, cerrado_at into v_lev, v_cerrado;
  if v_cerrado is not null then
    raise exception 'El levantamiento de hoy ya está cerrado.' using errcode = '22023';
  end if;

  insert into sgc.personal_obra_levantamiento_lineas (levantamiento_id, personal_id, presente, origen, marcado_por)
  values (v_lev, p_personal_id, p_presente, 'marcado', auth.uid())
  on conflict (levantamiento_id, personal_id)
    do update set presente = excluded.presente, marcado_por = auth.uid(), marcado_at = now();
end $function$;

-- ───────────── 12. Grants de RPC ─────────────
revoke all on function sgc.veto_puede_operar() from public, anon;
grant execute on function sgc.veto_puede_operar() to authenticated, service_role;
revoke all on function sgc.veto_puede_ver() from public, anon;
grant execute on function sgc.veto_puede_ver() to authenticated, service_role;
revoke all on function sgc.personal_obra_vetar(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function sgc.personal_obra_vetar(uuid, text, text, text, text, text, text) to authenticated, service_role;
revoke all on function sgc.personal_obra_veto_levantar(uuid, text) from public, anon;
grant execute on function sgc.personal_obra_veto_levantar(uuid, text) to authenticated, service_role;
revoke all on function sgc.personal_obra_veto_consultar(text, text, text, text, text) from public, anon;
grant execute on function sgc.personal_obra_veto_consultar(text, text, text, text, text) to authenticated, service_role;
revoke all on function sgc.personal_obra_veto_registrar_intento(text, text, uuid, text) from public, anon;
grant execute on function sgc.personal_obra_veto_registrar_intento(text, text, uuid, text) to authenticated, service_role;
revoke all on function sgc.personal_obra_vetados_en_obra(uuid) from public, anon;
grant execute on function sgc.personal_obra_vetados_en_obra(uuid) to authenticated, service_role;
revoke all on function sgc.personal_obra_vetos_listar(text, uuid, text) from public, anon;
grant execute on function sgc.personal_obra_vetos_listar(text, uuid, text) to authenticated, service_role;
revoke all on function sgc.rrhh_candidato_veto_alerta(uuid, text, text) from public, anon;
grant execute on function sgc.rrhh_candidato_veto_alerta(uuid, text, text) to authenticated, service_role;

-- ───────────── 13. Permisos por rol (aditivo) ─────────────
-- VER para quien ya tiene proyectos.personal (ver/operar); OPERAR para los roles pedidos.
update sgc.roles set permisos = permisos || jsonb_build_object('proyectos.vetos', 'ver')
 where coalesce(permisos->>'proyectos.personal','') in ('ver','operar') and not (permisos ? 'proyectos.vetos');
update sgc.roles set permisos = permisos || jsonb_build_object('proyectos.vetos', 'operar')
 where codigo in ('abogado','gerencia','direccion','jefe_rrhh','gerente_proyectos','admin');

-- ───────────── 14. Vista previa de importación: filas vetadas (lote) ─────────────
-- p_rows = [{tipo_documento, documento_numero}, ...] → [{documento, veto_id, nombre, categoria, motivo}] solo de los vetados VIGENTES.
create or replace function sgc.personal_obra_veto_consultar_lote(p_rows jsonb, p_proyecto_id uuid default null) returns jsonb
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_prueba boolean := false; v_res jsonb;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows debe ser un arreglo' using errcode = '22023'; end if;
  if p_proyecto_id is not null then select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id; end if;
  with filas as (
    select distinct on (sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero'))
           x->>'documento_numero' as documento, sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero') as norm
      from jsonb_array_elements(p_rows) x
     where sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero') is not null
  ), hits as (
    select f.documento, v.id, btrim(v.nombre || ' ' || coalesce(v.apellido,'')) nombre, v.categoria, v.motivo
      from filas f join sgc.personal_obra_vetos v on v.doc_normalizado = f.norm and v.estado = 'vigente' and v.es_prueba = coalesce(v_prueba,false)
  ), ev as (
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle, proyecto_id)
    select h.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto','import_preview'), p_proyecto_id from hits h returning 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('documento', h.documento, 'veto_id', h.id, 'nombre', h.nombre, 'categoria', h.categoria, 'motivo', h.motivo)), '[]'::jsonb)
    into v_res from hits h;
  return v_res;
end $$;
revoke all on function sgc.personal_obra_veto_consultar_lote(jsonb,uuid) from public, anon;
grant execute on function sgc.personal_obra_veto_consultar_lote(jsonb,uuid) to authenticated, service_role;
