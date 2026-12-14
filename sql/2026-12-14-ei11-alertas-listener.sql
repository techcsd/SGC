-- EI1 + EI11 (14-dic-2026) — alertas del listener de WhatsApp sin spam + código de vinculación efímero.
-- Causa: el cron de latido (cada 5 min) mandaba un correo cada vez que pasaban 10 min sin alerta -> ~144 correos/día
-- POR ENTORNO (dev también tenía una fila de listener muerta) y reventaba la cuota de Resend.
-- Aditiva e idempotente. Reversa: sql/_reversa/2026-12-14-ei11-alertas-listener.reversa.sql

-- 1) Configuración: cada cuántas horas se recuerda una caída que sigue (default 24).
alter table sgc.wa_config
  add column if not exists recordatorio_latido_horas integer not null default 24
  check (recordatorio_latido_horas between 1 and 168);
comment on column sgc.wa_config.recordatorio_latido_horas is 'EI11 — horas entre recordatorios mientras el listener siga caído (la 1.ª alerta sale al caer; recuperación = 1 correo).';

-- 2) Equipos retirados (no alertan).
alter table sgc.wa_listener_estado
  add column if not exists retirado boolean not null default false,
  add column if not exists estado_desde timestamptz;
comment on column sgc.wa_listener_estado.retirado is 'EI11 — equipo dado de baja: la vigilancia de latido lo ignora.';
comment on column sgc.wa_listener_estado.estado_desde is 'EI1 — desde cuándo está en el estado actual (lo llena wa-ingest al cambiar de estado).';

-- 3) Tope global de alertas de infraestructura por correo (20/día, hora RD) + cola de pendientes para el resumen.
create table if not exists sgc.alertas_infra_log (
  id          uuid primary key default gen_random_uuid(),
  creado_en   timestamptz not null default now(),
  dia_rd      date not null default ((now() at time zone 'America/Santo_Domingo')::date),
  clave       text not null,
  asunto      text,
  enviada     boolean not null,
  resumida_en timestamptz
);
create index if not exists idx_alertas_infra_log_dia on sgc.alertas_infra_log (dia_rd, enviada);
alter table sgc.alertas_infra_log enable row level security;
drop policy if exists alertas_infra_log_sel on sgc.alertas_infra_log;
create policy alertas_infra_log_sel on sgc.alertas_infra_log for select to authenticated
  using (sgc.puede_ver_submodulo('tecnologia.wa_grupos'));
grant select on sgc.alertas_infra_log to authenticated;
grant all on sgc.alertas_infra_log to service_role;

-- ¿Se puede mandar este correo de alerta? Sí si hoy (RD) van menos de p_tope enviados; si no, queda pendiente
-- para el resumen del día siguiente. Solo service_role (las edge functions).
create or replace function sgc.alerta_infra_puede_enviar(p_clave text, p_asunto text default null, p_tope integer default 20)
returns boolean
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_hoy date := (now() at time zone 'America/Santo_Domingo')::date; v_n integer; v_ok boolean;
begin
  select count(*) into v_n from sgc.alertas_infra_log where dia_rd = v_hoy and enviada;
  v_ok := v_n < greatest(p_tope, 1);
  insert into sgc.alertas_infra_log (clave, asunto, enviada) values (coalesce(p_clave, '?'), left(p_asunto, 200), v_ok);
  return v_ok;
end $$;
revoke all on function sgc.alerta_infra_puede_enviar(text, text, integer) from public, anon, authenticated;
grant execute on function sgc.alerta_infra_puede_enviar(text, text, integer) to service_role;

-- Toma (y marca) los pendientes de días anteriores para mandarlos en UN resumen.
create or replace function sgc.alerta_infra_tomar_pendientes()
returns table (clave text, asunto text, creado_en timestamptz)
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  return query
  with t as (
    update sgc.alertas_infra_log l set resumida_en = now()
     where not l.enviada and l.resumida_en is null
       and l.dia_rd < (now() at time zone 'America/Santo_Domingo')::date
    returning l.clave, l.asunto, l.creado_en
  )
  select t.clave, t.asunto, t.creado_en from t order by t.creado_en;
end $$;
revoke all on function sgc.alerta_infra_tomar_pendientes() from public, anon, authenticated;
grant execute on function sgc.alerta_infra_tomar_pendientes() to service_role;

-- 4) Código de vinculación efímero (1 fila por equipo, se sobrescribe, vence en 60 s). Solo admin/Tecnología lo ven.
create table if not exists sgc.wa_vinculacion (
  host       text primary key,
  qr         text,
  codigo     text,
  vence_en   timestamptz not null,
  creado_en  timestamptz not null default now()
);
comment on table sgc.wa_vinculacion is 'EI1 — QR/código para vincular el número desde el SGC. Efímero: 1 fila por host, vence a los 60 s, se borra al pasar a conectado. Nunca va a historial ni a correos.';
alter table sgc.wa_vinculacion enable row level security;
drop policy if exists wa_vinculacion_sel on sgc.wa_vinculacion;
create policy wa_vinculacion_sel on sgc.wa_vinculacion for select to authenticated
  using (vence_en > now() and (select sgc.is_admin() or sgc.es_tecnologia()));
grant select on sgc.wa_vinculacion to authenticated;
grant all on sgc.wa_vinculacion to service_role;

-- 5) Retirar un equipo (admin / Tecnología): deja de alertar.
create or replace function sgc.wa_listener_retirar(p_host text, p_retirado boolean default true)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  update sgc.wa_listener_estado set retirado = coalesce(p_retirado, true) where host = p_host;
  if not found then raise exception 'host_no_existe' using errcode = 'P0002'; end if;
end $$;
revoke all on function sgc.wa_listener_retirar(text, boolean) from public, anon;
grant execute on function sgc.wa_listener_retirar(text, boolean) to authenticated, service_role;
