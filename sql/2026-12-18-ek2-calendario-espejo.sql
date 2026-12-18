-- ============================================================================
-- EK2 (PROMPT-174 F5, ronda EK) — Calendario espejo de Google, SOLO LECTURA.
--   1) calendario_cuentas  : una fila por usuario real activo (estado de la conexión, tokens
--      de sincronización y del canal push). sync_token/canal_token NUNCA llegan al cliente.
--   2) calendario_eventos  : copia local (solo lectura) de los eventos del Google de CADA persona.
--      Solo el dueño los ve (ni admin). Los privados quedan como «Ocupado».
--   3) calendario_mi_estado() · calendario_mis_eventos(desde, hasta): SECURITY INVOKER, así la RLS
--      de cada tabla de origen (reuniones, tareas, mantenimientos, vehículos, aseguramiento…) se
--      aplica sola; une 3 capas: google · sgc · agente.
--   4) Familia 'calendario' en envios_automaticos + crons (sync respaldo 5 min, renovar canales
--      diario, retención 90 días diaria).
-- Aditiva. Reversa: sql/_reversa/2026-12-18-ek2-calendario-espejo.reversa.sql
-- Prueba: sql/tests/ek2-calendario-espejo.test.sql
-- Depende de EK1 (agente_recordatorios, agente_entregas, agente_entregables).
-- ============================================================================
begin;

-- ── 1) Tablas ─────────────────────────────────────────────────────────────────────────
create table if not exists sgc.calendario_cuentas (
  usuario_id uuid primary key references sgc.usuarios(id) on delete cascade,
  email text,
  estado text not null default 'pendiente'
    check (estado in ('pendiente','conectado','no_empresa','sin_permiso','error')),
  sync_token text,
  canal_id text,
  canal_recurso text,
  canal_token text,
  canal_expira timestamptz,
  ultimo_sync timestamptz,
  ultimo_error text,
  created_at timestamptz not null default now()
);
comment on table sgc.calendario_cuentas is 'EK2 — conexión de cada persona con SU calendario de Google (solo lectura). sync_token/canal_* son internos: solo service_role.';
create index if not exists calendario_cuentas_estado_idx on sgc.calendario_cuentas (estado);
create index if not exists calendario_cuentas_canal_idx on sgc.calendario_cuentas (canal_id) where canal_id is not null;
create index if not exists calendario_cuentas_canal_expira_idx on sgc.calendario_cuentas (canal_expira) where canal_id is not null;

create table if not exists sgc.calendario_eventos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references sgc.usuarios(id) on delete cascade,
  google_id text not null,
  titulo text not null,
  lugar text,
  inicio timestamptz not null,
  fin timestamptz,
  todo_el_dia boolean not null default false,
  estado text not null default 'confirmado' check (estado in ('confirmado','tentativo','cancelado')),
  privado boolean not null default false,
  organizador text,
  enlace_meet text,
  asistentes jsonb not null default '[]'::jsonb,
  recurrencia text,
  actualizado_google timestamptz,
  created_at timestamptz not null default now(),
  unique (usuario_id, google_id)
);
comment on table sgc.calendario_eventos is 'EK2 — espejo SOLO LECTURA del Google Calendar de cada persona. Solo el dueño lo ve (ni admin). Retención: 90 días tras el fin (cron calendario-retencion).';
create index if not exists calendario_eventos_usuario_inicio_idx on sgc.calendario_eventos (usuario_id, inicio);

-- ── 2) Alta automática de cuentas (+ backfill) ─────────────────────────────────────────
create or replace function sgc.tg_calendario_cuenta_alta() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
declare v_est text;
begin
  begin
    if new.activo and not coalesce(new.es_prueba, false) then
      v_est := case when lower(coalesce(new.email,'')) like '%@constructorasd.com' then 'pendiente' else 'no_empresa' end;
      insert into sgc.calendario_cuentas (usuario_id, email, estado) values (new.id, lower(new.email), v_est)
      on conflict (usuario_id) do update set
        email = excluded.email,
        estado = case
          when excluded.estado = 'no_empresa' then 'no_empresa'
          when sgc.calendario_cuentas.estado = 'no_empresa' then 'pendiente'
          else sgc.calendario_cuentas.estado end,
        -- cambió el correo: el token de sincronización ya no sirve
        sync_token = case when sgc.calendario_cuentas.email is distinct from excluded.email then null else sgc.calendario_cuentas.sync_token end;
    end if;
  exception when others then
    raise warning 'tg_calendario_cuenta_alta: %', sqlerrm; -- nunca rompe la escritura del usuario
  end;
  return null;
