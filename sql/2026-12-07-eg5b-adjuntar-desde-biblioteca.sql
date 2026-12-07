-- EG5 — «Usar una cotización ya subida» en una compra tecnológica nueva: adjunta a la compra la cotización
-- de la biblioteca (mismo archivo, mismos renglones y monto) SIN duplicarla en la biblioteca
-- (compra_tec_adjuntar_cotizacion crea una entrada nueva por cada adjunto; esta no).
-- Aditiva. Reversa: drop function.
create or replace function sgc.compra_tec_adjuntar_desde_biblioteca(p_id uuid, p_cotizacion_id uuid)
returns uuid
language plpgsql security definer set search_path = sgc, public
as $$
declare
  v_sol sgc.solicitudes_compra%rowtype;
  v_cot sgc.tec_cotizaciones%rowtype;
  v_adj uuid;
  v_primera boolean;
begin
  select * into v_sol from sgc.solicitudes_compra where id = p_id and categoria = 'tecnologia';
  if not found then raise exception 'Compra tecnológica no encontrada.'; end if;
  if v_sol.solicitante_id <> auth.uid() and not sgc.is_admin() then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  if not sgc.puede_ver_submodulo('tecnologia.cotizaciones') and not sgc.is_admin() then
    raise exception 'No autorizado para ver la biblioteca de cotizaciones.' using errcode = '42501';
  end if;
  select * into v_cot from sgc.tec_cotizaciones where id = p_cotizacion_id;
  if not found then raise exception 'Cotización no encontrada.' using errcode = '22023'; end if;
  if v_cot.archivo_path is null then
    raise exception 'Esa cotización no tiene archivo: súbelo primero en Cotizaciones.' using errcode = '22023';
  end if;

  select id into v_adj from sgc.solicitud_compra_adjuntos where solicitud_id = p_id and path = v_cot.archivo_path limit 1;
  if v_adj is not null then return v_adj; end if;  -- ya estaba adjunta

  select not exists(select 1 from sgc.solicitud_compra_adjuntos where solicitud_id = p_id) into v_primera;
  insert into sgc.solicitud_compra_adjuntos
    (solicitud_id, tipo, proveedor, monto, path, nombre, subido_por, elegida, fecha, lectura, lectura_costo_usd)
  values
    (p_id, 'cotizacion', v_cot.proveedor, v_cot.total, v_cot.archivo_path, coalesce(v_cot.archivo_nombre, v_cot.titulo),
     auth.uid(), v_primera, v_cot.fecha, v_cot.lectura, v_cot.lectura_costo_usd)
  returning id into v_adj;

  insert into sgc.tec_cotizacion_compras (cotizacion_id, solicitud_compra_id) values (p_cotizacion_id, p_id)
  on conflict do nothing;
  if v_cot.proveedor_id is not null and v_sol.proveedor_tec_id is null then
    update sgc.solicitudes_compra set proveedor_tec_id = v_cot.proveedor_id where id = p_id;
  end if;
  return v_adj;
end;
$$;
revoke all on function sgc.compra_tec_adjuntar_desde_biblioteca(uuid, uuid) from public, anon;
grant execute on function sgc.compra_tec_adjuntar_desde_biblioteca(uuid, uuid) to authenticated;
