-- EG1 + EG6 — Proveedores de tecnología: ubicación en listas (provincia → municipio → sector),
-- teléfono/WhatsApp/correo propios del proveedor y alta con contacto principal en una sola transacción.
-- Aditiva y re-ejecutable. Reversa: sql/_reversa/2026-12-07-eg1-proveedor-ubicacion-telefono.sql.
-- 'ciudad' (texto) se conserva y se rellena sola «Municipio, Provincia» (compatibilidad con buscador, conector y app).

alter table sgc.tec_proveedores
  add column if not exists provincia_id int references sgc.provincias(id),
  add column if not exists municipio_id int references sgc.municipios(id),
  add column if not exists sector_id    int references sgc.sectores(id),
  add column if not exists telefono     text,
  add column if not exists whatsapp     text,
  add column if not exists correo       text;

-- El buscador (abajo) también lee numero/detalle_texto de las cotizaciones (EG2): se crean aquí también, idempotente.
alter table sgc.tec_cotizaciones add column if not exists numero text, add column if not exists detalle_texto text;

create index if not exists idx_tec_proveedores_provincia on sgc.tec_proveedores (provincia_id);
create index if not exists idx_tec_proveedores_municipio on sgc.tec_proveedores (municipio_id);
create index if not exists idx_tec_proveedores_sector    on sgc.tec_proveedores (sector_id);

-- ciudad = «Municipio, Provincia» cuando llegan ids (el texto sigue siendo editable si no hay ids).
create or replace function sgc.tec_prov_ciudad_desde_ids()
returns trigger language plpgsql set search_path = sgc, public as $$
declare v_mun text; v_prov text;
begin
  if new.municipio_id is not null then
    select m.nombre, p.nombre into v_mun, v_prov
    from sgc.municipios m join sgc.provincias p on p.id = m.provincia_id where m.id = new.municipio_id;
    if new.provincia_id is null then
      select m.provincia_id into new.provincia_id from sgc.municipios m where m.id = new.municipio_id;
    end if;
    new.ciudad := concat_ws(', ', v_mun, v_prov);
  elsif new.provincia_id is not null then
    select p.nombre into v_prov from sgc.provincias p where p.id = new.provincia_id;
    new.ciudad := v_prov;
  end if;
  return new;
end $$;
drop trigger if exists trg_tec_prov_ciudad on sgc.tec_proveedores;
create trigger trg_tec_prov_ciudad before insert or update of provincia_id, municipio_id on sgc.tec_proveedores
  for each row execute function sgc.tec_prov_ciudad_desde_ids();

-- Backfill: «Municipio, Provincia» → ids, solo si hay UN candidato claro. Lo demás queda como texto.
with cand as (
  select pr.id as prov_id, m.id as mun_id, m.provincia_id as pv_id
  from sgc.tec_proveedores pr
  join sgc.municipios m
    on lower(extensions.unaccent(btrim(m.nombre))) = lower(extensions.unaccent(btrim(split_part(pr.ciudad, ',', 1))))
  left join sgc.provincias pv on pv.id = m.provincia_id
  where pr.ciudad is not null and pr.municipio_id is null
    and (btrim(split_part(pr.ciudad, ',', 2)) = ''
         or lower(extensions.unaccent(pv.nombre)) = lower(extensions.unaccent(btrim(split_part(pr.ciudad, ',', 2)))))
), unico as (
  select prov_id, min(mun_id) as mun_id, min(pv_id) as pv_id from cand group by prov_id having count(*) = 1
)
update sgc.tec_proveedores t set municipio_id = u.mun_id, provincia_id = u.pv_id
from unico u where t.id = u.prov_id;

