-- EG9/EG10 — preferencias de la Oficina de agentes por persona (sigue entre dispositivos): Resumen del día oculto y
-- vista 3D/lista, por oficina (flota | inventario | sistema). RPC propia (no toca set_mi_preferencia). Aditiva.
-- Reversa: sql/_reversa/2026-12-07-eg10-oficina-preferencias.sql.
alter table sgc.usuario_preferencias add column if not exists oficina_prefs jsonb not null default '{}'::jsonb;

create or replace function sgc.mi_oficina_prefs()
returns jsonb language sql stable security definer set search_path to 'sgc', 'pg_temp'
as $$ select coalesce((select oficina_prefs from sgc.usuario_preferencias where usuario_id = auth.uid()), '{}'::jsonb) $$;

create or replace function sgc.set_mi_oficina_pref(p_clave text, p_valor text)
returns jsonb language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $$
declare v_uid uuid := auth.uid(); v_res jsonb;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  -- Lista CERRADA de claves y valores (nada libre entra a la BD).
  if p_clave ~ '^resumen_oculto_(flota|inventario|sistema)$' then
    if coalesce(p_valor, '') not in ('true', 'false') then raise exception 'Valor no válido' using errcode = '22023'; end if;
  elsif p_clave ~ '^vista_(flota|inventario|sistema)$' then
    if coalesce(p_valor, '') not in ('3d', 'lista') then raise exception 'Valor no válido' using errcode = '22023'; end if;
  else
    raise exception 'Clave no válida' using errcode = '22023';
  end if;
  insert into sgc.usuario_preferencias(usuario_id) values (v_uid) on conflict (usuario_id) do nothing;
  update sgc.usuario_preferencias
     set oficina_prefs = oficina_prefs || jsonb_build_object(p_clave, p_valor), actualizado_en = now()
   where usuario_id = v_uid
  returning oficina_prefs into v_res;
  return v_res;
end $$;

revoke all on function sgc.mi_oficina_prefs() from public, anon;
revoke all on function sgc.set_mi_oficina_pref(text, text) from public, anon;
grant execute on function sgc.mi_oficina_prefs() to authenticated;
grant execute on function sgc.set_mi_oficina_pref(text, text) to authenticated;
