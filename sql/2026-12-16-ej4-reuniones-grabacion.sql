-- EJ4 (ronda 16-dic-2026) — Grabadora de reuniones presenciales con IA (servidor).
-- La app graba por partes (5 min) y las sube a `reuniones-audio`; la edge `reunion-procesar` transcribe, separa hablantes y arma
-- el acta borrador (resumen, acuerdos, decisiones, riesgos, sugerencias…). Nada se crea solo: el acta es BORRADOR hasta que
-- el organizador la aprueba (reunion_acuerdos_crear_tareas ya existe).
-- Aditiva. Consentimiento (Ley 172-13): `aviso_consentimiento_at` es OBLIGATORIO para crear una grabación (lo exige la RPC).
begin;

-- ── 1) Grabaciones y partes ──────────────────────────────────────────────────────────────────────
create table if not exists sgc.reunion_grabaciones (
  id                      uuid primary key default gen_random_uuid(),
  reunion_id              uuid not null references sgc.reuniones(id) on delete cascade,
  creada_por              uuid not null default auth.uid() references sgc.usuarios(id),
  origen                  text not null default 'app' check (origen in ('app','web')),
  estado                  text not null default 'grabando' check (estado in ('grabando','subiendo','procesando','lista','error')),
  duracion_seg            integer,
  partes_esperadas        integer,
  partes_subidas          integer not null default 0,
  aviso_consentimiento_at timestamptz not null,
  marcadores              jsonb not null default '[]'::jsonb,
  error                   text,
  costo_estimado          numeric(10,4),
  audio_borrado_at        timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists idx_reunion_grabaciones_reunion on sgc.reunion_grabaciones (reunion_id, created_at desc);
create index if not exists idx_reunion_grabaciones_estado on sgc.reunion_grabaciones (estado) where estado in ('subiendo','procesando');

create table if not exists sgc.reunion_grabacion_partes (
  id           uuid primary key default gen_random_uuid(),
  grabacion_id uuid not null references sgc.reunion_grabaciones(id) on delete cascade,
  orden        integer not null check (orden >= 0),
  path         text not null,
  segundos     integer not null default 0,
  subida_at    timestamptz not null default now(),
  unique (grabacion_id, orden)
);

-- ── 2) El acta guarda lo que produjo la IA ────────────────────────────────────────────────────────
alter table sgc.reunion_actas add column if not exists origen text check (origen in ('grabacion','fireflies','audio_subido','manual'));
alter table sgc.reunion_actas add column if not exists transcripcion jsonb;
alter table sgc.reunion_actas add column if not exists hablantes jsonb;
alter table sgc.reunion_actas add column if not exists analisis jsonb;
alter table sgc.reunion_actas add column if not exists procesado_at timestamptz;
alter table sgc.reunion_actas add column if not exists costo_estimado numeric(10,4);
comment on column sgc.reunion_actas.analisis is 'EJ4 — JSON de la IA: resumen_corto, temas[], decisiones[], riesgos[], preguntas_abiertas[], obra_detectada, palabras_clave[], sugerencias[], cronologia[].';

-- ── 3) RLS (solo participantes / organizador / admin ven; las escrituras van por RPC o por la edge) ──
alter table sgc.reunion_grabaciones enable row level security;
alter table sgc.reunion_grabacion_partes enable row level security;
drop policy if exists reunion_grabaciones_sel on sgc.reunion_grabaciones;
create policy reunion_grabaciones_sel on sgc.reunion_grabaciones for select to authenticated
  using (creada_por = auth.uid() or sgc.puede_ver_reunion(reunion_id));
drop policy if exists reunion_grabacion_partes_sel on sgc.reunion_grabacion_partes;
create policy reunion_grabacion_partes_sel on sgc.reunion_grabacion_partes for select to authenticated
  using (exists (select 1 from sgc.reunion_grabaciones g where g.id = grabacion_id and (g.creada_por = auth.uid() or sgc.puede_ver_reunion(g.reunion_id))));
grant select on sgc.reunion_grabaciones, sgc.reunion_grabacion_partes to authenticated;
grant all on sgc.reunion_grabaciones, sgc.reunion_grabacion_partes to service_role;