-- Alta con contacto principal (nombre + teléfono) en una sola transacción. SECURITY INVOKER: la RLS
-- de tec_proveedores / tec_proveedor_contactos (puede_operar_submodulo) sigue mandando.
create or replace function sgc.tec_proveedor_crear(
  p_datos jsonb,
  p_contacto_nombre text default null,
  p_contacto_telefono text default null,
  p_contacto_whatsapp text default null,
  p_contacto_correo text default null
) returns uuid
language plpgsql security invoker set search_path = sgc, public as $$
declare v_id uuid;
begin
  if nullif(btrim(coalesce(p_datos->>'nombre', '')), '') is null then
    raise exception 'El nombre del proveedor es obligatorio.' using errcode = '22023';
  end if;
  insert into sgc.tec_proveedores (
    nombre, nombre_comercial, rnc, categoria_id, servicio, etiquetas, direccion, ciudad,
    provincia_id, municipio_id, sector_id, telefono, whatsapp, correo, web, notas, estado, valoracion, creado_por)
  values (
    btrim(p_datos->>'nombre'), nullif(btrim(p_datos->>'nombre_comercial'), ''), nullif(btrim(p_datos->>'rnc'), ''),
    nullif(p_datos->>'categoria_id', '')::uuid, nullif(btrim(p_datos->>'servicio'), ''),
    coalesce(array(select jsonb_array_elements_text(coalesce(p_datos->'etiquetas', '[]'::jsonb))), '{}'),
    nullif(btrim(p_datos->>'direccion'), ''), nullif(btrim(p_datos->>'ciudad'), ''),
    nullif(p_datos->>'provincia_id', '')::int, nullif(p_datos->>'municipio_id', '')::int, nullif(p_datos->>'sector_id', '')::int,
    nullif(btrim(p_datos->>'telefono'), ''), nullif(btrim(p_datos->>'whatsapp'), ''), nullif(btrim(p_datos->>'correo'), ''),
    nullif(btrim(p_datos->>'web'), ''), nullif(btrim(p_datos->>'notas'), ''),
    coalesce(nullif(p_datos->>'estado', ''), 'activo'), nullif(p_datos->>'valoracion', '')::smallint, auth.uid())
  returning id into v_id;

  if nullif(btrim(coalesce(p_contacto_nombre, '')), '') is not null then
    insert into sgc.tec_proveedor_contactos (proveedor_id, nombre, telefono, whatsapp, correo, principal)
    values (v_id, btrim(p_contacto_nombre), nullif(btrim(p_contacto_telefono), ''), nullif(btrim(p_contacto_whatsapp), ''),
            nullif(btrim(p_contacto_correo), ''), true);
  end if;
  return v_id;
end $$;
revoke all on function sgc.tec_proveedor_crear(jsonb, text, text, text, text) from public, anon;
grant execute on function sgc.tec_proveedor_crear(jsonb, text, text, text, text) to authenticated, service_role;

-- Buscador (conector/Compa/web): ahora también busca por teléfono/correo del proveedor y, si no hay
-- contacto principal, devuelve el teléfono/WhatsApp/correo del proveedor en las columnas contacto_*.
create or replace function sgc.buscar_tec_proveedores(p_q text default null, p_incluir_inactivos boolean default false)
returns table (
  id uuid,
  nombre text,
  nombre_comercial text,
  categoria text,
  servicio text,
  estado text,
  valoracion smallint,
  etiquetas text[],
  contacto_nombre text,
  contacto_telefono text,
  contacto_whatsapp text,
  contacto_correo text,
  coincidencia text,
  puntaje int
)
language plpgsql stable security definer set search_path = sgc, public
as $$
declare
  v_tokens text[];
  v_q text := sgc.tec_norm_busqueda(btrim(coalesce(p_q, '')));
