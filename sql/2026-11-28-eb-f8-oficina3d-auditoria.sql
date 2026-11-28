-- EB-F8 «Oficina de Agentes 3D» — rastro en auditoria de las acciones hechas desde la oficina (28-nov-2026). Aditivo.
-- decidir_agente_aprobacion e ing_tarea_admin_accion dejan decidida_por/evento propio pero NO fila en sgc.auditoria;
-- la oficina llama a este RPC tras cada accion (solo admin). Reversa: sql/_reversa/2026-11-28-eb-f8-oficina3d-auditoria.reversa.sql
begin;

create or replace function sgc.agente_oficina_registrar(p_accion text, p_ref text, p_detalle jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (select sgc.is_admin()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if p_accion not in ('aprobar_zona_roja','rechazar_zona_roja','relanzar_tarea','rechazar_tarea','abrir_pr') then
    raise exception 'accion_invalida' using errcode = '22023';
  end if;
  insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues)
  values ('agentes_oficina', left(coalesce(p_ref, ''), 80), 'UPDATE', auth.uid(),
          jsonb_build_object('accion', p_accion, 'origen', 'oficina_3d'),
          '{}'::jsonb,
          jsonb_build_object('detalle', coalesce(p_detalle, '{}'::jsonb)));
end;
$$;
revoke all on function sgc.agente_oficina_registrar(text, text, jsonb) from public, anon;
grant execute on function sgc.agente_oficina_registrar(text, text, jsonb) to authenticated;

commit;
