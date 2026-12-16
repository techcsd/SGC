-- Reversa de ej2: vuelve a la forma de cr1-fase6 (sin preguntas_reales / uso_skill).
create or replace function sgc.claude_mi_conexion()
 returns jsonb language sql stable security invoker set search_path to 'sgc', 'pg_temp'
as $function$
  select jsonb_build_object(
    'conectado', exists(select 1 from sgc.claude_llamadas where usuario_id = auth.uid()),
    'desde', (select min(creado_en) from sgc.claude_llamadas where usuario_id = auth.uid()),
    'ultima_actividad', (select max(creado_en) from sgc.claude_llamadas where usuario_id = auth.uid()),
    'consultas_7d', (select count(*) from sgc.claude_llamadas where usuario_id = auth.uid() and creado_en > now() - interval '7 days'),
    'borradores_pendientes', (select count(*) from sgc.claude_borradores where usuario_id = auth.uid() and estado = 'pendiente' and expira_en > now())
  );
$function$;
