-- EI5 (14-dic-2026) — el veto bloquea por CUALQUIER dato que identifique, no solo por documento exacto.
-- Antes (ED, sql/2026-12-01-ed-veto-personal-obra.sql): tg_personal_obra_veto bloqueaba solo por documento normalizado; la
-- coincidencia por nombre era un aviso. Ahora bloquea por: documento normalizado, mismos DÍGITOS del documento (aunque cambie el
-- tipo), nombre completo normalizado (sin acentos/mayúsculas, nombre+apellido en cualquier orden, >= 2 palabras) y teléfono
-- (últimos 10 dígitos). Quien puede vetar marca «Es otra persona» con motivo (>= 10) → personal_obra_veto_excepciones (auditada).
-- La separación prueba/real se mantiene. El error del trigger dice QUÉ dato coincidió ('coincide:<datos>') y ya NO viaja el motivo.
-- Aditiva. Reversa: sql/_reversa/2026-12-14-ei5-veto-coincidencias.reversa.sql · Prueba: sql/tests/ei5-veto-coincidencias.test.sql

-- ───────────── 1. Utilidades de normalización ─────────────
create or replace function sgc._veto_doc_digitos(p_numero text) returns text
language sql immutable set search_path = sgc, pg_temp as $$
  select case when length(d) >= 6 then d end from (select regexp_replace(coalesce(p_numero,''), '\D', '', 'g') d) s;
$$;

create or replace function sgc._veto_tel_norm(p_tel text) returns text
language sql immutable set search_path = sgc, pg_temp as $$
  select case when length(d) >= 7 then right(d, 10) end from (select regexp_replace(coalesce(p_tel,''), '\D', '', 'g') d) s;
$$;

-- Llave de nombre independiente del orden: palabras normalizadas ordenadas. Exige >= 2 palabras (un solo nombre no identifica).
create or replace function sgc._veto_nombre_key(p_nombre text, p_apellido text) returns text
language sql stable set search_path = sgc, public, pg_temp as $$
  select case when cardinality(t) >= 2 then array_to_string(t, ' ') end
    from (select array(select x from unnest(string_to_array(coalesce(sgc._veto_nombre_norm(p_nombre, p_apellido), ''), ' ')) x
                        where x <> '' order by x) t) s;
$$;

-- ───────────── 2. Teléfono normalizado en el veto ─────────────
alter table sgc.personal_obra_vetos add column if not exists tel_normalizado text;
create or replace function sgc.tg_veto_tel_norm() returns trigger
language plpgsql set search_path = sgc, pg_temp as $$
begin
  if new.tel_normalizado is null and new.personal_obra_id is not null then
    select sgc._veto_tel_norm(po.telefono) into new.tel_normalizado from sgc.personal_obra po where po.id = new.personal_obra_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_veto_tel_norm on sgc.personal_obra_vetos;
create trigger trg_veto_tel_norm before insert on sgc.personal_obra_vetos for each row execute function sgc.tg_veto_tel_norm();
update sgc.personal_obra_vetos v set tel_normalizado = sgc._veto_tel_norm(po.telefono)
  from sgc.personal_obra po where po.id = v.personal_obra_id and v.tel_normalizado is null;

-- ───────────── 3. Excepciones («es otra persona») ─────────────
create table if not exists sgc.personal_obra_veto_excepciones (
  id uuid primary key default gen_random_uuid(),
  veto_id uuid not null references sgc.personal_obra_vetos(id) on delete cascade,
  personal_obra_id uuid references sgc.personal_obra(id) on delete set null,
  doc_normalizado text,
  nombre_norm text,
  motivo text not null check (char_length(btrim(motivo)) >= 10),
  creado_por uuid references sgc.usuarios(id),
  creado_at timestamptz not null default now(),
  check (doc_normalizado is not null or nombre_norm is not null or personal_obra_id is not null)
);
create index if not exists ix_veto_excepciones_veto on sgc.personal_obra_veto_excepciones (veto_id);
drop trigger if exists trg_auditoria on sgc.personal_obra_veto_excepciones;
create trigger trg_auditoria after insert or update or delete on sgc.personal_obra_veto_excepciones
  for each row execute function sgc.fn_auditoria();