begin
  if not sgc.puede_ver_submodulo('tecnologia.proveedores') then
    raise exception 'No autorizado para ver proveedores de tecnología.' using errcode = '42501';
  end if;

  -- tokens ≥2 letras; plural simple: quita la 's' final en palabras largas
  select coalesce(array_agg(case when length(x) > 3 and x like '%s' then left(x, length(x) - 1) else x end), '{}')
    into v_tokens
  from unnest(regexp_split_to_array(v_q, '\s+')) as x
  where length(x) >= 2;

  return query
  with base as (
    select
      p.*,
      c.nombre as cat_nombre,
      sgc.tec_norm_busqueda(concat_ws(' ', p.nombre, p.nombre_comercial)) as h_nombre,
      sgc.tec_norm_busqueda(concat_ws(' ', c.nombre, p.servicio, array_to_string(p.etiquetas, ' '))) as h_servicio,
      sgc.tec_norm_busqueda(concat_ws(' ', p.rnc, p.notas, p.ciudad, p.direccion, p.web, p.telefono, p.whatsapp, p.correo)) as h_datos,
      sgc.tec_norm_busqueda(coalesce((
        select string_agg(concat_ws(' ', k.nombre, k.cargo, k.correo, k.telefono, k.whatsapp), ' ')
        from sgc.tec_proveedor_contactos k where k.proveedor_id = p.id), '')) as h_contactos,
      sgc.tec_norm_busqueda(coalesce((
        select string_agg(concat_ws(' ', t.titulo, t.descripcion), ' ')
        from sgc.tec_proveedor_trabajos t where t.proveedor_id = p.id), '')) as h_trabajos,
      sgc.tec_norm_busqueda(coalesce((
        select string_agg(concat_ws(' ', f.numero, f.notas), ' ')
        from sgc.tec_proveedor_facturas f where f.proveedor_id = p.id), '')) as h_facturas,
      sgc.tec_norm_busqueda(coalesce((
        select string_agg(concat_ws(' ', q.titulo, q.notas, q.numero, q.detalle_texto), ' ')
        from sgc.tec_cotizaciones q where q.proveedor_id = p.id), '')) as h_cotizaciones
    from sgc.tec_proveedores p
    left join sgc.tec_proveedor_categorias c on c.id = p.categoria_id
    where (p_incluir_inactivos or p.estado = 'activo')
  ),
  scored as (
    select
      b.*,
      -- cada token debe aparecer en ALGÚN campo; el puntaje premia nombre/servicio
      (select bool_and(
          strpos(b.h_nombre || ' ' || b.h_servicio || ' ' || b.h_datos || ' ' || b.h_contactos || ' ' ||
                 b.h_trabajos || ' ' || b.h_facturas || ' ' || b.h_cotizaciones, tk) > 0)
         from unnest(v_tokens) tk) as ok,
      (select coalesce(sum(
          (case when strpos(b.h_nombre, tk) > 0 then 10 else 0 end) +
          (case when strpos(b.h_servicio, tk) > 0 then 6 else 0 end) +
          (case when strpos(b.h_contactos, tk) > 0 then 4 else 0 end) +
          (case when strpos(b.h_trabajos, tk) > 0 then 3 else 0 end) +
          (case when strpos(b.h_cotizaciones, tk) > 0 then 2 else 0 end) +
          (case when strpos(b.h_datos || ' ' || b.h_facturas, tk) > 0 then 1 else 0 end)), 0)
         from unnest(v_tokens) tk) as pts
    from base b
  )
  select
    s.id::uuid,
    s.nombre::text,
    s.nombre_comercial::text,
    s.cat_nombre::text,
    s.servicio::text,
    s.estado::text,
    s.valoracion::smallint,
    s.etiquetas::text[],
    pc.nombre::text, coalesce(pc.telefono, s.telefono)::text, coalesce(pc.whatsapp, s.whatsapp)::text, coalesce(pc.correo, s.correo)::text,
    (case
      when cardinality(v_tokens) = 0 then null
      when (select bool_and(strpos(s.h_nombre, tk) > 0) from unnest(v_tokens) tk) then 'nombre'
      when (select bool_and(strpos(s.h_servicio, tk) > 0) from unnest(v_tokens) tk) then 'servicio'
      when (select bool_and(strpos(s.h_contactos, tk) > 0) from unnest(v_tokens) tk) then 'contacto'
      when (select bool_and(strpos(s.h_trabajos, tk) > 0) from unnest(v_tokens) tk) then 'trabajo'
      when (select bool_and(strpos(s.h_cotizaciones, tk) > 0) from unnest(v_tokens) tk) then 'cotizacion'
      else 'varios'
    end)::text,
    s.pts::int
  from scored s
  left join lateral (
    select k.nombre, k.telefono, k.whatsapp, k.correo
    from sgc.tec_proveedor_contactos k
    where k.proveedor_id = s.id
    order by k.principal desc, k.created_at
    limit 1
  ) pc on true
  where (cardinality(v_tokens) = 0 or coalesce(s.ok, false))
  order by s.pts desc, s.nombre_normalizado
  limit 200;
