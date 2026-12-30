-- EO11 — volver a procesar sin perder el acta anterior. `reunion_actas` sigue siendo LA vigente (una por
-- reunión: la app vieja y las edges no cambian); las anteriores se copian a `reunion_actas_versiones`.
begin;
create table if not exists sgc.reunion_actas_versiones (
  id              uuid primary key default gen_random_uuid(),
  reunion_id      uuid not null references sgc.reuniones(id) on delete cascade,
  version         integer not null,
  resumen         text,
  analisis        jsonb,
  transcripcion   jsonb,
  hablantes       jsonb,
  acuerdos        jsonb not null default '[]'::jsonb,
  costo_estimado  numeric(10,4),
  procesado_at    timestamptz,
  aprobada_por    uuid,
  aprobada_at     timestamptz,
  enviada_at      timestamptz,
  reemplazada_por uuid references sgc.usuarios(id),
  created_at      timestamptz not null default now()
);
create index if not exists idx_reunion_actas_versiones on sgc.reunion_actas_versiones (reunion_id, version desc);
alter table sgc.reunion_actas_versiones enable row level security;
drop policy if exists reunion_actas_versiones_sel on sgc.reunion_actas_versiones;
create policy reunion_actas_versiones_sel on sgc.reunion_actas_versiones for select to authenticated
  using (sgc.puede_ver_reunion(reunion_id));
grant select on sgc.reunion_actas_versiones to authenticated;
grant all on sgc.reunion_actas_versiones to service_role;

-- Solo la edge (service_role): copia la vigente y sube el número de versión.
create or replace function sgc.reunion_acta_versionar(p_reunion_id uuid, p_por uuid) returns integer
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_version integer;
begin
  select version into v_version from sgc.reunion_actas
   where reunion_id = p_reunion_id and (resumen is not null or analisis is not null or transcripcion is not null) for update;
  if v_version is null then return null; end if;
  insert into sgc.reunion_actas_versiones (reunion_id, version, resumen, analisis, transcripcion, hablantes, acuerdos,
    costo_estimado, procesado_at, aprobada_por, aprobada_at, enviada_at, reemplazada_por)
  select a.reunion_id, a.version, a.resumen, a.analisis, a.transcripcion, a.hablantes,
    (select coalesce(jsonb_agg(jsonb_build_object('texto', ac.texto, 'responsable_id', ac.responsable_id, 'fecha', ac.fecha, 'tarea_id', ac.tarea_id) order by ac.created_at), '[]'::jsonb)
       from sgc.reunion_acuerdos ac where ac.reunion_id = a.reunion_id),
    a.costo_estimado, a.procesado_at, a.aprobada_por, a.aprobada_at, a.enviada_at, p_por
    from sgc.reunion_actas a where a.reunion_id = p_reunion_id;
  update sgc.reunion_actas set version = v_version + 1, updated_at = now() where reunion_id = p_reunion_id;
  return v_version;
end $$;
revoke all on function sgc.reunion_acta_versionar(uuid, uuid) from public, anon, authenticated;
grant execute on function sgc.reunion_acta_versionar(uuid, uuid) to service_role;
-- Volver a transcribir puede quedar en espera (tope por hora): el cron tiene que saber que hubo confirmación.
alter table sgc.reunion_grabaciones add column if not exists reemplazar_aprobada boolean not null default false;
notify pgrst, 'reload schema';
commit;
