-- ============================================================================
-- ED F8 — Agentes por ÁMBITO (Flota / Inventario) para Raykler (01-dic-2026). Aditivo.
-- Reversa SIN ejecutar: sql/_reversa/2026-12-01-ed-agentes-ambito.reversa.sql
--
-- LÍMITE: estos agentes SOLO detectan, avisan (sgc.notificar*), abren hallazgos y
-- guardan informes. NO escriben sobre inventario, conduces ni dinero. 100% deterministas.
--
--  1) sgc.agentes.ambito ('sistema'|'flota'|'inventario') + 5 agentes nuevos (nivel 1)
--  2) sgc.es_inventario_elevado()
--  3) RLS por ámbito (admin ve todo; los roles de ámbito SOLO su ámbito; nunca los técnicos)
--  4) agente_hallazgos: clave_dedupe / notificado_en / ruta (+ índice único parcial)
--  5) agente_informes_ambito (informe diario por ámbito, siempre guardado)
--  6) RPC de datos (solo service_role) + abrir/cerrar hallazgos con aviso deduplicado
--  7) agente_oficina_registrar / agentes_pausas_leer ampliadas (cuerpo vivo copiado, EB-F8)
--  8) cron: vigías cada 10 min; auditor/conciliador/resumen diarios
-- ============================================================================
begin;

-- 1) Ámbito + catálogo ---------------------------------------------------------
alter table sgc.agentes add column if not exists ambito text not null default 'sistema';
alter table sgc.agentes drop constraint if exists agentes_ambito_check;
alter table sgc.agentes add constraint agentes_ambito_check check (ambito in ('sistema','flota','inventario'));

alter table sgc.agentes drop constraint if exists agentes_clave_check;
alter table sgc.agentes add constraint agentes_clave_check check (clave in (
  'vigia','capataz','soporte','auditor','escriba','cronista','pendientes','ingeniero','guardian',
  'vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler'));

insert into sgc.agentes (clave, nombre, rol, nivel_max, ambito) values
  ('vigia_flota','Vigía de Flota','Revisa mantenimientos, seguro/marbete, inspecciones, vehículos en uso sin señal y transferencias de conduce sin responder. Solo avisa.',1,'flota'),
  ('auditor_combustible','Auditor de Combustible','Revisa echadas anormales, km pendiente, posibles duplicados y caída del registro. Solo avisa.',1,'flota'),
  ('vigia_almacen','Vigía de Almacén','Revisa stock bajo mínimo, solicitudes atascadas, conduces por cerrar, material no catalogado, faltantes y corte con Odoo. Solo avisa.',1,'inventario'),
  ('conciliador_odoo','Conciliador de Odoo','Lee las discrepancias que ya guardó la conciliación con Odoo (solo lectura) y las convierte en hallazgos.',1,'inventario'),
  ('resumen_raykler','Resumen de Raykler','Informe diario 7:00 a.m. RD de Flota e Inventario, lo urgente primero. Se guarda siempre; no se envía por correo.',1,'flota')
on conflict (clave) do nothing;

-- 2) Rol elevado de inventario --------------------------------------------------
create or replace function sgc.es_inventario_elevado()
returns boolean language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select exists (
    select 1 from sgc.usuarios_roles ur
    join sgc.roles r on r.id = ur.rol_id
    where ur.usuario_id = auth.uid()
      and (r.codigo in ('admin','direccion','gerencia','logistica','guarda_almacen','coord_compras')
           or (r.codigo = 'jefe_flota' and 'inventario' = any(r.modulos)))
  );
$$;
revoke all on function sgc.es_inventario_elevado() from public, anon;
grant execute on function sgc.es_inventario_elevado() to authenticated, service_role;

-- Visibilidad por ámbito de un agente. Resumen de Raykler cubre ambos ámbitos.
create or replace function sgc.agente_ambito_visible(p_agente uuid)
returns boolean language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select exists (
    select 1 from sgc.agentes a
    where a.id = p_agente
      and ((a.ambito = 'flota' and sgc.es_flota_elevado())
        or (a.ambito = 'inventario' and sgc.es_inventario_elevado())
        or (a.clave = 'resumen_raykler' and (sgc.es_flota_elevado() or sgc.es_inventario_elevado())))
  );
