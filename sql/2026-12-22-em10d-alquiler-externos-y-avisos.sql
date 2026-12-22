-- EM10d: (1) las personas EXTERNAS de alquiler no salen en el directorio ni en el chat de la empresa;
--        (2) tipo de aviso `alquiler`; (3) avisos programados: reporte del día que falta (6 p. m. RD) y días por revisar > 48 h.

-- ── (1) externos fuera del directorio ────────────────────────────────────────
alter table sgc.usuarios add column if not exists es_externo boolean not null default false;
update sgc.usuarios u set es_externo = true
 where not u.es_externo and exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                                     where ur.usuario_id = u.id and r.codigo = 'alquiler_externo');

drop policy if exists em10d_ocultar_externos on sgc.usuarios;
create policy em10d_ocultar_externos on sgc.usuarios as restrictive for select to authenticated
  using (not es_externo or id = auth.uid() or sgc.alquiler_gestor());

do $$
declare def text; nuevo text; f text;
begin
  foreach f in array array['sgc.directorio_usuarios()', 'sgc.directorio_usuarios_detalle()'] loop
    def := pg_get_functiondef(f::regprocedure);
    if def like '%es_externo%' then continue; end if;
    nuevo := replace(def, 'where u.activo = true', 'where u.activo = true and (not u.es_externo or sgc.alquiler_gestor())');
    nuevo := replace(nuevo, 'where coalesce(u.activo, true)', 'where coalesce(u.activo, true) and (not u.es_externo or sgc.alquiler_gestor())');
    if nuevo = def then raise exception 'EM10d: no encontré dónde filtrar en %', f; end if;
    execute nuevo;
  end loop;
end $$;

-- ── (2) tipo de aviso ────────────────────────────────────────────────────────
insert into sgc.notif_tipo (tipo, etiqueta, descripcion, es_operativa, orden)
values ('alquiler', 'Alquiler de maquinaria', 'Reportes diarios de máquinas alquiladas: faltantes, devueltos y por revisar', true, 160)
on conflict (tipo) do nothing;

-- ── (3) avisos programados ───────────────────────────────────────────────────
create or replace function sgc.alquiler_avisos()
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  c record; v_hoy date := (now() at time zone 'America/Santo_Domingo')::date; v_faltan int := 0; v_viejos int := 0; r record;
begin
  -- Reporte del día que falta (no domingos): aviso a quien opera la máquina.
  if extract(isodow from v_hoy) <> 7 then
    for c in select ct.id, ct.codigo, ct.desde from sgc.alquiler_contratos ct
              where ct.estado = 'activo' and ct.desde <= v_hoy
                and not exists (select 1 from sgc.alquiler_reportes_diarios d where d.contrato_id = ct.id and d.fecha = v_hoy)
    loop
      for r in select p.usuario_id from sgc.alquiler_contrato_personas p where p.contrato_id = c.id and p.papel = 'operador' and p.activo loop
        perform sgc.notificar(r.usuario_id, 'alquiler', 'Falta el reporte de hoy',
          format('%s: todavía no has reportado las horas de hoy.', c.codigo), '/alquiler?id=' || c.id::text);
        v_faltan := v_faltan + 1;
      end loop;
    end loop;
  end if;

  -- Días «por revisar» de más de 48 h: aviso a quien gestiona (uno por contrato).
  for c in select ct.id, ct.codigo, count(*) n from sgc.alquiler_contratos ct
             join sgc.alquiler_reportes_diarios d on d.contrato_id = ct.id
            where ct.estado = 'activo' and d.estado = 'por_revisar' and d.created_at < now() - interval '48 hours'
            group by ct.id, ct.codigo
  loop
    perform sgc.notificar_modulo('alquiler', 'alquiler', 'Días de alquiler sin revisar',
      format('%s tiene %s día(s) sin revisar desde hace más de 48 h.', c.codigo, c.n), '/alquiler?id=' || c.id::text, c.id, 'alquiler_contrato');
    v_viejos := v_viejos + 1;
  end loop;
  return jsonb_build_object('faltan_reporte', v_faltan, 'contratos_por_revisar', v_viejos);
end $$;
revoke all on function sgc.alquiler_avisos() from public, anon, authenticated;
grant execute on function sgc.alquiler_avisos() to service_role;

-- 6:00 p. m. hora de República Dominicana = 22:00 UTC.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'alquiler-avisos') then perform cron.unschedule('alquiler-avisos'); end if;
  perform cron.schedule('alquiler-avisos', '0 22 * * *', 'select sgc.alquiler_avisos()');
end $$;
