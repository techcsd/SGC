-- 2026-11-28 -- PROMPT-158 F4 (EB): retiro de material danado SIN cuarentena de stock (OK de Xaviel a la propuesta por defecto, 28-nov).
-- Antes: recibir -> cuarentena (ledger propio) -> disponer (descarte | devolucion | reparacion). Ahora, al RECIBIR se elige el destino y el
-- retiro queda 'dispuesta' de una vez:
--   descarte   -> el material sale de la obra y se da de baja (desecho en Odoo)
--   devolucion -> sale hacia el proveedor (ubicacion de Proveedores en Odoo; exige proveedor)
--   reparacion -> sale hacia el proveedor/taller (exige proveedor) y vuelve por una ENTRADA normal; ya no «regresa» desde cuarentena
-- SGC no vuelve a tocar stock_cuarentena ni suma stock por reparacion. Retiros que ya estuvieran 'en_cuarentena' (hoy 0) siguen pudiendose
-- disponer con retiro_disponer (sin cambios). Con el parametro inventario_cuarentena_activa = 'true' y sin p_disposicion, el camino viejo
-- sigue disponible (reversible); este script lo apaga (= 'false').
-- Aditiva: columna nueva con default; la firma de 4 args de retiro_recibir se reemplaza por una de 6 con defaults (la vieja se elimina para
-- no dejar un overload ambiguo). Sin DROP de tablas/columnas. Reversa: sql/_reversa/2026-11-28-eb-f4-retiro-sin-cuarentena.reversa.sql
begin;
set local lock_timeout = '3s';

alter table sgc.retiros_material add column if not exists sin_cuarentena boolean not null default false;
comment on column sgc.retiros_material.sin_cuarentena is 'EB-F4: true = el retiro se recibio sin pasar por cuarentena (sale directo de la obra al desecho/proveedor).';

create or replace function sgc.retiro_recibir(
  p_id uuid, p_foto_path text, p_firma_path text, p_notas text default null,
  p_disposicion text default null, p_proveedor_id uuid default null)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $fn$
declare v_r sgc.retiros_material; v_it record; v_activa text; v_sin boolean;
begin
  select * into v_r from sgc.retiros_material where id = p_id;
  if not found then raise exception 'Retiro no encontrado.'; end if;
  if not sgc.puede_gestionar_retiro() then raise exception 'No autorizado' using errcode='42501'; end if;
  if v_r.estado not in ('aprobada','en_retiro') then
    raise exception 'Este retiro no está en estado de recepción.';
  end if;
  if v_r.almacen_destino_id is null then
    raise exception 'Falta el almacén que recibe el material.';
  end if;
  -- Recepción canónica (BD2): foto + firma obligatorias salvo admin.
  if nullif(trim(coalesce(p_foto_path,'')),'') is null and not sgc.is_admin() then
    raise exception 'Toma la foto de la recepción del material.';
  end if;
  if nullif(trim(coalesce(p_firma_path,'')),'') is null and not sgc.is_admin() then
    raise exception 'La firma del receptor es obligatoria.';
  end if;

  select valor into v_activa from sgc.parametros where clave = 'inventario_cuarentena_activa';
  v_sin := p_disposicion is not null or coalesce(v_activa, 'true') <> 'true';
  if v_sin then
    if p_disposicion is null or p_disposicion not in ('descarte','reparacion','devolucion') then
      raise exception 'Indica qué se hace con el material: descarte, devolución a proveedor o reparación.';
    end if;
    if p_disposicion in ('devolucion','reparacion') and p_proveedor_id is null then
      raise exception 'Indica el proveedor (o taller) al que sale el material.';
    end if;
    if not sgc.puede_disponer_retiro() then raise exception 'No autorizado' using errcode='42501'; end if;
  end if;

  -- Confirmar el conduce externo si existe (reusa la recepción canónica del módulo).
  if v_r.conduce_externo_id is not null then
    begin perform sgc.conduce_externo_confirmar_receptor(v_r.conduce_externo_id, p_foto_path, p_firma_path, p_notas);
    exception when others then null; end;
  end if;

  if not v_sin then
    -- Camino anterior: entra a CUARENTENA por almacén (visible, NO despachable). Solo con inventario_cuarentena_activa = 'true'.
    for v_it in select articulo_id, cantidad from sgc.retiro_material_items where retiro_id = p_id loop
      perform sgc.adjust_cuarentena(v_it.articulo_id, v_r.almacen_destino_id, v_it.cantidad, 'retiro_recibido', p_id, v_r.es_prueba);
    end loop;
    update sgc.retiros_material
       set estado='en_cuarentena', recibido_por=auth.uid(), recibido_en=now(),
           recepcion_foto_path=p_foto_path, recepcion_firma_path=p_firma_path,
           recepcion_notas=nullif(trim(p_notas),''), updated_at=now()
     where id=p_id;
  else
    -- EB-F4: sin cuarentena. Queda 'dispuesta' de una vez; el movimiento a Odoo lo publica odoo-sync (obra -> desecho/proveedor).
    update sgc.retiros_material
       set estado='dispuesta', disposicion=p_disposicion, sin_cuarentena=true,
           proveedor_devolucion_id = case when p_disposicion in ('devolucion','reparacion') then p_proveedor_id else null end,
           recibido_por=auth.uid(), recibido_en=now(),
           recepcion_foto_path=p_foto_path, recepcion_firma_path=p_firma_path,
           recepcion_notas=nullif(trim(p_notas),''),
           dispuesta_por=auth.uid(), dispuesta_en=now(), updated_at=now()
     where id=p_id;
  end if;
end $fn$;
drop function if exists sgc.retiro_recibir(uuid, text, text, text);
revoke all on function sgc.retiro_recibir(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function sgc.retiro_recibir(uuid, text, text, text, text, uuid) to authenticated, service_role;

-- Se apaga la cuarentena de stock (reversible: update ... = 'true').
update sgc.parametros set valor = 'false' where clave = 'inventario_cuarentena_activa';

commit;