$$;
revoke all on function sgc.agente_ambito_visible(uuid) from public, anon;
grant execute on function sgc.agente_ambito_visible(uuid) to authenticated, service_role;

-- 3) RLS por ámbito --------------------------------------------------------------
alter policy "agentes: ver" on sgc.agentes
  using ((select sgc.is_admin()) or sgc.agente_ambito_visible(id));
alter policy "agente_eventos: ver" on sgc.agente_eventos
  using ((select sgc.is_admin()) or sgc.agente_ambito_visible(agente_id));
alter policy "agente_hallazgos: ver" on sgc.agente_hallazgos
  using ((select sgc.is_admin()) or sgc.agente_ambito_visible(agente_id));
alter policy "agente_acciones: ver" on sgc.agente_acciones
  using ((select sgc.is_admin()) or sgc.agente_ambito_visible(agente_id));
alter policy "agente_aprobaciones: ver" on sgc.agente_aprobaciones
  using ((select sgc.is_admin()) or sgc.agente_ambito_visible(agente_id));
-- decidir sigue SOLO admin (sin cambio).

-- 4) Hallazgos con dedupe ---------------------------------------------------------
alter table sgc.agente_hallazgos add column if not exists clave_dedupe text;
alter table sgc.agente_hallazgos add column if not exists notificado_en timestamptz;
alter table sgc.agente_hallazgos add column if not exists ruta text;
create unique index if not exists uq_agente_hallazgos_dedupe_abierto
  on sgc.agente_hallazgos (agente_id, clave_dedupe)
  where clave_dedupe is not null and estado in ('abierto','en_progreso');

-- 5) Informe diario por ámbito -----------------------------------------------------
create table if not exists sgc.agente_informes_ambito (
  id           uuid primary key default gen_random_uuid(),
  ambito       text not null check (ambito in ('flota','inventario')),
  fecha        date not null,
  contenido_md text not null,
  resumen      jsonb not null default '{}'::jsonb,
  creado_en    timestamptz not null default now(),
  unique (ambito, fecha)
);
alter table sgc.agente_informes_ambito enable row level security;
drop policy if exists "agente_informes_ambito: ver" on sgc.agente_informes_ambito;
create policy "agente_informes_ambito: ver" on sgc.agente_informes_ambito for select to authenticated
  using ((select sgc.is_admin())
      or (ambito = 'flota' and sgc.es_flota_elevado())
      or (ambito = 'inventario' and sgc.es_inventario_elevado()));
grant select on sgc.agente_informes_ambito to authenticated;
grant select, insert, update on sgc.agente_informes_ambito to service_role;

-- 6a) Destinatarios de avisos por ámbito (usuarios reales, activos, no de prueba) -----
create or replace function sgc.agente_destinatarios(p_ambito text)
returns uuid[] language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select coalesce(array_agg(distinct u.id), '{}')
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo and not coalesce(u.es_prueba, false)
    and ((p_ambito = 'flota' and r.codigo in ('jefe_flota','logistica'))
      or (p_ambito = 'inventario' and (r.codigo in ('guarda_almacen','coord_compras','logistica')
           or (r.codigo = 'jefe_flota' and 'inventario' = any(r.modulos)))));
$$;
revoke all on function sgc.agente_destinatarios(text) from public, anon, authenticated;
grant execute on function sgc.agente_destinatarios(text) to service_role;

-- 6b) Abrir hallazgo (dedupe) y avisar alta/crítica UNA vez por hallazgo abierto ---------
create or replace function sgc.agente_hallazgo_abrir(
  p_clave text, p_severidad text, p_titulo text, p_detalle text, p_origen text, p_dedupe text, p_ruta text default null)
