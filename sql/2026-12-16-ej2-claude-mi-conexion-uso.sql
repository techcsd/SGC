-- EJ2 (ronda 16-dic-2026) — «Empieza aquí» del módulo Claude se comprueba solo:
--   preguntas_reales = consultas del conector que NO son de "arranque" (quien_soy / que_puedo_consultar / mis_permisos)
--   uso_skill        = el conector registró lectura de una skill (leer_skill_claude / mis_skills_claude)
-- Mismos campos de antes (aditivo), security invoker como siempre (la RLS de claude_llamadas limita a «lo mío»).
begin;

create or replace function sgc.claude_mi_conexion()
 returns jsonb
 language sql stable security invoker set search_path to 'sgc', 'pg_temp'
as $function$
  select jsonb_build_object(
    'conectado', exists(select 1 from sgc.claude_llamadas where usuario_id = auth.uid()),
    'desde', (select min(creado_en) from sgc.claude_llamadas where usuario_id = auth.uid()),
    'ultima_actividad', (select max(creado_en) from sgc.claude_llamadas where usuario_id = auth.uid()),
    'consultas_7d', (select count(*) from sgc.claude_llamadas where usuario_id = auth.uid() and creado_en > now() - interval '7 days'),
    'borradores_pendientes', (select count(*) from sgc.claude_borradores where usuario_id = auth.uid() and estado = 'pendiente' and expira_en > now()),
    'preguntas_reales', (select count(*) from sgc.claude_llamadas
                          where usuario_id = auth.uid() and ok is not false
                            and herramienta not in ('quien_soy', 'que_puedo_consultar', 'mis_permisos', 'leer_skill_claude', 'mis_skills_claude')),
    'uso_skill', exists(select 1 from sgc.claude_llamadas
                         where usuario_id = auth.uid() and herramienta in ('leer_skill_claude', 'mis_skills_claude'))
  );
$function$;
grant execute on function sgc.claude_mi_conexion() to authenticated;

commit;
