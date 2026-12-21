-- EL2 — Reporte por nota de voz (Soporte): la persona graba, el sistema transcribe y resume, y el reporte
-- llega ya lleno; el admin lo lee sin tener que escuchar. Ley 172-13: consentimiento de IA verificado en el servidor,
-- audio privado (bucket `reportes`: solo autor y admin) y retención de 90 días tras resolver/descartar.
-- Decisión: el audio vive en el bucket `reportes` con su ruta en reportes_usuario (NO en audio_notas, cuya política
-- de lectura es abierta a todo usuario autenticado).
--   node scripts/apply-migration.mjs sql/2026-12-18-el2-reportes-voz.sql --env dev
begin;
set local search_path = sgc, public;

alter table sgc.reportes_usuario
  add column if not exists origen text not null default 'texto',
  add column if not exists voz_audio_path text,
  add column if not exists voz_duracion_s integer,
  add column if not exists voz_transcripcion text,
  add column if not exists voz_resumen jsonb,
  add column if not exists voz_estado text,
  add column if not exists voz_audio_borrado_en timestamptz;

alter table sgc.reportes_usuario drop constraint if exists reportes_usuario_origen_check;
alter table sgc.reportes_usuario add constraint reportes_usuario_origen_check check (origen in ('texto', 'voz'));
alter table sgc.reportes_usuario drop constraint if exists reportes_usuario_voz_estado_check;
alter table sgc.reportes_usuario add constraint reportes_usuario_voz_estado_check
  check (voz_estado is null or voz_estado in ('pendiente', 'listo', 'fallo', 'sin_consentimiento'));
alter table sgc.reportes_usuario drop constraint if exists reportes_usuario_voz_duracion_check;
alter table sgc.reportes_usuario add constraint reportes_usuario_voz_duracion_check
  check (voz_duracion_s is null or (voz_duracion_s >= 0 and voz_duracion_s <= 600));

create index if not exists reportes_usuario_voz_pendiente_idx on sgc.reportes_usuario (created_at)
  where origen = 'voz' and voz_estado = 'pendiente';

