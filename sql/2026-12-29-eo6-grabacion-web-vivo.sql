-- EO6 — «Grabar aquí» desde la web: origen nuevo `web_vivo`. Misma firma de reunion_grabacion_crear.
begin;
alter table sgc.reunion_grabaciones drop constraint if exists reunion_grabaciones_origen_check;
alter table sgc.reunion_grabaciones add constraint reunion_grabaciones_origen_check check (origen in ('app','web','web_vivo'));
create or replace function sgc.reunion_grabacion_crear(
  p_reunion_id uuid default null, p_titulo text default null, p_proyecto_id uuid default null,
  p_participantes uuid[] default '{}', p_aviso_hecho boolean default false, p_origen text default 'app'
) returns jsonb
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_reunion uuid := p_reunion_id; v_tipo uuid; v_g uuid; v_u uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión.' using errcode = '42501'; end if;
  if not (sgc.tiene_modulo('reuniones') or sgc.is_admin()) then raise exception 'Necesitas el módulo Reuniones para grabar.' using errcode = '42501'; end if;
  if not coalesce(p_aviso_hecho, false) then raise exception 'Antes de grabar hay que avisar a los presentes (queda registrado).' using errcode = '22023'; end if;
  if p_origen not in ('app','web','web_vivo') then p_origen := 'app'; end if;

  if v_reunion is null then
    select id into v_tipo from sgc.reunion_tipos where activo order by (codigo = 'general') desc, codigo limit 1;
    insert into sgc.reuniones (tipo_id, titulo, inicio, fin, modalidad, proyecto_id, organizador_id, estado)
    values (v_tipo, coalesce(nullif(btrim(p_titulo), ''), 'Reunión presencial ' || to_char(now() at time zone 'America/Santo_Domingo', 'DD/MM HH12:MI AM')),
            now(), now() + interval '1 hour', 'presencial', p_proyecto_id, auth.uid(), 'en_curso')
    returning id into v_reunion;
    insert into sgc.reunion_participantes (reunion_id, usuario_id, asistio) values (v_reunion, auth.uid(), true) on conflict do nothing;
    foreach v_u in array coalesce(p_participantes, '{}') loop
      if v_u <> auth.uid() then insert into sgc.reunion_participantes (reunion_id, usuario_id) values (v_reunion, v_u) on conflict do nothing; end if;
    end loop;
  else
    if not sgc.puede_ver_reunion(v_reunion) then raise exception 'No autorizado.' using errcode = '42501'; end if;
    update sgc.reuniones set estado = 'en_curso' where id = v_reunion and estado = 'programada';
  end if;

  insert into sgc.reunion_grabaciones (reunion_id, origen, aviso_consentimiento_at) values (v_reunion, p_origen, now()) returning id into v_g;
  return jsonb_build_object('grabacion_id', v_g, 'reunion_id', v_reunion);
end $$;
revoke all on function sgc.reunion_grabacion_crear(uuid, text, uuid, uuid[], boolean, text) from public, anon;
grant execute on function sgc.reunion_grabacion_crear(uuid, text, uuid, uuid[], boolean, text) to authenticated;

notify pgrst, 'reload schema';
commit;