returns uuid language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_ag record; v_id uuid;
begin
  select id, ambito into v_ag from sgc.agentes where clave = p_clave and ambito in ('flota','inventario');
  if v_ag.id is null then raise exception 'agente_desconocido' using errcode = '22023'; end if;
  insert into sgc.agente_hallazgos (agente_id, severidad, titulo, detalle, origen, clave_dedupe, ruta)
  values (v_ag.id, p_severidad, left(p_titulo, 200), left(p_detalle, 1500), p_origen, p_dedupe, p_ruta)
  on conflict (agente_id, clave_dedupe) where clave_dedupe is not null and estado in ('abierto','en_progreso')
  do nothing
  returning id into v_id;
  if v_id is not null and p_severidad in ('alta','critica') then
    perform sgc.notificar_usuarios(sgc.agente_destinatarios(v_ag.ambito), 'agente_hallazgo',
      left(p_titulo, 120), left(coalesce(p_detalle, ''), 240),
      coalesce(p_ruta, case v_ag.ambito when 'flota' then '/flota/oficina' else '/inventario/oficina' end),
      v_id, 'agente_hallazgo');
    update sgc.agente_hallazgos set notificado_en = now() where id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function sgc.agente_hallazgo_abrir(text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function sgc.agente_hallazgo_abrir(text,text,text,text,text,text,text) to service_role;

-- Cierra los hallazgos abiertos del agente cuya condición ya no se cumple.
create or replace function sgc.agente_hallazgos_cerrar_ausentes(p_clave text, p_vigentes text[])
returns int language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_n int;
begin
  update sgc.agente_hallazgos h set estado = 'resuelto'
   where h.agente_id = (select id from sgc.agentes where clave = p_clave)
     and h.estado = 'abierto' and h.clave_dedupe is not null
     and not (h.clave_dedupe = any(coalesce(p_vigentes, '{}')));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function sgc.agente_hallazgos_cerrar_ausentes(text,text[]) from public, anon, authenticated;
grant execute on function sgc.agente_hallazgos_cerrar_ausentes(text,text[]) to service_role;

-- 6c) Datos crudos para las reglas puras (solo service_role, solo lectura) ----------------
create or replace function sgc.agente_flota_datos()
returns jsonb language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select jsonb_build_object(
    'mantenimientos', coalesce((select jsonb_agg(x) from (
      select m.id, v.placa, m.tipo, m.descripcion, m.fecha, m.estado
        from sgc.mantenimientos m join sgc.vehiculos v on v.id = m.vehiculo_id
       where m.estado in ('pendiente','en_proceso') and not coalesce(m.es_prueba,false) and not coalesce(v.es_prueba,false)
       order by m.fecha nulls last limit 100) x), '[]'),
    'vencimientos', coalesce((select jsonb_agg(x) from (
      select v.id, v.placa, 'matricula' as doc, v.vencimiento_matricula as fecha from sgc.vehiculos v
       where v.activo and not coalesce(v.es_prueba,false) and v.vencimiento_matricula is not null and v.vencimiento_matricula <= current_date + 30
      union all
      select v.id, v.placa, 'seguro', v.vencimiento_seguro from sgc.vehiculos v
       where v.activo and not coalesce(v.es_prueba,false) and v.vencimiento_seguro is not null and v.vencimiento_seguro <= current_date + 30
      union all
      select v.id, v.placa, 'marbete', v.vencimiento_marbete from sgc.vehiculos v
       where v.activo and not coalesce(v.es_prueba,false) and v.vencimiento_marbete is not null and v.vencimiento_marbete <= current_date + 30) x), '[]'),
    'sin_inspeccion', coalesce((select jsonb_agg(x) from (
      select v.id, v.placa, (select max(c.fecha) from sgc.checklists_vehiculo c where c.vehiculo_id = v.id and not coalesce(c.es_prueba,false)) as ultima
        from sgc.vehiculos v
       where v.activo and not coalesce(v.es_prueba,false)
         and exists (select 1 from sgc.vehiculo_usos u where u.vehiculo_id = v.id and u.inicio_at > now() - interval '14 days')
         and not exists (select 1 from sgc.checklists_vehiculo c where c.vehiculo_id = v.id and not coalesce(c.es_prueba,false) and c.fecha >= current_date - 8)
       limit 100) x), '[]'),
    'en_uso', coalesce((select jsonb_agg(x) from (
      select u.vehiculo_id, v.placa, u.inicio_at,
             (select max(p.capturado_en) from sgc.chofer_ultima_posicion p where p.vehiculo_id = u.vehiculo_id) as ultima_pos
        from sgc.vehiculo_usos u join sgc.vehiculos v on v.id = u.vehiculo_id
       where u.fin_at is null and not coalesce(u.es_prueba,false) and not coalesce(v.es_prueba,false) limit 100) x), '[]'),
    'transferencias', coalesce((select jsonb_agg(x) from (
      select t.id, t.salida_id, t.ofrecida_en from sgc.conduce_transferencias t
       where t.estado = 'ofrecida' and not coalesce(t.es_prueba,false) order by t.ofrecida_en limit 100) x), '[]'),
    'ahora', now());