-- El bucket `reportes` solo admitía imágenes/documentos: se agregan los formatos de audio de los navegadores y del teléfono.
update storage.buckets
   set allowed_mime_types = (
     select array_agg(distinct m) from unnest(coalesce(allowed_mime_types, '{}'::text[]) ||
       array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/aac', 'audio/3gpp', 'audio/x-wav']) m)
 where id = 'reportes';

-- crear_reporte_app: versión nueva con parámetros de voz CON DEFAULT (la app vieja, que manda 5 parámetros, sigue
-- funcionando) y se borra la vieja de 5 en la misma migración (sin sobrecarga: guardián EL-H2).
drop function if exists sgc.crear_reporte_app(uuid, text, text, text, jsonb);

create or replace function sgc.crear_reporte_app(
  p_id uuid, p_tipo text, p_asunto text, p_descripcion text, p_fotos jsonb default '[]'::jsonb,
  p_audio_path text default null, p_audio_duracion integer default null,
  p_voz_transcripcion text default null, p_voz_resumen jsonb default null, p_voz_estado text default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  -- Normaliza el vocabulario de la app al canónico del web. El CHECK
  -- `reportes_usuario_tipo_check` solo admite comentario/bug/sugerencia.
  v_tipo text := case lower(coalesce(nullif(btrim(p_tipo), ''), 'comentario'))
    when 'error'      then 'bug'
    when 'bug'        then 'bug'
    when 'mejora'     then 'sugerencia'
    when 'sugerencia' then 'sugerencia'
    when 'duda'       then 'comentario'
    when 'comentario' then 'comentario'
    else 'comentario' -- cualquier otro valor: nunca rechazar un reporte por el tipo
  end;
  v_audio text := nullif(btrim(coalesce(p_audio_path, '')), '');
  v_estado text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if exists (select 1 from sgc.reportes_usuario where id = p_id) then return p_id; end if;

  -- EL2 — el audio solo puede vivir en la carpeta del propio autor (<usuario>/<reporte>/…).
  if v_audio is not null and split_part(v_audio, '/', 1) <> auth.uid()::text then
    raise exception 'El audio debe estar en tu carpeta.' using errcode = '42501';
  end if;
  v_estado := case
    when v_audio is null then null
    when p_voz_estado in ('pendiente', 'listo', 'fallo', 'sin_consentimiento') then p_voz_estado
    else 'pendiente'
  end;

  insert into sgc.reportes_usuario (id, usuario_id, tipo, asunto, descripcion, estado,
                                    origen, voz_audio_path, voz_duracion_s, voz_transcripcion, voz_resumen, voz_estado)
  values (p_id, auth.uid(), v_tipo,
          coalesce(nullif(p_asunto, ''), case when v_audio is null then 'Reporte desde la app' else 'Reporte por voz' end),
          coalesce(nullif(btrim(coalesce(p_descripcion, '')), ''), case when v_audio is not null then 'Nota de voz: la transcripción se agrega en unos minutos.' else '' end), 'abierto',
          case when v_audio is null then 'texto' else 'voz' end, v_audio,
          least(greatest(p_audio_duracion, 0), 600), left(p_voz_transcripcion, 20000), p_voz_resumen, v_estado);

  insert into sgc.reportes_usuario_fotos (reporte_id, storage_path)
  select p_id, f->>'storage_path'
  from jsonb_array_elements(coalesce(p_fotos, '[]'::jsonb)) f
  where nullif(f->>'storage_path', '') is not null;

  return p_id;
end;
$function$;
revoke all on function sgc.crear_reporte_app(uuid, text, text, text, jsonb, text, integer, text, jsonb, text) from public, anon;
grant execute on function sgc.crear_reporte_app(uuid, text, text, text, jsonb, text, integer, text, jsonb, text) to authenticated, service_role;

-- Herramientas MCP/Compa: el detalle del reporte trae origen, resumen y transcripción (no el audio).
create or replace function sgc.detalle_reporte_soporte(p_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_r sgc.reportes_usuario%rowtype;
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'No tienes acceso a los reportes de soporte.' using errcode = '42501';
  end if;

  select * into v_r from sgc.reportes_usuario where id = p_id;
  if not found then
    raise exception 'Reporte no encontrado.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', v_r.id, 'tipo', v_r.tipo, 'asunto', v_r.asunto, 'descripcion', v_r.descripcion,
    'estado', v_r.estado,
    'autor_id', v_r.usuario_id,
    'autor_nombre', (select nombre from sgc.usuarios where id = v_r.usuario_id),
    'asignado_a', v_r.asignado_a,
    'asignado_nombre', (select nombre from sgc.usuarios where id = v_r.asignado_a),
    'respuesta_admin', v_r.respuesta_admin,
    'created_at', v_r.created_at, 'updated_at', v_r.updated_at, 'resuelto_en', v_r.resuelto_en,
    'fotos_count', (select count(*) from sgc.reportes_usuario_fotos f where f.reporte_id = v_r.id),
    'origen', v_r.origen,
    'voz_estado', v_r.voz_estado,
    'voz_resumen', v_r.voz_resumen,
    'voz_transcripcion', v_r.voz_transcripcion,
    'historial_estado', coalesce((
      select jsonb_agg(jsonb_build_object(
               'cuando', a.creado_en, 'quien', au.nombre, 'cambios', a.cambios
             ) order by a.creado_en)
        from sgc.auditoria a
        left join sgc.usuarios au on au.id = a.actor_id
       where a.tabla = 'reportes_usuario' and a.registro_id = v_r.id::text and a.accion = 'UPDATE'
    ), '[]'::jsonb)
  );
end;
$function$;

-- Crons: (1) llena los reportes de voz que llegaron sin transcribir (app sin señal) cada 5 min;
-- (2) borra los audios de reportes resueltos/descartados hace más de 90 días (por la Storage API, desde la edge).
select cron.schedule('reporte-voz-servidor', '*/5 * * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/reporte-desde-voz',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"modo":"servidor"}'::jsonb);$cron$);
select cron.schedule('reporte-voz-purga', '30 8 * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/reporte-desde-voz',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"modo":"purga"}'::jsonb);$cron$);

commit;
