-- EG2 + EG3 — Cotizaciones de tecnología: texto leído por la IA guardado, número/vigencia/condiciones,
-- proveedor vinculado por id (selector) y emparejado solo por nombre normalizado.
-- Aditiva y compatible hacia atrás (los parámetros nuevos tienen default; la app 2.79 sigue funcionando).
-- Reversa: sql/_reversa/2026-12-07-eg2-cotizacion-detalle-proveedor.sql.

alter table sgc.tec_cotizaciones
  add column if not exists detalle_texto text,
  add column if not exists numero        text,
  add column if not exists vigencia      text,
  add column if not exists condiciones   text;

-- Proveedor de tecnología por nombre normalizado: devuelve el id SOLO si hay exactamente un candidato.
create or replace function sgc.tec_proveedor_id_por_nombre(p_nombre text)
returns uuid
language sql stable security definer set search_path = sgc, public
as $$
  select case when count(*) = 1 then (array_agg(id))[1] end
  from sgc.tec_proveedores
  where nombre_normalizado <> ''
    and nombre_normalizado = sgc.tec_normalizar_proveedor(coalesce(p_nombre, ''))
    and not es_prueba;
$$;
revoke all on function sgc.tec_proveedor_id_por_nombre(text) from public, anon;
grant execute on function sgc.tec_proveedor_id_por_nombre(text) to authenticated, service_role;

-- Toda cotización que nace con texto de proveedor y sin id se empareja sola si hay UN proveedor con ese nombre
-- (cubre cotizacion_crear, la adjunta de una compra y cualquier ruta futura).
create or replace function sgc.tec_cot_enlazar_proveedor()
returns trigger language plpgsql set search_path = sgc, public as $$
begin
  if new.proveedor_id is null and nullif(btrim(coalesce(new.proveedor, '')), '') is not null then
    new.proveedor_id := sgc.tec_proveedor_id_por_nombre(new.proveedor);
  end if;
  return new;
end $$;
drop trigger if exists trg_tec_cot_enlazar_proveedor on sgc.tec_cotizaciones;
create trigger trg_tec_cot_enlazar_proveedor before insert on sgc.tec_cotizaciones
  for each row execute function sgc.tec_cot_enlazar_proveedor();

-- Backfill: cotizaciones viejas con proveedor en texto y sin vínculo → vincular si hay un solo proveedor igual.
update sgc.tec_cotizaciones c
   set proveedor_id = sgc.tec_proveedor_id_por_nombre(c.proveedor)
 where c.proveedor_id is null
   and nullif(btrim(coalesce(c.proveedor, '')), '') is not null
   and sgc.tec_proveedor_id_por_nombre(c.proveedor) is not null;

-- ── cotizacion_crear: + proveedor_id, detalle_texto, número, vigencia, condiciones ───────────────
-- (se reemplaza la firma vieja: dos firmas con los mismos parámetros nombrados darían PGRST203)
drop function if exists sgc.cotizacion_crear(text, text, date, text, numeric, numeric, numeric, text, text, jsonb, numeric, text);
create or replace function sgc.cotizacion_crear(
  p_titulo text,
  p_proveedor text default null,
  p_fecha date default null,
  p_moneda text default 'DOP',
  p_subtotal numeric default null,
  p_itbis numeric default null,
  p_total numeric default null,
  p_archivo_path text default null,
  p_archivo_nombre text default null,
  p_lectura jsonb default null,
  p_lectura_costo_usd numeric default null,
  p_notas text default null,
  p_proveedor_id uuid default null,
  p_detalle_texto text default null,
  p_numero text default null,
  p_vigencia text default null,
  p_condiciones text default null
) returns uuid
language plpgsql security definer set search_path = sgc, public
as $$
declare
  v_id uuid;
  v_pid uuid := p_proveedor_id;
  v_prov text := nullif(trim(p_proveedor), '');
