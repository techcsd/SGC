-- EO4 (ronda 29-dic-2026) — varias fotos por nota de reunión. Aditiva: `reunion_notas.foto_path` sigue
-- (APKs viejas); un trigger copia cada foto_path nuevo a la tabla, así una foto ya no pisa a la anterior.
begin;

create table if not exists sgc.reunion_nota_fotos (
  id         uuid primary key default gen_random_uuid(),
  nota_id    uuid not null references sgc.reunion_notas(id) on delete cascade,
  path       text not null,
  orden      integer not null default 0,
  created_by uuid default auth.uid() references sgc.usuarios(id),
  created_at timestamptz not null default now(),
  unique (nota_id, path)
);
alter table sgc.reunion_nota_fotos enable row level security;
drop policy if exists reunion_nota_fotos_sel on sgc.reunion_nota_fotos;
create policy reunion_nota_fotos_sel on sgc.reunion_nota_fotos for select to authenticated
  using (exists (select 1 from sgc.reunion_notas n where n.id = nota_id and sgc.puede_ver_reunion(n.reunion_id)));
grant select on sgc.reunion_nota_fotos to authenticated;
grant all on sgc.reunion_nota_fotos to service_role;

create or replace function sgc.tg_reunion_nota_foto_legacy() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if new.foto_path is not null and (tg_op = 'INSERT' or new.foto_path is distinct from old.foto_path)
     and (select count(*) from sgc.reunion_nota_fotos where nota_id = new.id) < 10 then
    insert into sgc.reunion_nota_fotos (nota_id, path, orden, created_by)
    values (new.id, new.foto_path, (select coalesce(max(orden), 0) + 1 from sgc.reunion_nota_fotos where nota_id = new.id), new.usuario_id)
    on conflict (nota_id, path) do nothing;
  end if;
  return new;
end $$;
revoke all on function sgc.tg_reunion_nota_foto_legacy() from public, anon, authenticated;
drop trigger if exists reunion_nota_foto_legacy on sgc.reunion_notas;
create trigger reunion_nota_foto_legacy after insert or update of foto_path on sgc.reunion_notas
  for each row execute function sgc.tg_reunion_nota_foto_legacy();

insert into sgc.reunion_nota_fotos (nota_id, path, orden, created_by, created_at)
select id, foto_path, 1, usuario_id, updated_at from sgc.reunion_notas where foto_path is not null
on conflict (nota_id, path) do nothing;

create or replace function sgc.reunion_nota_foto_agregar(p_reunion_id uuid, p_path text) returns uuid
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_nota uuid; v_id uuid;
begin
  if not sgc.puede_ver_reunion(p_reunion_id) then raise exception 'No autorizado' using errcode = '42501'; end if;
  -- La ruta tiene que ser de ESTA reunión (web: <reunion>/…, app: nota/<reunion>/…).
  if coalesce(p_path, '') !~ ('^(nota/)?' || p_reunion_id::text || '/[^/]+$') then
    raise exception 'La foto no corresponde a esta reunión.' using errcode = '22023';
  end if;
  insert into sgc.reunion_notas (reunion_id, usuario_id, texto) values (p_reunion_id, auth.uid(), '')
  on conflict (reunion_id, usuario_id) do update set updated_at = now()
  returning id into v_nota;
  select id into v_id from sgc.reunion_nota_fotos where nota_id = v_nota and path = p_path;
  if v_id is not null then return v_id; end if;  -- reintento del outbox: no duplica
  if (select count(*) from sgc.reunion_nota_fotos where nota_id = v_nota) >= 10 then
    raise exception 'Máximo 10 fotos por persona en cada reunión.' using errcode = '22023';
  end if;
  insert into sgc.reunion_nota_fotos (nota_id, path, orden)
  values (v_nota, p_path, (select coalesce(max(orden), 0) + 1 from sgc.reunion_nota_fotos where nota_id = v_nota))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function sgc.reunion_nota_foto_agregar(uuid, text) from public, anon;
grant execute on function sgc.reunion_nota_foto_agregar(uuid, text) to authenticated;

create or replace function sgc.reunion_nota_foto_quitar(p_id uuid) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_nota uuid; v_path text;
begin
  delete from sgc.reunion_nota_fotos f using sgc.reunion_notas n
   where f.id = p_id and n.id = f.nota_id and n.usuario_id = auth.uid()
  returning f.nota_id, f.path into v_nota, v_path;
  if v_nota is null then raise exception 'Solo puedes quitar tus propias fotos.' using errcode = '42501'; end if;
  update sgc.reunion_notas set foto_path = null, updated_at = now() where id = v_nota and foto_path = v_path;
end $$;
revoke all on function sgc.reunion_nota_foto_quitar(uuid) from public, anon;
grant execute on function sgc.reunion_nota_foto_quitar(uuid) to authenticated;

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
                  'responsable_nombre', au.nombre, 'fecha', ac.fecha, 'tarea_id', ac.tarea_id) order by ac.created_at), '[]'::jsonb)
                from sgc.reunion_acuerdos ac left join sgc.usuarios au on au.id = ac.responsable_id where ac.reunion_id = p_id),
    'acta', (select to_jsonb(ac) from sgc.reunion_actas ac where ac.reunion_id = p_id)
  ) into v;
  return v;
end $$;
grant execute on function sgc.reunion_detalle(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
