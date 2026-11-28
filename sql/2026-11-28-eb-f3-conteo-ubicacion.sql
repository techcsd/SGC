-- 2026-11-28 -- PROMPT-158 F3 (EB-09): conteo fisico POR UBICACION de un almacen.
-- Problema que resuelve: conteo_fisico_aplicar rebasaba el stock del ALMACEN completo con lo contado, asi que contar una sola
-- sub-ubicacion habria movido el stock de todo el almacen. Ahora un conteo con ubicacion_id:
--   * toma el teorico de stock_por_ubicacion (proyeccion de Odoo) en vez del total del almacen,
--   * al aplicar ajusta el stock local del almacen SOLO por la diferencia (contado - stock actual de esa ubicacion),
--   * la edge odoo-sync publica el ajuste en ESA ubicacion de Odoo (ajustarArticulo a objetivo absoluto).
-- Un almacen con >1 ubicaciones activas EXIGE elegir cual contar (un conteo del almacen completo ya no es valido). Sin subdivisiones,
-- nada cambia (ubicacion_id NULL = comportamiento de hoy). Aditiva: columna NULL + funciones reemplazadas. Sin DROP de tablas/columnas.
-- Reversa: sql/_reversa/2026-11-28-eb-f3-conteo-ubicacion.reversa.sql
begin;
set local lock_timeout = '3s';

alter table sgc.conteos_inventario
  add column if not exists ubicacion_id uuid references sgc.bodega_ubicaciones(id) on delete set null;
comment on column sgc.conteos_inventario.ubicacion_id is 'EB-09: ubicacion (sub-almacen de Odoo) contada. NULL = el almacen completo (solo valido si no tiene subdivisiones).';
create index if not exists conteos_inventario_ubicacion_idx on sgc.conteos_inventario (ubicacion_id) where ubicacion_id is not null;

create or replace function sgc.conteos_validar_ubicacion()
returns trigger language plpgsql set search_path = sgc, pg_temp as $fn$
begin
  if new.ubicacion_id is not null and (tg_op = 'INSERT' or new.ubicacion_id is distinct from old.ubicacion_id or new.bodega_id is distinct from old.bodega_id) then
    if not exists (select 1 from sgc.bodega_ubicaciones u where u.id = new.ubicacion_id and u.bodega_id = new.bodega_id and u.activa) then
      raise exception 'La ubicacion del conteo no pertenece al almacen o esta inactiva.' using errcode = '23514';
    end if;
  end if;
  return new;
end $fn$;
drop trigger if exists conteos_validar_ubicacion on sgc.conteos_inventario;
create trigger conteos_validar_ubicacion before insert or update of ubicacion_id, bodega_id on sgc.conteos_inventario
  for each row execute function sgc.conteos_validar_ubicacion();

-- ── abrir: nueva firma con p_ubicacion_id (la vieja de 2 args se elimina para no dejar un overload ambiguo) ──
create or replace function sgc.conteo_fisico_abrir(p_bodega_id uuid, p_ciego boolean default false, p_ubicacion_id uuid default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $fn$
declare v_id uuid; v_existente uuid; v_n int;
begin
  if not sgc.puede_operar_conteo() then
    raise exception 'No tienes permiso para hacer conteos de inventario' using errcode = '42501';
  end if;
  if p_bodega_id is null then raise exception 'Bodega requerida' using errcode = 'AT400'; end if;

  select count(*) into v_n from sgc.bodega_ubicaciones where bodega_id = p_bodega_id and activa;
  if p_ubicacion_id is null and v_n > 1 then
    raise exception 'Este almacén tiene varias ubicaciones: elige cuál contar.' using errcode = 'AT400';
  end if;
  if p_ubicacion_id is not null and not exists (select 1 from sgc.bodega_ubicaciones where id = p_ubicacion_id and bodega_id = p_bodega_id and activa) then
    raise exception 'La ubicación no pertenece a este almacén o está inactiva.' using errcode = 'AT400';
  end if;

  -- Reanudable: si ya hay un borrador de esta bodega (y ubicacion), se devuelve (no se duplica).
  select id into v_existente from sgc.conteos_inventario
   where bodega_id = p_bodega_id and ubicacion_id is not distinct from p_ubicacion_id and tipo = 'conteo_fisico' and estado = 'borrador'
   order by created_at desc limit 1;
  if v_existente is not null then return v_existente; end if;

  -- Un conteo 'contado' pendiente de aplicar bloquea abrir otro para esa bodega/ubicacion.
  if exists (select 1 from sgc.conteos_inventario
             where bodega_id = p_bodega_id and ubicacion_id is not distinct from p_ubicacion_id and tipo = 'conteo_fisico' and estado = 'contado') then
    raise exception 'Ya hay un conteo de esta bodega por aplicar. Aplícalo o cancélalo primero.' using errcode = 'AT409';
  end if;

  insert into sgc.conteos_inventario (id, bodega_id, ubicacion_id, tipo, estado, ciego, fecha_conteo, creado_por)
  values (gen_random_uuid(), p_bodega_id, p_ubicacion_id, 'conteo_fisico', 'borrador', coalesce(p_ciego,false),
          (now() at time zone 'America/Santo_Domingo')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $fn$;
drop function if exists sgc.conteo_fisico_abrir(uuid, boolean);
revoke all on function sgc.conteo_fisico_abrir(uuid, boolean, uuid) from public, anon;
grant execute on function sgc.conteo_fisico_abrir(uuid, boolean, uuid) to authenticated, service_role;

-- ── guardar: teorico (cantidad_antes) por ubicacion cuando el conteo la tiene ──
create or replace function sgc.conteo_fisico_guardar(p_conteo_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $fn$
declare v_bodega uuid; v_ubic uuid; v_estado text; v_row jsonb; v_art uuid; v_cant numeric; v_antes numeric;
begin
  if not sgc.puede_operar_conteo() then
    raise exception 'No tienes permiso para hacer conteos de inventario' using errcode = '42501';
  end if;
  select bodega_id, ubicacion_id, estado into v_bodega, v_ubic, v_estado from sgc.conteos_inventario where id = p_conteo_id;
  if v_bodega is null then raise exception 'Conteo no encontrado' using errcode = 'AT404'; end if;
  if v_estado <> 'borrador' then
    raise exception 'Solo un conteo en borrador se puede editar (estado: %)', v_estado using errcode = 'AT409';
  end if;

  delete from sgc.conteo_items where conteo_id = p_conteo_id;
  for v_row in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_art  := nullif(v_row->>'articulo_id','')::uuid;
    v_cant := nullif(v_row->>'cantidad_contada','')::numeric;
    if v_art is null then continue; end if;
    if v_ubic is null then
      v_antes := sgc.apertura_efectiva(v_art, v_bodega) + sgc.stock_movimientos_sigma(v_art, v_bodega);
    else
      select coalesce(s.cantidad, 0) into v_antes from sgc.stock_por_ubicacion s where s.articulo_id = v_art and s.ubicacion_id = v_ubic;
      v_antes := coalesce(v_antes, 0);
    end if;
    insert into sgc.conteo_items (conteo_id, articulo_id, cantidad_antes, cantidad_contada)
    values (p_conteo_id, v_art, v_antes, v_cant);
  end loop;
end $fn$;

-- ── detalle: expone la ubicacion ──
create or replace function sgc.conteo_fisico_detalle(p_conteo_id uuid)
returns jsonb language sql stable security definer set search_path = sgc, pg_temp as $fn$
  select jsonb_build_object(
    'id', c.id, 'bodega_id', c.bodega_id, 'ubicacion_id', c.ubicacion_id, 'estado', c.estado, 'ciego', c.ciego,
    'fecha_conteo', c.fecha_conteo, 'motivo', c.motivo,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'articulo_id', ci.articulo_id, 'nombre', a.nombre, 'codigo', a.codigo,
        'cantidad_antes', ci.cantidad_antes, 'cantidad_contada', ci.cantidad_contada)
        order by a.nombre)
      from sgc.conteo_items ci join sgc.articulos a on a.id = ci.articulo_id
      where ci.conteo_id = c.id), '[]'::jsonb))
  from sgc.conteos_inventario c
  where c.id = p_conteo_id and sgc.puede_operar_conteo();