$$;

create or replace function sgc.agente_combustible_datos()
returns jsonb language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select jsonb_build_object(
    'anormales', coalesce((select jsonb_agg(x) from (
      select r.id, v.placa, r.fecha, r.motivo_alerta from sgc.registros_combustible r join sgc.vehiculos v on v.id = r.vehiculo_id
       where r.revision = 'en_espera' and not coalesce(r.es_prueba,false) and not coalesce(r.invalidada,false)
         and r.fecha >= current_date - 30 order by r.fecha desc limit 100) x), '[]'),
    'km_pendiente', coalesce((select jsonb_agg(x) from (
      select r.id, v.placa, r.fecha from sgc.registros_combustible r join sgc.vehiculos v on v.id = r.vehiculo_id
       where coalesce(r.km_pendiente,false) and not coalesce(r.es_prueba,false) and not coalesce(r.invalidada,false)
         and r.fecha >= current_date - 30 order by r.fecha desc limit 100) x), '[]'),
    'recientes', coalesce((select jsonb_agg(x) from (
      select r.id, r.vehiculo_id, v.placa, r.fecha, r.galones, r.created_at from sgc.registros_combustible r join sgc.vehiculos v on v.id = r.vehiculo_id
       where not coalesce(r.es_prueba,false) and not coalesce(r.invalidada,false) and r.fecha >= current_date - 7 limit 500) x), '[]'),
    -- dias_sin_registrar calculado aquí (max(fecha) no prueba); F4 puede exponerlo en flota_salud_combustible().
    'dias_sin_registrar', (select current_date - max(r.fecha) from sgc.registros_combustible r
                            where not coalesce(r.es_prueba,false) and not coalesce(r.invalidada,false)));
$$;

create or replace function sgc.agente_almacen_datos()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
begin
  return jsonb_build_object(
    'bajo_minimo', coalesce((select jsonb_agg(x) from (
      -- Mismo criterio que articulos_bajo_minimo (sin su gate por usuario: aquí corre service_role).
      select bo.nombre as bodega, count(*) as total,
             (array_agg(jsonb_build_object('codigo', a.codigo, 'nombre', a.nombre, 'cantidad', coalesce(s.cantidad,0), 'minimo', a.stock_minimo)
                        order by (a.stock_minimo - coalesce(s.cantidad,0)) desc))[1:5] as top
        from sgc.bodegas bo
        join sgc.articulos a on coalesce(a.activo,true) and not coalesce(a.es_prueba,false) and coalesce(a.stock_minimo,0) > 0
        left join sgc.stock_por_bodega s on s.articulo_id = a.id and s.bodega_id = bo.id
       where bo.activo and not coalesce(bo.es_prueba,false) and coalesce(s.cantidad,0) < a.stock_minimo
         and (s.articulo_id is not null or exists (select 1 from sgc.stock_apertura ap where ap.articulo_id=a.id and ap.bodega_id=bo.id))
       group by bo.nombre order by count(*) desc limit 40) x), '[]'),
    'solicitudes', coalesce((select jsonb_agg(x) from (
      select s.id, 'REQ-' || lpad(s.folio::text, 6, '0') folio, extract(epoch from now() - s.created_at)::int / 3600 edad_horas, s.urgencia
        from sgc.solicitudes_material s where coalesce(s.estado,'pendiente') = 'pendiente' and not coalesce(s.es_prueba,false)
       order by s.created_at limit 100) x), '[]'),
    'por_cerrar', coalesce((select jsonb_agg(x) from (
      select si.id, extract(day from now() - si.created_at)::int dias_abierto
        from sgc.salidas_inventario si
       where not coalesce(si.es_prueba,false) and coalesce(si.estado,'') not in ('entregado','entregado_incompleto','anulado')
         and si.recibido_por is null order by si.created_at limit 200) x), '[]'),
    'sin_firma_emisor', (select count(*) from sgc.salidas_inventario s
       where s.despachante_usuario_id is not null and coalesce(s.estado,'') <> 'anulado' and not coalesce(s.es_prueba,false)
         and s.created_at < now() - interval '90 minutes'
         and not exists (select 1 from sgc.salida_firmas sf where sf.salida_id = s.id and sf.rol = 'emisor')),
    'no_catalogado', (select count(*) from sgc.salida_items_libres il where not il.es_prueba and sgc.item_libre_pendiente(il)),
    'faltantes_odoo', (select count(*) from sgc.odoo_solicitudes_ajuste where estado = 'pendiente'),
    'corte_con_problema', coalesce((select jsonb_agg(x) from (
      select b2.nombre bodega, c.fecha_corte, c.apertura_error from sgc.odoo_corte_bodega c join sgc.bodegas b2 on b2.id = c.bodega_id
       where c.apertura_error is not null limit 20) x), '[]'));