end;
$$;
grant execute on function sgc.buscar_tec_proveedores(text, boolean) to authenticated, service_role;

-- Detalle para conector/Compa: incluye teléfono, correo y ubicación estructurada.
create or replace function sgc.tec_proveedor_detalle_asistente(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = sgc, public
as $$
declare v jsonb;
begin
  if not sgc.puede_ver_submodulo('tecnologia.proveedores') then
    raise exception 'No autorizado para ver proveedores de tecnología.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', p.id, 'nombre', p.nombre, 'nombre_comercial', p.nombre_comercial, 'rnc', p.rnc,
    'categoria', c.nombre, 'servicio', p.servicio, 'etiquetas', p.etiquetas,
    'direccion', p.direccion, 'ciudad', p.ciudad, 'telefono', p.telefono, 'whatsapp', p.whatsapp, 'correo', p.correo,
    'provincia', pv.nombre, 'municipio', mu.nombre, 'sector', se.nombre, 'web', p.web, 'notas', p.notas,
    'estado', p.estado, 'valoracion', p.valoracion,
    'contactos', coalesce((select jsonb_agg(jsonb_build_object(
        'nombre', k.nombre, 'cargo', k.cargo, 'telefono', k.telefono, 'whatsapp', k.whatsapp,
        'correo', k.correo, 'principal', k.principal) order by k.principal desc, k.created_at)
      from sgc.tec_proveedor_contactos k where k.proveedor_id = p.id), '[]'::jsonb),
    'trabajos', coalesce((select jsonb_agg(jsonb_build_object(
        'fecha', t.fecha, 'titulo', t.titulo, 'descripcion', t.descripcion, 'costo', t.costo,
        'moneda', t.moneda, 'estado', t.estado) order by t.fecha desc nulls last)
      from (select * from sgc.tec_proveedor_trabajos x where x.proveedor_id = p.id
            order by x.fecha desc nulls last limit 20) t), '[]'::jsonb),
    'facturas', coalesce((select jsonb_agg(jsonb_build_object(
        'numero', f.numero, 'fecha', f.fecha, 'monto', f.monto, 'itbis', f.itbis,
        'moneda', f.moneda, 'estado', f.estado) order by f.fecha desc nulls last)
      from (select * from sgc.tec_proveedor_facturas y where y.proveedor_id = p.id
            order by y.fecha desc nulls last limit 20) f), '[]'::jsonb),
    'cotizaciones', coalesce((select jsonb_agg(jsonb_build_object(
        'titulo', q.titulo, 'fecha', q.fecha, 'total', q.total, 'moneda', q.moneda, 'estado', q.estado)
        order by q.created_at desc)
      from (select * from sgc.tec_cotizaciones z where z.proveedor_id = p.id
            order by z.created_at desc limit 20) q), '[]'::jsonb)
  ) into v
  from sgc.tec_proveedores p
  left join sgc.tec_proveedor_categorias c on c.id = p.categoria_id
  left join sgc.provincias pv on pv.id = p.provincia_id
  left join sgc.municipios mu on mu.id = p.municipio_id
  left join sgc.sectores se on se.id = p.sector_id
  where p.id = p_id;
  return v;  -- null si no existe
end;
$$;
grant execute on function sgc.tec_proveedor_detalle_asistente(uuid) to authenticated, service_role;