end $$;
drop trigger if exists calendario_cuenta_alta on sgc.usuarios;
create trigger calendario_cuenta_alta after insert or update of activo, es_prueba, email on sgc.usuarios
  for each row execute function sgc.tg_calendario_cuenta_alta();

insert into sgc.calendario_cuentas (usuario_id, email, estado)
select u.id, lower(u.email),
       case when lower(coalesce(u.email,'')) like '%@constructorasd.com' then 'pendiente' else 'no_empresa' end
  from sgc.usuarios u
 where u.activo and not coalesce(u.es_prueba, false)
on conflict (usuario_id) do nothing;

-- ── 3) RLS y grants (regla 3) ───────────────────────────────────────────────────────────
alter table sgc.calendario_cuentas enable row level security;
alter table sgc.calendario_eventos enable row level security;

revoke all on sgc.calendario_cuentas from anon, authenticated;
revoke all on sgc.calendario_eventos from anon, authenticated;
-- Solo columnas seguras: sync_token / canal_* nunca salen por la API de datos.
grant select (usuario_id, email, estado, ultimo_sync, ultimo_error, created_at) on sgc.calendario_cuentas to authenticated;
grant select on sgc.calendario_eventos to authenticated;
grant all on sgc.calendario_cuentas to service_role;
grant all on sgc.calendario_eventos to service_role;

drop policy if exists "calendario_cuentas: dueno o admin (solo estado)" on sgc.calendario_cuentas;
create policy "calendario_cuentas: dueno o admin (solo estado)" on sgc.calendario_cuentas for select to authenticated
  using (usuario_id = (select auth.uid()) or (select sgc.is_admin()));
-- Eventos: SOLO el dueño (ni siquiera admin: es el calendario personal de la persona)
drop policy if exists "calendario_eventos: solo dueno" on sgc.calendario_eventos;
create policy "calendario_eventos: solo dueno" on sgc.calendario_eventos for select to authenticated
  using (usuario_id = (select auth.uid()));

-- ── 4) RPC: estado de mi conexión ──────────────────────────────────────────────────────
create or replace function sgc.calendario_mi_estado() returns jsonb
language sql stable security invoker set search_path to 'sgc','pg_temp' as $$
  select jsonb_build_object(
    'estado', coalesce(c.estado, case when lower(coalesce(u.email,'')) like '%@constructorasd.com' then 'pendiente' else 'no_empresa' end),
    'ultimo_sync', c.ultimo_sync,
    'ultimo_error', case c.estado
        when 'sin_permiso' then 'Tu correo de empresa aún no tiene permiso para conectar el calendario. Avísale a Tecnología.'
        when 'error' then coalesce(c.ultimo_error, 'No pudimos actualizar tu calendario de Google. Lo intentaremos de nuevo en unos minutos.')
        when 'no_empresa' then 'Tu cuenta no usa un correo de la empresa, así que no podemos conectar un calendario de Google.'
        else null end,
    'email', u.email,
    'es_empresa', lower(coalesce(u.email,'')) like '%@constructorasd.com',
    'minutos_desde_sync', case when c.ultimo_sync is null then null
                               else floor(extract(epoch from (now() - c.ultimo_sync)) / 60)::int end)
  from sgc.usuarios u
  left join sgc.calendario_cuentas c on c.usuario_id = u.id
 where u.id = (select auth.uid());
$$;
revoke all on function sgc.calendario_mi_estado() from public, anon;
grant execute on function sgc.calendario_mi_estado() to authenticated, service_role;

