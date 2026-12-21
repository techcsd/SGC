-- EL3.4 — «Cerrar conduces realizados en su momento» desde Inventario › Pendientes de cierre (ticket d38af9bb).
-- Extiende el cierre administrativo del hotfix HF (sql/2026-12-18-hf-cierre-administrativo-conduces.sql, solo admin):
-- ahora también quien gestiona Inventario puede cerrar, con FECHA REAL y motivo (≥10), tope 100.
-- Mismo camino que HF: NO toca stock (la salida ya lo descontó), no dispara el emparejamiento de requisiciones,
-- completa parada/ruta y deja auditoría. Reusa las columnas cierre_admin_* de HF (sin columnas duplicadas).
--   node scripts/apply-migration.mjs sql/2026-12-18-el3-conduces-cerrar-en-su-momento.sql --env dev
begin;
set local search_path = sgc, public;

alter table sgc.salidas_inventario
  add column if not exists cierre_fecha_real date;

-- Helper interno (un conduce). Sin grant a authenticated: lo invocan las RPC.
create or replace function sgc._cerrar_conduce_en_su_momento(p_id uuid, p_motivo text, p_fecha date)
returns void
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare
  v_s sgc.salidas_inventario%rowtype;
  v_en timestamptz;
begin
  select * into v_s from sgc.salidas_inventario where id = p_id for update;
  if not found then
    raise exception 'Conduce % no encontrado.', p_id using errcode = 'P0002';
  end if;
  -- Todo o nada: uno inválido aborta la operación.
  if coalesce(v_s.estado, '') <> 'despachado' or v_s.recibido_por is not null then
    raise exception 'El conduce % no está pendiente (estado: %); no se cierra.',
      upper(left(p_id::text, 8)), coalesce(v_s.estado, '—') using errcode = 'P0001';
  end if;
  v_en := coalesce(p_fecha::timestamptz + interval '12 hours', now());

  -- Se da por recibido completo (sin tocar stock: la salida ya lo descontó).
  update sgc.detalle_salidas set cantidad_recibida = cantidad
   where salida_id = p_id and cantidad_recibida is null;

  update sgc.salidas_inventario set
    estado              = 'entregado',
    recibido_por        = auth.uid(),
    entregado_por       = auth.uid(),
    entregado_en        = v_en,
    notas_recepcion     = left('[Cerrado en su momento] ' || p_motivo, 500),
    cierre_admin_por    = auth.uid(),
    cierre_admin_en     = now(),
    cierre_fecha_real   = p_fecha,
    motivo_cierre_admin = p_motivo
  where id = p_id;  -- el trigger ae5 marca la parada de ruta como entregada

  if v_s.ruta_id is not null then
    update sgc.rutas r set estado = 'completada'
     where r.id = v_s.ruta_id and r.estado in ('planificada', 'en_curso')
       and not exists (select 1 from sgc.ruta_paradas p
                        where p.ruta_id = r.id and p.estado in ('pendiente', 'en_camino'));
  end if;

  insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues)
  values ('salidas_inventario', p_id::text, 'UPDATE', auth.uid(),
          jsonb_build_object('accion', 'cerrar_conduce_en_su_momento', 'motivo', p_motivo, 'fecha_real', p_fecha),
          jsonb_build_object('estado', v_s.estado),
          jsonb_build_object('estado', 'entregado'));
end $$;
revoke all on function sgc._cerrar_conduce_en_su_momento(uuid, text, date) from public, anon, authenticated;

create or replace function sgc.conduces_cerrar_en_su_momento(p_ids uuid[], p_fecha date default null, p_motivo text default null)
returns int
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_id uuid; v_n int := 0;
begin
  if auth.uid() is null or not (sgc.is_admin() or sgc.tiene_modulo('inventario')) then
    raise exception 'No tienes permiso para cerrar conduces.' using errcode = '42501';
  end if;
  if v_motivo is null or length(v_motivo) < 10 then
    raise exception 'El motivo es obligatorio (mínimo 10 caracteres).' using errcode = 'P0001';
  end if;
  if p_fecha is not null and p_fecha > current_date then
    raise exception 'La fecha real no puede ser futura.' using errcode = 'P0001';
  end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then return 0; end if;
  if array_length(p_ids, 1) > 100 then
    raise exception 'Máximo 100 conduces por operación.' using errcode = 'P0001';
  end if;
  foreach v_id in array (select array_agg(distinct x) from unnest(p_ids) x) loop
    perform sgc._cerrar_conduce_en_su_momento(v_id, v_motivo, p_fecha);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function sgc.conduces_cerrar_en_su_momento(uuid[], date, text) from public, anon;
grant execute on function sgc.conduces_cerrar_en_su_momento(uuid[], date, text) to authenticated, service_role;
comment on function sgc.conduces_cerrar_en_su_momento(uuid[], date, text) is
  'EL3.4 — cierra conduces despachados nunca confirmados (admin o módulo inventario; motivo ≥10, tope 100, fecha real opcional). No toca stock.';

commit;