alter table sgc.personal_obra_veto_excepciones enable row level security;
drop policy if exists "veto_excepciones: ver" on sgc.personal_obra_veto_excepciones;
create policy "veto_excepciones: ver" on sgc.personal_obra_veto_excepciones for select to authenticated using ((select sgc.veto_puede_ver()));
revoke all on sgc.personal_obra_veto_excepciones from anon, authenticated, public;
grant select on sgc.personal_obra_veto_excepciones to authenticated;
grant all on sgc.personal_obra_veto_excepciones to service_role;

-- ───────────── 4. Coincidencias ─────────────
-- Una fila (veto_id, dato) por cada dato que coincide con un veto VIGENTE del mismo tipo (prueba/real) y que NO tenga
-- una excepción registrada para esa persona (por documento, nombre o ficha).
create or replace function sgc.veto_coincidencias(
  p_tipo text, p_numero text, p_nombre text, p_apellido text, p_telefono text, p_es_prueba boolean default false,
  p_personal_obra_id uuid default null)
returns table (veto_id uuid, dato text)
language sql stable security definer set search_path = sgc, public, pg_temp as $$
  with entrada as (
    select sgc.doc_normalizado(p_tipo, p_numero) as doc, sgc._veto_doc_digitos(p_numero) as dig,
           sgc._veto_nombre_key(p_nombre, p_apellido) as nk, sgc._veto_tel_norm(p_telefono) as tel
  ), hits as (
    select v.id, 'documento'::text as dato from sgc.personal_obra_vetos v, entrada e
      where v.estado = 'vigente' and v.es_prueba = coalesce(p_es_prueba,false) and e.doc is not null and v.doc_normalizado = e.doc
    union
    select v.id, 'documento_digitos' from sgc.personal_obra_vetos v, entrada e
      where v.estado = 'vigente' and v.es_prueba = coalesce(p_es_prueba,false) and e.dig is not null
        and sgc._veto_doc_digitos(v.documento_numero) = e.dig
        and v.doc_normalizado is distinct from e.doc
    union
    select v.id, 'nombre' from sgc.personal_obra_vetos v, entrada e
      where v.estado = 'vigente' and v.es_prueba = coalesce(p_es_prueba,false) and e.nk is not null
        and sgc._veto_nombre_key(v.nombre, v.apellido) = e.nk
    union
    select v.id, 'telefono' from sgc.personal_obra_vetos v, entrada e
      where v.estado = 'vigente' and v.es_prueba = coalesce(p_es_prueba,false) and e.tel is not null and v.tel_normalizado = e.tel
  )
  select h.id, h.dato from hits h, entrada e
   where not exists (
     select 1 from sgc.personal_obra_veto_excepciones x
      where x.veto_id = h.id
        and ((x.doc_normalizado is not null and x.doc_normalizado = e.doc)
          or (x.nombre_norm is not null and x.nombre_norm = e.nk)
          or (x.personal_obra_id is not null and x.personal_obra_id = p_personal_obra_id)));
$$;
revoke all on function sgc.veto_coincidencias(text,text,text,text,text,boolean,uuid) from public, anon, authenticated;
grant execute on function sgc.veto_coincidencias(text,text,text,text,text,boolean,uuid) to service_role;

-- ───────────── 5. Trigger de bloqueo ─────────────
create or replace function sgc.tg_personal_obra_veto() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_chequear boolean := false; v_veto uuid; v_datos text;
begin
  if new.eliminado_at is not null then return new; end if;   -- registros en papelera no cuentan
  if tg_op = 'INSERT' then
    v_chequear := true;
  else
    -- cambia un dato identificador, o se reactiva (estado -> activo / activo_en_obra -> true / sale de la papelera)
    v_chequear := sgc.doc_normalizado(new.tipo_documento, new.documento_numero)
                    is distinct from sgc.doc_normalizado(old.tipo_documento, old.documento_numero)
               or new.nombre is distinct from old.nombre or new.apellido is distinct from old.apellido
               or new.telefono is distinct from old.telefono
               or (new.estado = 'activo' and old.estado is distinct from 'activo')
               or (new.activo_en_obra and not old.activo_en_obra)
               or old.eliminado_at is not null;
  end if;
  if not v_chequear then return new; end if;
  select c.veto_id, string_agg(distinct c.dato, ',' order by c.dato) into v_veto, v_datos
    from sgc.veto_coincidencias(new.tipo_documento, new.documento_numero, new.nombre, new.apellido, new.telefono,
                                coalesce(new.es_prueba,false), new.id) c
   group by c.veto_id limit 1;
  if v_veto is not null then
    -- el evento NO se escribe aquí (se revertiría con la excepción): ver cabecera de la migración ED.
    -- detail = QUÉ dato coincidió (nunca el motivo: quien intenta registrar puede no tener permiso de verlo).
    raise exception 'persona_vetada' using errcode = 'P0001', detail = 'coincide:' || v_datos, hint = v_veto::text;
  end if;
  return new;