-- Bucket privado: la ruta es `<grabacion_id>/<orden>.<ext>`; sube quien creó la grabación; lee quien ve la reunión.
insert into storage.buckets (id, name, public, file_size_limit)
values ('reuniones-audio', 'reuniones-audio', false, 26214400) on conflict (id) do nothing;
drop policy if exists "reuniones-audio: subir" on storage.objects;
create policy "reuniones-audio: subir" on storage.objects for insert to authenticated with check (
  bucket_id = 'reuniones-audio' and exists (
    select 1 from sgc.reunion_grabaciones g where g.id::text = (storage.foldername(name))[1] and g.creada_por = auth.uid()));
-- El reintento de una parte (re-subida de la misma ruta, upsert) necesita también UPDATE (regla 5 de CHECKLIST-MIGRACIONES).
drop policy if exists "reuniones-audio: reemplazar" on storage.objects;
create policy "reuniones-audio: reemplazar" on storage.objects for update to authenticated using (
  bucket_id = 'reuniones-audio' and exists (
    select 1 from sgc.reunion_grabaciones g where g.id::text = (storage.foldername(name))[1] and g.creada_por = auth.uid()));
drop policy if exists "reuniones-audio: leer" on storage.objects;
create policy "reuniones-audio: leer" on storage.objects for select to authenticated using (
  bucket_id = 'reuniones-audio' and exists (
    select 1 from sgc.reunion_grabaciones g where g.id::text = (storage.foldername(name))[1]
      and (g.creada_por = auth.uid() or sgc.puede_ver_reunion(g.reunion_id))));

-- ── 4) RPC: empezar a grabar (crea la reunión «al vuelo» si no hay una programada) ─────────────────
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
  if p_origen not in ('app','web') then p_origen := 'app'; end if;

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

-- ── 5) RPC: registrar una parte subida ─────────────────────────────────────────────────────────────
create or replace function sgc.reunion_grabacion_parte(p_grabacion uuid, p_orden int, p_path text, p_segundos int default 0) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if not exists (select 1 from sgc.reunion_grabaciones where id = p_grabacion and creada_por = auth.uid()) then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  insert into sgc.reunion_grabacion_partes (grabacion_id, orden, path, segundos) values (p_grabacion, p_orden, p_path, coalesce(p_segundos, 0))
  on conflict (grabacion_id, orden) do update set path = excluded.path, segundos = excluded.segundos, subida_at = now();
  update sgc.reunion_grabaciones set partes_subidas = (select count(*) from sgc.reunion_grabacion_partes where grabacion_id = p_grabacion),
         estado = case when estado = 'grabando' then 'subiendo' else estado end, updated_at = now() where id = p_grabacion;
end $$;
revoke all on function sgc.reunion_grabacion_parte(uuid, int, text, int) from public, anon;
grant execute on function sgc.reunion_grabacion_parte(uuid, int, text, int) to authenticated;

-- ── 6) RPC: terminar (declara cuántas partes son y marcadores) → listo para procesar ───────────────
create or replace function sgc.reunion_grabacion_finalizar(p_grabacion uuid, p_partes_esperadas int, p_duracion_seg int default null, p_marcadores jsonb default '[]'::jsonb) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if not exists (select 1 from sgc.reunion_grabaciones where id = p_grabacion and creada_por = auth.uid()) then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  update sgc.reunion_grabaciones set partes_esperadas = p_partes_esperadas, duracion_seg = p_duracion_seg,
         marcadores = coalesce(p_marcadores, '[]'::jsonb), estado = 'subiendo', updated_at = now() where id = p_grabacion;
end $$;
revoke all on function sgc.reunion_grabacion_finalizar(uuid, int, int, jsonb) from public, anon;
grant execute on function sgc.reunion_grabacion_finalizar(uuid, int, int, jsonb) to authenticated;

-- ── 7) Retención: el audio crudo se borra a los 90 días (la transcripción y el acta se quedan). El borrado lo hace una edge/cron
--       por la Storage API (NO por SQL: borrar de storage.objects deja los archivos huérfanos). Esta vista dice qué toca borrar. ──
create or replace view sgc.reunion_audio_por_borrar as
  select p.id as parte_id, p.grabacion_id, p.path
    from sgc.reunion_grabacion_partes p join sgc.reunion_grabaciones g on g.id = p.grabacion_id
   where g.audio_borrado_at is null and g.created_at < now() - interval '90 days';
grant select on sgc.reunion_audio_por_borrar to service_role;

notify pgrst, 'reload schema';
commit;