-- ── 5) RPC: mis eventos (3 capas) ──────────────────────────────────────────────────────
-- SECURITY INVOKER a propósito: la RLS de reuniones / tareas / mantenimientos / vehículos /
-- aseguramiento filtra sola; además cada capa repite el permiso explícito (cinturón y tirantes).
-- Ventana máxima 200 días (se recorta), máximo 1000 filas.
create or replace function sgc.calendario_mis_eventos(p_desde timestamptz, p_hasta timestamptz)
returns table (id text, capa text, titulo text, inicio timestamptz, fin timestamptz, todo_el_dia boolean,
               lugar text, enlace text, estado text, ref_tabla text, ref_id text, privado boolean, subtipo text)
language sql stable security invoker set search_path to 'sgc','pg_temp' as $$
  with p as (
    select (select auth.uid()) as uid,
           p_desde as d,
           least(p_hasta, p_desde + interval '200 days') as h,
           'America/Santo_Domingo'::text as tz
  ),
  reu as (   -- reuniones que la persona puede ver
    select r.id, r.titulo, r.inicio, r.fin, r.lugar, r.enlace, r.estado, r.google_event_id
      from sgc.reuniones r, p
     where r.estado <> 'cancelada' and sgc.puede_ver_reunion(r.id)
       and r.inicio < p.h and coalesce(r.fin, r.inicio) >= p.d
  ),
  todos as (
    -- capa google (sin duplicar lo que ya es una reunión del SGC)
    select ('g:' || e.id)::text as id, 'google'::text as capa, e.titulo, e.inicio, e.fin, e.todo_el_dia, e.lugar,
           e.enlace_meet as enlace, e.estado, 'calendario_eventos'::text as ref_tabla, e.id::text as ref_id,
           e.privado, 'evento'::text as subtipo
      from sgc.calendario_eventos e, p
     where e.usuario_id = p.uid and e.estado <> 'cancelado'
       and e.inicio < p.h and coalesce(e.fin, e.inicio) >= p.d
       and not exists (select 1 from reu where reu.google_event_id is not null and reu.google_event_id = e.google_id)
    union all
    select ('reunion:' || r.id)::text, 'sgc', r.titulo, r.inicio, r.fin, false, r.lugar, r.enlace,
           r.estado, 'reuniones', r.id::text, false, 'reunion'
      from reu r
    union all
    select ('tarea:' || t.id)::text, 'sgc', t.titulo,
           (t.fecha_limite::timestamp at time zone p.tz), null::timestamptz, true, null::text, null::text,
           t.estado, 'tareas', t.id::text, false, 'tarea'
      from sgc.tareas t, p
     where t.asignado_a = p.uid and t.estado not in ('completada','cancelada') and t.fecha_limite is not null
       and (t.fecha_limite::timestamp at time zone p.tz) >= p.d and (t.fecha_limite::timestamp at time zone p.tz) < p.h
    union all
    select ('mant:' || m.id)::text, 'sgc',
           'Mantenimiento · ' || coalesce(v.placa, v.alias, 'vehículo') || coalesce(' · ' || nullif(m.tipo,''), ''),
           (m.fecha::timestamp at time zone p.tz), null::timestamptz, true, null::text, null::text,
           m.estado, 'mantenimientos', m.id::text, false, 'mantenimiento'
      from sgc.mantenimientos m
      left join sgc.vehiculos v on v.id = m.vehiculo_id, p
     where m.estado in ('pendiente','en_proceso') and m.fecha is not null
       and sgc.puede_ver_vehiculo(m.vehiculo_id, p.uid)
       and (m.fecha::timestamp at time zone p.tz) >= p.d and (m.fecha::timestamp at time zone p.tz) < p.h
    union all
    select ('docflota:' || v.id || ':' || d.k)::text, 'sgc',
           d.nombre || ' · ' || coalesce(v.placa, v.alias, 'vehículo'),
           (d.f::timestamp at time zone p.tz), null::timestamptz, true, null::text, null::text,
           'pendiente', 'vehiculos', v.id::text, false, 'doc_flota'
      from sgc.vehiculos v, p,
           lateral (values ('matricula', 'Vence matrícula', v.vencimiento_matricula),
                           ('seguro',    'Vence seguro',    v.vencimiento_seguro),
                           ('marbete',   'Vence marbete',   v.vencimiento_marbete)) as d(k, nombre, f)
     where v.activo and d.f is not null and sgc.puede_ver_vehiculo(v.id, p.uid)
       and (d.f::timestamp at time zone p.tz) >= p.d and (d.f::timestamp at time zone p.tz) < p.h
    union all
    -- pólizas de Aseguramiento: solo con el permiso del submódulo (sin número de póliza en el título)
    select ('poliza:' || s.id)::text, 'sgc',
           'Vence póliza · ' || coalesce(nullif(btrim(po.nombre || ' ' || coalesce(po.apellido, '')), ''), 'personal de obra'),
           (s.vence::timestamp at time zone p.tz), null::timestamptz, true, null::text, null::text,
           s.estado, 'personal_aseguramiento_solicitudes', s.id::text, false, 'poliza'
      from sgc.personal_aseguramiento_solicitudes s
      left join sgc.personal_obra po on po.id = s.personal_id, p
     where sgc.puede_ver_submodulo('rrhh.aseguramiento') and s.estado = 'asegurado' and s.vence is not null
       and (s.vence::timestamp at time zone p.tz) >= p.d and (s.vence::timestamp at time zone p.tz) < p.h
    union all
    -- capa agente
    select ('rec:' || a.id)::text, 'agente', a.texto, a.cuando, null::timestamptz, false, null::text, null::text,
           a.estado, 'agente_recordatorios', a.id::text, false, 'recordatorio'
      from sgc.agente_recordatorios a, p
     where a.usuario_id = p.uid and a.estado in ('pendiente','pospuesto') and a.cuando >= p.d and a.cuando < p.h
    union all
    select ('ent:' || en.id)::text, 'agente', coalesce(e.nombre, 'Entregable'), en.vence_at, null::timestamptz, false,
           null::text, null::text, en.estado, 'agente_entregas', en.id::text, false, 'entregable'
      from sgc.agente_entregas en
      left join sgc.agente_entregables e on e.id = en.entregable_id, p
     where en.usuario_id = p.uid and en.estado in ('pendiente','atrasado') and en.vence_at >= p.d and en.vence_at < p.h
  )
  select * from todos where (select auth.uid()) is not null order by inicio, titulo limit 1000;