end;
$$;

create or replace function sgc.agente_conciliador_datos()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
declare v_inst uuid;
begin
  select id into v_inst from sgc.odoo_instancias where habilitada limit 1;
  return jsonb_build_object(
    'instancia', v_inst is not null,
    'discrepancias', coalesce((select jsonb_agg(x) from (
      select d.id, d.tipo, d.detalle, d.primera_vez, 'CND-' || upper(left(replace(d.salida_id::text,'-',''),8)) folio
        from sgc.odoo_discrepancias d where d.odoo_instancia_id = v_inst and d.resuelta_en is null
       order by d.primera_vez limit 200) x), '[]'),
    'ultima_corrida_error', (select error from sgc.odoo_conciliacion_corridas where odoo_instancia_id = v_inst order by iniciada_en desc limit 1),
    'inciertos_abiertos', (select count(*) from sgc.salidas_inventario where odoo_instancia_id = v_inst and odoo_sync_estado = 'incierto'));
end;
$$;

revoke all on function sgc.agente_flota_datos(), sgc.agente_combustible_datos(), sgc.agente_almacen_datos(), sgc.agente_conciliador_datos() from public, anon, authenticated;
grant execute on function sgc.agente_flota_datos(), sgc.agente_combustible_datos(), sgc.agente_almacen_datos(), sgc.agente_conciliador_datos() to service_role;

-- 7) Oficina: rastro y pausas visibles por ámbito (cuerpos vivos EB-F8 ampliados) -----------
create or replace function sgc.agente_oficina_registrar(p_accion text, p_ref text, p_detalle jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $function$
begin
  if p_accion in ('ejecutar_ahora','ver_hallazgo','confirmar_borrador') then
    if not ((select sgc.is_admin()) or sgc.es_flota_elevado() or sgc.es_inventario_elevado()) then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
  else
    if not (select sgc.is_admin()) then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    if p_accion not in ('aprobar_zona_roja','rechazar_zona_roja','relanzar_tarea','rechazar_tarea','abrir_pr') then
      raise exception 'accion_invalida' using errcode = '22023';
    end if;
  end if;
  insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues)
  values ('agentes_oficina', left(coalesce(p_ref, ''), 80), 'UPDATE', auth.uid(),
          jsonb_build_object('accion', p_accion, 'origen', 'oficina_3d'),
          '{}'::jsonb,
          jsonb_build_object('detalle', coalesce(p_detalle, '{}'::jsonb)));
end;
$function$;

create or replace function sgc.agentes_pausas_leer()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $function$
begin
  if not ((select sgc.is_admin()) or sgc.es_flota_elevado() or sgc.es_inventario_elevado()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return coalesce(
    (select jsonb_object_agg(a.clave, sgc.agente_pausado(a.clave)) from sgc.agentes a
      where (select sgc.is_admin()) or sgc.agente_ambito_visible(a.id)),
    '{}'::jsonb);
end;
$function$;

-- 8) Cron (patrón x-sync-secret) ------------------------------------------------------------
select cron.schedule('agente-vigia-flota', '*/10 * * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/agente-vigia-flota',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);
select cron.schedule('agente-vigia-almacen', '*/10 * * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/agente-vigia-almacen',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);
-- Diarios (hora RD = UTC-4): auditor 6:00, conciliador 6:30, resumen 7:00.
select cron.schedule('agente-auditor-combustible', '0 10 * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/agente-auditor-combustible',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);
select cron.schedule('agente-conciliador-odoo', '30 10 * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/agente-conciliador-odoo',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);
select cron.schedule('agente-resumen-raykler', '0 11 * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/agente-resumen-raykler',
    headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);

commit;