$fn$;

-- ── aplicar: con ubicacion, el stock local del almacen se ajusta solo por la diferencia de ESA ubicacion ──
create or replace function sgc.conteo_fisico_aplicar(p_conteo_id uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path = sgc, public as $fn$
declare v_bodega uuid; v_ubic uuid; v_estado text; v_it record; v_n int := 0; v_sigma numeric; v_actual numeric; v_ubic_actual numeric; v_objetivo numeric;
begin
  if not sgc.puede_operar_conteo() then
    raise exception 'No tienes permiso para aplicar conteos' using errcode = '42501';
  end if;
  if coalesce(nullif(trim(p_motivo),''), '') = '' then
    raise exception 'El motivo es obligatorio (queda en la auditoría)' using errcode = 'AT400';
  end if;
  select bodega_id, ubicacion_id, estado into v_bodega, v_ubic, v_estado from sgc.conteos_inventario where id = p_conteo_id;
  if v_bodega is null then raise exception 'Conteo no encontrado' using errcode = 'AT404'; end if;
  if v_estado <> 'contado' then
    raise exception 'Solo un conteo cerrado (contado) se puede aplicar (estado: %)', v_estado using errcode = 'AT409';
  end if;

  for v_it in
    select articulo_id, cantidad_contada from sgc.conteo_items
     where conteo_id = p_conteo_id and cantidad_contada is not null
  loop
    -- Snapshot de la apertura vigente (para deshacer) y rebase: apertura := objetivo - Σ movimientos.
    v_sigma := sgc.stock_movimientos_sigma(v_it.articulo_id, v_bodega);
    update sgc.conteo_items
       set apertura_antes = sgc.apertura_efectiva(v_it.articulo_id, v_bodega)
     where conteo_id = p_conteo_id and articulo_id = v_it.articulo_id;
    if v_ubic is null then
      v_objetivo := v_it.cantidad_contada;                       -- conteo del almacen completo (comportamiento de siempre)
    else
      v_actual := sgc.apertura_efectiva(v_it.articulo_id, v_bodega) + v_sigma;   -- stock actual del almacen en SGC
      select coalesce(s.cantidad, 0) into v_ubic_actual from sgc.stock_por_ubicacion s where s.articulo_id = v_it.articulo_id and s.ubicacion_id = v_ubic;
      v_objetivo := v_actual + (v_it.cantidad_contada - coalesce(v_ubic_actual, 0));  -- solo la diferencia de ESA ubicacion
    end if;
    perform sgc._aplicar_apertura(v_it.articulo_id, v_bodega, v_objetivo - v_sigma,
                                  auth.uid(), coalesce(nullif(trim(p_motivo),''), 'Conteo físico'));
    v_n := v_n + 1;
  end loop;

  update sgc.conteos_inventario
     set estado = 'aplicado', aprobado_por = auth.uid(), aplicado_at = now(),
         motivo = nullif(trim(p_motivo),'')
   where id = p_conteo_id;

  return jsonb_build_object('ok', true, 'ajustados', v_n);
end $fn$;

commit;