end $$;

-- ───────────── 6. RPC: crear excepción ─────────────
create or replace function sgc.personal_obra_veto_excepcion_crear(
  p_veto_id uuid, p_motivo text, p_tipo text default 'cedula', p_numero text default null,
  p_nombre text default null, p_apellido text default null, p_personal_obra_id uuid default null) returns uuid
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare v_id uuid; v_doc text := sgc.doc_normalizado(p_tipo, p_numero); v_nk text := sgc._veto_nombre_key(p_nombre, p_apellido);
begin
  if not sgc.veto_puede_operar() then raise exception 'No tienes permiso para decidir sobre vetos.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo,''))) < 10 then
    raise exception 'motivo_corto' using errcode = '22023', detail = 'El motivo debe tener al menos 10 caracteres.';
  end if;
  if not exists (select 1 from sgc.personal_obra_vetos where id = p_veto_id and estado = 'vigente') then
    raise exception 'El veto no existe o ya fue levantado.' using errcode = 'P0002';
  end if;
  if v_doc is null and v_nk is null and p_personal_obra_id is null then
    raise exception 'Falta el documento o el nombre completo de la persona.' using errcode = '22023';
  end if;
  insert into sgc.personal_obra_veto_excepciones (veto_id, personal_obra_id, doc_normalizado, nombre_norm, motivo, creado_por)
  values (p_veto_id, p_personal_obra_id, v_doc, v_nk, btrim(p_motivo), auth.uid()) returning id into v_id;
  return v_id;
end $$;
revoke all on function sgc.personal_obra_veto_excepcion_crear(uuid,text,text,text,text,text,uuid) from public, anon;
grant execute on function sgc.personal_obra_veto_excepcion_crear(uuid,text,text,text,text,text,uuid) to authenticated, service_role;

