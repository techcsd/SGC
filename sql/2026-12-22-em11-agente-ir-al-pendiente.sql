-- EM11.6 / EM-H2: cada entregable del agente personal puede llevar una `ruta` («Ir al pendiente»).
-- Aditiva: agente_mi_panel() conserva su forma y solo agrega el campo `ruta` por entrega.
-- Probar: sql/tests/em11-agente-ir-al-pendiente.test.sql · Reversa: sql/_reversa/2026-12-22-em11-agente-ir-al-pendiente.reversa.sql

alter table sgc.agente_entregables add column if not exists ruta text;

-- Solo rutas verificadas en la app. El resto queda null (el botón no sale).
update sgc.agente_entregables set ruta = '/admin/reportes?estado=abierto&mas_de=48h'
 where ruta is null and nombre ilike 'Reportes de soporte sin responder%';
update sgc.agente_entregables set ruta = '/inventario/pendientes-cierre'
 where ruta is null and nombre ilike 'Conduces por cerrar%';
update sgc.agente_entregables set ruta = '/inventario/requisiciones'
 where ruta is null and nombre ilike 'Requisiciones sin atender%';
update sgc.agente_entregables set ruta = '/flota/combustible'
 where ruta is null and nombre ilike 'Combustible registrado%';

create or replace function sgc.agente_mi_panel()
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null then return null; end if;
  select jsonb_build_object(
    'agente', (select to_jsonb(ap) from sgc.agente_personal ap where ap.usuario_id = v_uid),
    'entregas', coalesce((select jsonb_agg(x order by x.vence_at) from (
        select en.id, e.nombre, e.frecuencia, e.detector, e.ruta, en.periodo, en.vence_at, en.estado, en.entregado_at, en.detectado_por
          from sgc.agente_entregas en join sgc.agente_entregables e on e.id = en.entregable_id
         where en.usuario_id = v_uid and (en.estado in ('pendiente','atrasado') or en.entregado_at > now() - interval '7 days')
         order by en.vence_at limit 60) x), '[]'::jsonb),
    'recordatorios', coalesce((select jsonb_agg(r order by r.cuando) from (
        select id, texto, cuando, repetir, origen, estado from sgc.agente_recordatorios
         where usuario_id = v_uid and estado in ('pendiente','enviado','pospuesto') order by cuando limit 60) r), '[]'::jsonb),
    'solicitudes', coalesce((select jsonb_agg(s order by s.created_at desc) from (
        select s.id, s.de_usuario, du.nombre as de_nombre, s.para_usuario, pu.nombre as para_nombre, s.pregunta, s.estado,
               s.respuesta, s.respondida_por, s.intentos, s.created_at, s.cerrada_at
          from sgc.agente_solicitudes s
          join sgc.usuarios du on du.id = s.de_usuario join sgc.usuarios pu on pu.id = s.para_usuario
         where (s.de_usuario = v_uid or s.para_usuario = v_uid) and s.created_at > now() - interval '30 days'
         order by s.created_at desc limit 40) s), '[]'::jsonb),
    'informes', coalesce((select jsonb_agg(i order by i.created_at desc) from (
        select id, tipo, periodo, created_at, pdf_path from sgc.agente_informes_personales
         where usuario_id = v_uid order by created_at desc limit 20) i), '[]'::jsonb),
    'contadores', jsonb_build_object(
        'por_entregar', (select count(*) from sgc.agente_entregas where usuario_id = v_uid and estado = 'pendiente'),
        'atrasadas', (select count(*) from sgc.agente_entregas where usuario_id = v_uid and estado = 'atrasado'),
        'recordatorios', (select count(*) from sgc.agente_recordatorios where usuario_id = v_uid and estado in ('pendiente','pospuesto')),
        'preguntas', (select count(*) from sgc.agente_solicitudes where para_usuario = v_uid and estado = 'abierta'))
  ) into v;
  return v;
end $$;
