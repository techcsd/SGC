-- HF — Cierre administrativo de conduces viejos (pedido de Raykler Peña, 18-dic-2026).
-- Conduces ya realizados en su momento que nunca se confirmaron en el sistema (96–130 días
-- en "despachado"). anular_conduce NO sirve: repone stock (el material sí salió). Esto cierra
-- sin tocar stock, sin pedir firmas/foto, y deja rastro propio (quién/cuándo/motivo) + auditoría.
-- Solo admin, motivo obligatorio, solo conduces en "despachado" sin recepción.
-- NO ejecuta nada sobre datos: solo crea columnas + RPC. El cierre real de prod va aparte
-- (scripts/data-fixes/, regla 19) con OK explícito de Xaviel.
--
--   node scripts/apply-migration.mjs sql/2026-12-18-hf-cierre-administrativo-conduces.sql --env dev
-- Rollback: drop function sgc.cerrar_conduces_administrativo(uuid[], text);
--           (las columnas son inocuas; restaurar tg_vincular_requisiciones_al_recibir de bv4e).
begin;
set local search_path = sgc, public;

alter table sgc.salidas_inventario
  add column if not exists cierre_admin_por    uuid references sgc.usuarios(id),
  add column if not exists cierre_admin_en     timestamptz,
  add column if not exists motivo_cierre_admin text;

-- Un cierre administrativo NO debe disparar el emparejamiento con requisiciones pendientes
-- (BV4): ese material llegó hace meses, no debe cubrir renglones de hoy.
create or replace function sgc.tg_vincular_requisiciones_al_recibir()
 returns trigger language plpgsql security definer set search_path to 'sgc', 'extensions', 'pg_temp'
as $fn$
begin
  if coalesce((select valor from sgc.flota_config where clave = 'vincular_requisiciones'), 1) = 0 then
    return NEW;
  end if;

  if NEW.proyecto_id is not null
     and NEW.origen_requisicion_id is null
     and NEW.anulado_por is null
     and NEW.cierre_admin_en is null
     and (
          (NEW.estado = 'entregado'   and OLD.estado      is distinct from 'entregado')
       or (NEW.recibido_por is not null and OLD.recibido_por is null)
     )
  then
    perform sgc.vincular_movimiento_requisiciones('salida', NEW.id);
  end if;
  return NEW;
end $fn$;

create or replace function sgc.cerrar_conduces_administrativo(p_ids uuid[], p_motivo text)
returns int
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_s      sgc.salidas_inventario%rowtype;
  v_id     uuid;
  v_n      int := 0;
begin
  if not sgc.is_admin() then
    raise exception 'Solo un administrador puede cerrar conduces administrativamente.' using errcode = '42501';
  end if;
  if v_motivo is null or length(v_motivo) < 5 then
    raise exception 'El motivo es obligatorio (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;
  if array_length(p_ids, 1) > 200 then
    raise exception 'Máximo 200 conduces por operación.' using errcode = 'P0001';
  end if;

  foreach v_id in array p_ids loop
    select * into v_s from sgc.salidas_inventario where id = v_id for update;
    if not found then
      raise exception 'Conduce % no encontrado.', v_id using errcode = 'P0002';
    end if;
    -- Todo o nada: uno inválido aborta la operación (nada a medias).
    if coalesce(v_s.estado, '') <> 'despachado' or v_s.recibido_por is not null then
      raise exception 'El conduce % no está pendiente (estado: %); no se cierra.',
        upper(left(v_id::text, 8)), coalesce(v_s.estado, '—') using errcode = 'P0001';
    end if;

    -- Se da por recibido completo (sin tocar stock: la salida ya lo descontó).
    update sgc.detalle_salidas
       set cantidad_recibida = cantidad
     where salida_id = v_id and cantidad_recibida is null;

    update sgc.salidas_inventario set
      estado             = 'entregado',
      entregado_por      = auth.uid(),
      entregado_en       = now(),
      notas_recepcion    = left('[Cierre administrativo] ' || v_motivo, 500),
      cierre_admin_por   = auth.uid(),
      cierre_admin_en    = now(),
      motivo_cierre_admin = v_motivo
    where id = v_id;  -- el trigger ae5 marca la parada de ruta como entregada

    -- Ruta vinculada: si ya no queda parada abierta, se completa.
    if v_s.ruta_id is not null then
      update sgc.rutas r set estado = 'completada'
       where r.id = v_s.ruta_id and r.estado in ('planificada', 'en_curso')
         and not exists (select 1 from sgc.ruta_paradas p
                          where p.ruta_id = r.id and p.estado in ('pendiente', 'en_camino'));
    end if;

    insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues)
    values ('salidas_inventario', v_id::text, 'UPDATE', auth.uid(),
            jsonb_build_object('accion', 'cerrar_conduce_administrativo', 'motivo', v_motivo),
            jsonb_build_object('estado', v_s.estado),
            jsonb_build_object('estado', 'entregado'));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function sgc.cerrar_conduces_administrativo(uuid[], text) from public, anon;
grant execute on function sgc.cerrar_conduces_administrativo(uuid[], text) to authenticated, service_role;
comment on function sgc.cerrar_conduces_administrativo(uuid[], text) is
  'HF — cierre administrativo (solo admin, motivo obligatorio, todo-o-nada) de conduces despachados nunca confirmados. No toca stock ni dispara emparejamiento de requisiciones.';

commit;
