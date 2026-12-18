-- EK1 (cierre de la ronda EJ, 18-dic-2026) — pendientes de EJ4:
--   1) RPC sgc.reunion_buscar_compa: búsqueda de texto en actas, transcripciones y acuerdos (herramienta `buscar_en_reuniones`
--      del conector y de Compa). Solo reuniones que la persona puede ver (sgc.puede_ver_reunion).
--   2) Crons de la edge reunion-procesar: reintento de grabaciones atoradas (cada 15 min) y borrado del audio crudo a los 90 días
--      (diario, por la Storage API — nunca DELETE en storage.objects).
-- Aditiva. Reversa: sql/_reversa/2026-12-18-ek1-reuniones-buscar-y-mantenimiento.reversa.sql
begin;

create or replace function sgc.reunion_buscar_compa(
  p_texto text, p_desde date default null, p_hasta date default null, p_obra text default null
) returns table(reunion_id uuid, titulo text, inicio timestamptz, estado text, obra text, fuente text, segundo integer, fragmento text)
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare v_q text := trim(coalesce(p_texto, ''));
begin
  if length(v_q) < 3 then raise exception 'Escribe al menos 3 letras para buscar.' using errcode = '22023'; end if;
  return query
  with vis as (
    select r.id, r.titulo, r.inicio, r.estado, p.nombre::text as obra
      from sgc.reuniones r left join sgc.proyectos p on p.id = r.proyecto_id
     where sgc.puede_ver_reunion(r.id) and r.estado <> 'cancelada'
       and (p_desde is null or r.inicio::date >= p_desde)
       and (p_hasta is null or r.inicio::date <= p_hasta)
       and (p_obra is null or trim(p_obra) = '' or p.nombre ilike '%'||trim(p_obra)||'%')
  ), hallazgos as (
    select v.id, 'titulo'::text as fuente, null::int as segundo, v.titulo as frag from vis v where v.titulo ilike '%'||v_q||'%'
    union all
    select v.id, 'acta', null, left(a.resumen, 400) from vis v join sgc.reunion_actas a on a.reunion_id = v.id where a.resumen ilike '%'||v_q||'%'
    union all
    select v.id, 'acuerdo', null, ac.texto from vis v join sgc.reunion_acuerdos ac on ac.reunion_id = v.id where ac.texto ilike '%'||v_q||'%'
    union all
    select v.id, 'transcripcion', coalesce((s->>'segundo')::int, 0), left(s->>'texto', 400)
      from vis v join sgc.reunion_actas a on a.reunion_id = v.id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(a.transcripcion) = 'array' then a.transcripcion else '[]'::jsonb end) s
     where s->>'texto' ilike '%'||v_q||'%'
  )
  select v.id, v.titulo, v.inicio, v.estado, v.obra, h.fuente, h.segundo, h.frag
    from hallazgos h join vis v on v.id = h.id
   order by v.inicio desc, h.segundo nulls first
   limit 30;
end $$;
grant execute on function sgc.reunion_buscar_compa(text, date, date, text) to authenticated;

-- Crons (mismo patrón que sgc-wa-purgar-media: x-sync-secret del vault).
do $$ begin perform cron.unschedule('sgc-reunion-reintentar'); exception when others then null; end $$;
select cron.schedule('sgc-reunion-reintentar', '*/15 * * * *', $cron$
  select net.http_post(url := sgc.edge_url('reunion-procesar'),
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"tarea":"reintentar"}'::jsonb)
$cron$);
do $$ begin perform cron.unschedule('sgc-reunion-purgar-audio'); exception when others then null; end $$;
select cron.schedule('sgc-reunion-purgar-audio', '45 8 * * *', $cron$
  select net.http_post(url := sgc.edge_url('reunion-procesar'),
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"tarea":"purgar_audio"}'::jsonb)
$cron$);

commit;
