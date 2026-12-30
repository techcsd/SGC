-- EO7 — quién es cada voz, y responsable «lo dijo él» / «por confirmar». Aditiva.
begin;

alter table sgc.reunion_acuerdos add column if not exists responsable_sugerido text;
alter table sgc.reunion_acuerdos add column if not exists responsable_estado text
  check (responsable_estado in ('lo_dijo','por_confirmar'));

-- Quién puede rehacer el acta o decir quién es quién: organizador, quien grabó o admin.
-- «Quien grabó» es el autor de la PRIMERA grabación con audio: crear otra (vacía o posterior) no da permiso.
create or replace function sgc.reunion_puede_procesar(p_reunion_id uuid) returns boolean
language sql stable security definer set search_path = sgc, pg_temp as $$
  select sgc.is_admin()
    or exists (select 1 from sgc.reuniones r where r.id = p_reunion_id and r.organizador_id = auth.uid())
    or auth.uid() = (select g.creada_por from sgc.reunion_grabaciones g
                      where g.reunion_id = p_reunion_id
                        and exists (select 1 from sgc.reunion_grabacion_partes x where x.grabacion_id = g.id)
                      order by g.created_at limit 1);
$$;
revoke all on function sgc.reunion_puede_procesar(uuid) from public, anon;
grant execute on function sgc.reunion_puede_procesar(uuid) to authenticated;

create table if not exists sgc.reunion_hablantes (
  reunion_id   uuid not null references sgc.reuniones(id) on delete cascade,
  etiqueta     text not null check (btrim(etiqueta) <> '' and length(etiqueta) <= 60),
  usuario_id   uuid not null references sgc.usuarios(id),
  asignado_por uuid not null default auth.uid() references sgc.usuarios(id),
  asignado_at  timestamptz not null default now(),
  primary key (reunion_id, etiqueta)
);
alter table sgc.reunion_hablantes enable row level security;
drop policy if exists reunion_hablantes_sel on sgc.reunion_hablantes;
create policy reunion_hablantes_sel on sgc.reunion_hablantes for select to authenticated
  using (sgc.puede_ver_reunion(reunion_id));
grant select on sgc.reunion_hablantes to authenticated;
grant all on sgc.reunion_hablantes to service_role;

create or replace function sgc.reunion_hablantes_guardar(p_reunion_id uuid, p_asignaciones jsonb) returns integer
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_n integer;
begin
  if not sgc.reunion_puede_procesar(p_reunion_id) then
    raise exception 'Solo el organizador o quien grabó puede decir quién es quién.' using errcode = '42501';
  end if;
  delete from sgc.reunion_hablantes where reunion_id = p_reunion_id;
  insert into sgc.reunion_hablantes (reunion_id, etiqueta, usuario_id)
  select p_reunion_id, btrim(x.etiqueta), x.usuario_id
    from jsonb_to_recordset(coalesce(p_asignaciones, '[]'::jsonb)) as x(etiqueta text, usuario_id uuid)
   where x.usuario_id is not null and coalesce(btrim(x.etiqueta), '') <> ''
  on conflict (reunion_id, etiqueta) do update set usuario_id = excluded.usuario_id;
  get diagnostics v_n = row_count;
  -- EO-H2: quien habló, asistió.
  insert into sgc.reunion_participantes (reunion_id, usuario_id, asistio)
  select distinct p_reunion_id, h.usuario_id, true from sgc.reunion_hablantes h where h.reunion_id = p_reunion_id
  on conflict (reunion_id, usuario_id) where usuario_id is not null do update set asistio = true;
  return v_n;
end $$;
revoke all on function sgc.reunion_hablantes_guardar(uuid, jsonb) from public, anon;
grant execute on function sgc.reunion_hablantes_guardar(uuid, jsonb) to authenticated;
-- Confirmar (o cambiar) el responsable de un acuerdo que aún no tiene tarea.
create or replace function sgc.reunion_acuerdo_responsable(p_acuerdo_id uuid, p_usuario_id uuid) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_reunion uuid;
begin
  select reunion_id into v_reunion from sgc.reunion_acuerdos where id = p_acuerdo_id and tarea_id is null;
  if v_reunion is null then raise exception 'Ese acuerdo ya tiene tarea o no existe.' using errcode = '22023'; end if;
  if not sgc.reunion_puede_procesar(v_reunion) then
    raise exception 'Solo el organizador o quien grabó puede asignar responsables.' using errcode = '42501';
  end if;
  update sgc.reunion_acuerdos
     set responsable_id = p_usuario_id, responsable_sugerido = null, responsable_estado = null
   where id = p_acuerdo_id;
end $$;
revoke all on function sgc.reunion_acuerdo_responsable(uuid, uuid) from public, anon;
grant execute on function sgc.reunion_acuerdo_responsable(uuid, uuid) to authenticated;

create or replace function sgc.reunion_detalle(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path to 'sgc', 'pg_temp' as $$
declare v jsonb;
begin
  if not sgc.puede_ver_reunion(p_id) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select jsonb_build_object(
    'reunion', (select to_jsonb(r) || jsonb_build_object('tipo_codigo', rt.codigo, 'tipo_nombre', rt.nombre, 'tipo_color', rt.color,
                  'proyecto_nombre', p.nombre, 'organizador_nombre', u.nombre)
                from sgc.reuniones r join sgc.reunion_tipos rt on rt.id = r.tipo_id
                left join sgc.proyectos p on p.id = r.proyecto_id
                join sgc.usuarios u on u.id = r.organizador_id
                where r.id = p_id),
    'participantes', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', rp.id, 'usuario_id', rp.usuario_id, 'nombre', coalesce(pu.nombre, rp.nombre_externo),
                  'correo_externo', rp.correo_externo, 'asistio', rp.asistio)), '[]'::jsonb)
                from sgc.reunion_participantes rp left join sgc.usuarios pu on pu.id = rp.usuario_id
                where rp.reunion_id = p_id),
    'agenda', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'orden', a.orden, 'texto', a.texto) order by a.orden), '[]'::jsonb)
                from sgc.reunion_agenda a where a.reunion_id = p_id),
    'notas', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'usuario_id', n.usuario_id, 'usuario_nombre', nu.nombre,
                  'texto', n.texto, 'foto_path', n.foto_path, 'es_mia', n.usuario_id = auth.uid(),
                  'fotos', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path) order by f.orden, f.created_at), '[]'::jsonb) from sgc.reunion_nota_fotos f where f.nota_id = n.id))), '[]'::jsonb)
                from sgc.reunion_notas n join sgc.usuarios nu on nu.id = n.usuario_id where n.reunion_id = p_id),
    'acuerdos', (select coalesce(jsonb_agg(jsonb_build_object('id', ac.id, 'texto', ac.texto, 'responsable_id', ac.responsable_id,
                  'responsable_nombre', au.nombre, 'fecha', ac.fecha, 'tarea_id', ac.tarea_id,
                  'responsable_sugerido', ac.responsable_sugerido, 'responsable_estado', ac.responsable_estado) order by ac.created_at), '[]'::jsonb)
                from sgc.reunion_acuerdos ac left join sgc.usuarios au on au.id = ac.responsable_id where ac.reunion_id = p_id),
    'acta', (select to_jsonb(ac) from sgc.reunion_actas ac where ac.reunion_id = p_id)
  ) into v;
  return v;
end $$;
grant execute on function sgc.reunion_detalle(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
