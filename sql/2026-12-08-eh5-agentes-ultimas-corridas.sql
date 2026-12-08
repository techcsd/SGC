-- EH5 — "Última corrida en el servidor": lo que prueba que los agentes trabajan con la pantalla cerrada.
-- Lee pg_cron (solo jobs de agentes) y devuelve, por job, frecuencia y última corrida buena/fallida.
-- Aditiva. Reversa: sql/_reversa/2026-12-08-eh5-agentes-ultimas-corridas.sql.
create or replace function sgc.agentes_ultimas_corridas()
returns table (job text, frecuencia text, ultima_ok timestamptz, ultimo_estado text, fallos_24h int)
language plpgsql stable security definer set search_path to 'sgc', 'cron', 'pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
  select j.jobname::text,
         j.schedule::text,
         (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded'),
         (select d.status::text from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1),
         (select count(*)::int from cron.job_run_details d
           where d.jobid = j.jobid and d.status = 'failed' and d.start_time > now() - interval '24 hours')
  from cron.job j
  where j.jobname like 'agente-%' or j.jobname like 'sgc-agente-%'
  order by j.jobname;
end;
$$;
revoke all on function sgc.agentes_ultimas_corridas() from public, anon;
grant execute on function sgc.agentes_ultimas_corridas() to authenticated, service_role;
