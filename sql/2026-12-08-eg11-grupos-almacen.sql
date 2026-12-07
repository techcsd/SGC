-- EG7 (opción B) — Grupos de almacenes: varios almacenes de Odoo que operan juntos (p. ej. el «Almacén Central» = WH + ALMA + RM)
-- se ven como UNO (stock total) o por separado (desglose por almacén). Vive solo en SGC: no cambia nada en Odoo ni en el stock de
-- cada almacén (cada uno sigue siendo su propia bodega, vinculada a su almacén de Odoo). Aditiva.
-- Reversa: sql/_reversa/2026-12-08-eg11-grupos-almacen.sql.

create table if not exists sgc.bodega_grupos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (btrim(nombre) <> ''),
  descripcion text,
  activo boolean not null default true,
  creado_por uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_bodega_grupos_nombre on sgc.bodega_grupos (lower(btrim(nombre))) where activo;

create table if not exists sgc.bodega_grupo_miembros (
  grupo_id uuid not null references sgc.bodega_grupos(id) on delete cascade,
  bodega_id uuid not null references sgc.bodegas(id) on delete cascade,
  primary key (grupo_id, bodega_id)
);
-- Un almacén pertenece a un solo grupo (si no, el total se contaría dos veces).
create unique index if not exists uq_bodega_grupo_miembro_unico on sgc.bodega_grupo_miembros (bodega_id);
create index if not exists idx_bodega_grupo_miembros_grupo on sgc.bodega_grupo_miembros (grupo_id);

alter table sgc.bodega_grupos enable row level security;
alter table sgc.bodega_grupo_miembros enable row level security;
drop policy if exists bodega_grupos_sel on sgc.bodega_grupos;
create policy bodega_grupos_sel on sgc.bodega_grupos for select to authenticated using (sgc.is_admin() or sgc.tiene_modulo('inventario'));
drop policy if exists bodega_grupo_miembros_sel on sgc.bodega_grupo_miembros;
create policy bodega_grupo_miembros_sel on sgc.bodega_grupo_miembros for select to authenticated using (sgc.is_admin() or sgc.tiene_modulo('inventario'));
grant select on sgc.bodega_grupos, sgc.bodega_grupo_miembros to authenticated;
grant all on sgc.bodega_grupos, sgc.bodega_grupo_miembros to service_role;

-- Crear / editar un grupo y sus almacenes (solo admin). p_id null = crear.
create or replace function sgc.bodega_grupo_guardar(p_id uuid, p_nombre text, p_descripcion text, p_bodegas uuid[])
returns uuid language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $$
declare v_id uuid := p_id; v_choque text;
begin
  if not sgc.is_admin() then raise exception 'Solo un administrador puede gestionar grupos de almacenes.' using errcode = '42501'; end if;
  if btrim(coalesce(p_nombre, '')) = '' then raise exception 'El nombre del grupo es obligatorio.' using errcode = '22023'; end if;
  if v_id is null then
    insert into sgc.bodega_grupos (nombre, descripcion, creado_por) values (btrim(p_nombre), nullif(btrim(coalesce(p_descripcion, '')), ''), auth.uid()) returning id into v_id;
  else
    update sgc.bodega_grupos set nombre = btrim(p_nombre), descripcion = nullif(btrim(coalesce(p_descripcion, '')), '') where id = v_id;
    if not found then raise exception 'Grupo no encontrado.' using errcode = '22023'; end if;
  end if;
  -- ¿algún almacén ya está en OTRO grupo?
  select string_agg(b.nombre, ', ') into v_choque
    from sgc.bodega_grupo_miembros m join sgc.bodegas b on b.id = m.bodega_id
   where m.bodega_id = any (coalesce(p_bodegas, '{}')) and m.grupo_id <> v_id;
  if v_choque is not null then raise exception 'Ya están en otro grupo: %.', v_choque using errcode = '23505'; end if;
  delete from sgc.bodega_grupo_miembros where grupo_id = v_id and bodega_id <> all (coalesce(p_bodegas, '{}'));
  insert into sgc.bodega_grupo_miembros (grupo_id, bodega_id)
    select v_id, b from unnest(coalesce(p_bodegas, '{}')) b where exists (select 1 from sgc.bodegas x where x.id = b)
  on conflict do nothing;
  return v_id;
end $$;

create or replace function sgc.bodega_grupo_archivar(p_id uuid)
returns void language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $$
begin
  if not sgc.is_admin() then raise exception 'Solo un administrador puede gestionar grupos de almacenes.' using errcode = '42501'; end if;
  update sgc.bodega_grupos set activo = false where id = p_id;
  delete from sgc.bodega_grupo_miembros where grupo_id = p_id;
end $$;

-- Stock del grupo: total por artículo y desglose por almacén (solo artículos con existencia en alguno).
create or replace function sgc.bodega_grupo_stock(p_grupo uuid)
returns jsonb language plpgsql stable security definer set search_path to 'sgc', 'pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('inventario')) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'bodegas', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.nombre, 'codigo', b.codigo_odoo) order by b.nombre)
                           from sgc.bodega_grupo_miembros m join sgc.bodegas b on b.id = m.bodega_id where m.grupo_id = p_grupo), '[]'::jsonb),
    'filas', coalesce((
      select jsonb_agg(f order by f->>'nombre') from (
        select jsonb_build_object('articulo_id', a.id, 'codigo', a.codigo, 'nombre', a.nombre, 'total', sum(s.cantidad),
                 'por_bodega', jsonb_object_agg(s.bodega_id::text, s.cantidad)) f
          from sgc.stock_por_bodega s
          join sgc.bodega_grupo_miembros m on m.bodega_id = s.bodega_id and m.grupo_id = p_grupo
          join sgc.articulos a on a.id = s.articulo_id
         where s.cantidad > 0 and a.activo
         group by a.id, a.codigo, a.nombre) x), '[]'::jsonb));
end $$;

revoke all on function sgc.bodega_grupo_guardar(uuid, text, text, uuid[]) from public, anon;
revoke all on function sgc.bodega_grupo_archivar(uuid) from public, anon;
revoke all on function sgc.bodega_grupo_stock(uuid) from public, anon;
grant execute on function sgc.bodega_grupo_guardar(uuid, text, text, uuid[]) to authenticated;
grant execute on function sgc.bodega_grupo_archivar(uuid) to authenticated;
grant execute on function sgc.bodega_grupo_stock(uuid) to authenticated;

-- Grupo inicial «Almacén Central» = Almacén principal (WH) + Almacén Las Américas (ALMA) + Reparaciones/Mantenimiento (RM).
-- Solo si los tres existen; editable desde la pantalla.
do $seed$
declare v_g uuid; v_n int;
begin
  select count(*) into v_n from sgc.bodegas where codigo_odoo in ('WH', 'ALMA', 'RM') and activo;
  if v_n = 3 and not exists (select 1 from sgc.bodega_grupos where lower(nombre) = 'almacén central') then
    insert into sgc.bodega_grupos (nombre, descripcion) values ('Almacén Central', 'Almacén principal + Las Américas + Reparaciones/Mantenimiento') returning id into v_g;
    insert into sgc.bodega_grupo_miembros (grupo_id, bodega_id) select v_g, id from sgc.bodegas where codigo_odoo in ('WH', 'ALMA', 'RM') and activo
    on conflict do nothing;
  end if;
end $seed$;