$$;
revoke all on function sgc.calendario_mis_eventos(timestamptz, timestamptz) from public, anon;
grant execute on function sgc.calendario_mis_eventos(timestamptz, timestamptz) to authenticated, service_role;

-- ── 6) Envíos automáticos y crons ──────────────────────────────────────────────────────
insert into sgc.envios_automaticos (familia, nombre, activo) values
  ('calendario', 'Calendario espejo de Google (sincronización, renovación de canales)',
   (select coalesce(valor,'') <> 'dev' from sgc.config_entorno where clave = 'entorno'))
on conflict (familia) do nothing;

select cron.schedule('calendario-sync-respaldo', '*/5 * * * *', $cron$select case when sgc.envio_automatico_activo('calendario') then net.http_post(
    url := sgc.edge_base_url() || '/functions/v1/calendario-sync',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"modo":"cron"}'::jsonb) end;$cron$);
-- 03:20 RD (07:20 UTC): renueva los canales push que vencen en las próximas 36 h
select cron.schedule('calendario-canales-renovar', '20 7 * * *', $cron$select case when sgc.envio_automatico_activo('calendario') then net.http_post(
    url := sgc.edge_base_url() || '/functions/v1/calendario-sync',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"modo":"renovar"}'::jsonb) end;$cron$);
-- Retención: eventos terminados hace más de 90 días (corre siempre, no depende de la familia)
select cron.schedule('calendario-retencion', '40 8 * * *',
  $cron$delete from sgc.calendario_eventos where coalesce(fin, inicio) < now() - interval '90 days';$cron$);

commit;