begin
  if not sgc.puede_operar_submodulo('tecnologia.cotizaciones') then
    raise exception 'No autorizado para registrar cotizaciones.' using errcode = '42501';
  end if;
  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'El título es obligatorio.' using errcode = '22023';
  end if;
  if v_pid is not null then
    select coalesce(v_prov, nombre) into v_prov from sgc.tec_proveedores where id = v_pid;
    if not found then raise exception 'Proveedor no encontrado.' using errcode = '22023'; end if;
  elsif v_prov is not null then
    v_pid := sgc.tec_proveedor_id_por_nombre(v_prov);
  end if;

  insert into sgc.tec_cotizaciones
    (titulo, proveedor, proveedor_id, fecha, moneda, subtotal, itbis, total, archivo_path, archivo_nombre,
     lectura, lectura_costo_usd, notas, detalle_texto, numero, vigencia, condiciones, creado_por)
  values
    (trim(p_titulo), v_prov, v_pid, p_fecha, coalesce(nullif(p_moneda, ''), 'DOP'),
     p_subtotal, p_itbis, p_total, p_archivo_path, p_archivo_nombre,
     p_lectura, p_lectura_costo_usd, nullif(trim(p_notas), ''), nullif(trim(p_detalle_texto), ''),
     nullif(trim(p_numero), ''), nullif(trim(p_vigencia), ''), nullif(trim(p_condiciones), ''), auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;
grant execute on function sgc.cotizacion_crear(text, text, date, text, numeric, numeric, numeric, text, text, jsonb, numeric, text, uuid, text, text, text, text) to authenticated;

-- ── cotizacion_actualizar: + proveedor_id y los campos nuevos (null = conservar; '' = borrar) ──────
drop function if exists sgc.cotizacion_actualizar(uuid, text, text, date, text, numeric, numeric, numeric, text);
create or replace function sgc.cotizacion_actualizar(
  p_id uuid,
  p_titulo text,
  p_proveedor text,
  p_fecha date,
  p_moneda text,
  p_subtotal numeric,
  p_itbis numeric,
  p_total numeric,
  p_notas text,
  p_proveedor_id uuid default null,
  p_detalle_texto text default null,
  p_numero text default null,
  p_vigencia text default null,
  p_condiciones text default null
) returns void
language plpgsql security definer set search_path = sgc, public
as $$
declare
  v_cot sgc.tec_cotizaciones%rowtype;
  v_pid uuid := p_proveedor_id;
  v_prov text := nullif(trim(p_proveedor), '');
begin
  if not sgc.puede_operar_submodulo('tecnologia.cotizaciones') then
    raise exception 'No autorizado para editar cotizaciones.' using errcode = '42501';
  end if;
  select * into v_cot from sgc.tec_cotizaciones where id = p_id;
  if not found then
    raise exception 'Cotización no encontrada.';
  end if;
  if coalesce(trim(p_titulo), '') = '' then
    raise exception 'El título es obligatorio.' using errcode = '22023';
  end if;

  if v_pid is not null then
    select coalesce(v_prov, nombre) into v_prov from sgc.tec_proveedores where id = v_pid;
    if not found then raise exception 'Proveedor no encontrado.' using errcode = '22023'; end if;
  elsif v_prov is not null then
    -- Sin id explícito: si el texto no cambió se conserva el vínculo; si cambió, se empareja por nombre.
    if v_prov is not distinct from v_cot.proveedor then
      v_pid := v_cot.proveedor_id;
    else
      v_pid := sgc.tec_proveedor_id_por_nombre(v_prov);
    end if;
  end if;

  update sgc.tec_cotizaciones set
    titulo = trim(p_titulo),
    proveedor = v_prov,
    proveedor_id = v_pid,
    fecha = p_fecha,
    moneda = coalesce(nullif(p_moneda, ''), 'DOP'),
    subtotal = p_subtotal,
    itbis = p_itbis,
    total = p_total,
    notas = nullif(trim(p_notas), ''),
    detalle_texto = case when p_detalle_texto is null then detalle_texto else nullif(trim(p_detalle_texto), '') end,
    numero        = case when p_numero        is null then numero        else nullif(trim(p_numero), '') end,
    vigencia      = case when p_vigencia      is null then vigencia      else nullif(trim(p_vigencia), '') end,
    condiciones   = case when p_condiciones   is null then condiciones   else nullif(trim(p_condiciones), '') end,
    updated_at = now()
  where id = p_id;
end;
$$;
grant execute on function sgc.cotizacion_actualizar(uuid, text, text, date, text, numeric, numeric, numeric, text, uuid, text, text, text, text) to authenticated;