-- ───────────── 7. RPC consultar (preventiva) con coincide_por / bloquea ─────────────
-- Se elimina la firma vieja (5 args) para no dejar un overload ambiguo; los clientes llaman con argumentos nombrados.
drop function if exists sgc.personal_obra_veto_consultar(text,text,text,text,text);
create or replace function sgc.personal_obra_veto_consultar(
  p_tipo text default 'cedula', p_numero text default null, p_nombre text default null, p_apellido text default null,
  p_contexto text default 'consulta', p_telefono text default null, p_proyecto_id uuid default null) returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare
  v_prueba boolean := false; v sgc.personal_obra_vetos%rowtype; v_quien text; v_pos jsonb := '[]'::jsonb;
  v_por text[]; v_coinc jsonb; v_exacto uuid;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if p_proyecto_id is not null then select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id; end if;
  select coalesce(array_agg(distinct c.dato order by c.dato), '{}'),
         coalesce(jsonb_agg(distinct jsonb_build_object('veto_id', x.id, 'nombre', btrim(x.nombre || ' ' || coalesce(x.apellido,'')),
                  'categoria', x.categoria, 'dato', c.dato)), '[]'::jsonb),
         (array_agg(c.veto_id order by case c.dato when 'documento' then 0 when 'documento_digitos' then 1 else 2 end))[1]
    into v_por, v_coinc, v_exacto
    from sgc.veto_coincidencias(p_tipo, p_numero, p_nombre, p_apellido, p_telefono, coalesce(v_prueba,false), null) c
    join sgc.personal_obra_vetos x on x.id = c.veto_id;
  if coalesce(array_length(v_por,1),0) = 0 then
    return jsonb_build_object('vetado', false, 'veto', null, 'posible_coincidencia', '[]'::jsonb, 'bloquea', false, 'coincide_por', '[]'::jsonb, 'coincidencias', '[]'::jsonb);
  end if;
  -- motivo solo cuando coincide el documento (como antes); por nombre/teléfono se informa QUÉ coincide, sin motivo.
  if 'documento' = any(v_por) or 'documento_digitos' = any(v_por) then
    select * into v from sgc.personal_obra_vetos where id = v_exacto;
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle) values (v.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto', p_contexto));
    select u.nombre into v_quien from sgc.usuarios u where u.id = v.vetado_por;
    return jsonb_build_object('vetado', true, 'posible_coincidencia', '[]'::jsonb, 'bloquea', true, 'coincide_por', to_jsonb(v_por),
      'coincidencias', v_coinc, 'veto', jsonb_build_object(
        'id', v.id, 'nombre', btrim(v.nombre || ' ' || coalesce(v.apellido,'')), 'categoria', v.categoria, 'motivo', v.motivo,
        'vetado_por', v.vetado_por, 'vetado_por_nombre', v_quien, 'vetado_at', v.vetado_at));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('veto_id', (e->>'veto_id')::uuid, 'nombre', e->>'nombre', 'categoria', e->>'categoria', 'tiene_documento', true)), '[]'::jsonb)
    into v_pos from jsonb_array_elements(v_coinc) e;
  return jsonb_build_object('vetado', false, 'veto', null, 'posible_coincidencia', v_pos, 'bloquea', true, 'coincide_por', to_jsonb(v_por), 'coincidencias', v_coinc);
end $$;
revoke all on function sgc.personal_obra_veto_consultar(text,text,text,text,text,text,uuid) from public, anon;
grant execute on function sgc.personal_obra_veto_consultar(text,text,text,text,text,text,uuid) to authenticated, service_role;

-- ───────────── 8. RPC consultar_lote: también por nombre / teléfono ─────────────
create or replace function sgc.personal_obra_veto_consultar_lote(p_rows jsonb, p_proyecto_id uuid default null) returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare v_prueba boolean := false; v_res jsonb;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows debe ser un arreglo' using errcode = '22023'; end if;
  if p_proyecto_id is not null then select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id; end if;
  with hits as (
    select coalesce(x->>'documento_numero', btrim(coalesce(x->>'nombre','') || ' ' || coalesce(x->>'apellido',''))) as documento,
           v.id, btrim(v.nombre || ' ' || coalesce(v.apellido,'')) as nombre, v.categoria, v.motivo,
           string_agg(distinct c.dato, ',' order by c.dato) as coincide_por
      from jsonb_array_elements(p_rows) x
      cross join lateral sgc.veto_coincidencias(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero', x->>'nombre', x->>'apellido', x->>'telefono', coalesce(v_prueba,false), null) c
      join sgc.personal_obra_vetos v on v.id = c.veto_id
     group by 1, v.id, v.nombre, v.apellido, v.categoria, v.motivo
  ), ev as (
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle, proyecto_id)
    select h.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto','import_preview'), p_proyecto_id from hits h returning 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('documento', h.documento, 'veto_id', h.id, 'nombre', h.nombre, 'categoria', h.categoria,
                                                'motivo', h.motivo, 'coincide_por', string_to_array(h.coincide_por, ','))), '[]'::jsonb)
    into v_res from hits h;
  return v_res;
end $$;

-- ───────────── 9. Listado: expone es_prueba (para el estado vacío honesto y el chip «Ver prueba») ─────────────
create or replace function sgc.personal_obra_vetos_listar(p_estado text default 'vigente', p_proyecto_id uuid default null, p_buscar text default null) returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(row order by (row->>'vetado_at') desc) from (
      select jsonb_build_object(
        'id', v.id, 'nombre', btrim(v.nombre || ' ' || coalesce(v.apellido,'')), 'documento', v.documento_numero,
        'categoria', v.categoria, 'motivo', v.motivo, 'estado', v.estado, 'vetado_at', v.vetado_at, 'es_prueba', v.es_prueba,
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
