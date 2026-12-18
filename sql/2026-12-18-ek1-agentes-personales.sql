-- ============================================================================
-- EK1 (PROMPT-174, ronda EK) — Agentes personales por rol.
--   Un agente por persona, alimentado por una plantilla por rol y por un libro de
--   hechos común. Autonomía: SOLO recordar, avisar, preguntar, insistir, responder con
--   hechos permitidos y armar reportes. Todo lo que crea registros es borrador.
--
--   1) agente_plantillas_rol · agente_personal · agente_entregables · agente_entregas
--      · agente_hechos · agente_recordatorios · agente_solicitudes · agente_informes_personales
--   2) Funciones: registrar hecho (nunca lanza), permiso de ver hecho, generar/reconciliar
--      entregas, recordatorios, solicitudes, panel y equipo.
--   3) Triggers detectores (after insert/update, con exception → nunca rompen la escritura).
--   4) Semillas por rol (semilla_ek = true: son PROPUESTA, los jefes las ajustan).
--   5) Chat: conversación «Mi agente» (tipo 'agente') + remitente_agente.
--   6) Push por producto (csd_app / csd_chat / sgc_web).
--   7) Familia 'agentes_personales' en envios_automaticos + parámetro de tope + crons.
--   8) EK-H2: agente_destinatarios lee de la plantilla del rol (sin cambiar a quién avisa hoy).
-- Aditiva. Reversa: sql/_reversa/2026-12-18-ek1-agentes-personales.reversa.sql
-- Prueba: sql/tests/ek1-agentes-personales.test.sql
-- ============================================================================
begin;

-- ── 0) Catálogo de agentes: una sola clave nueva (el MOTOR, no 67 filas) ───────────────
alter table sgc.agentes drop constraint if exists agentes_clave_check;
alter table sgc.agentes add constraint agentes_clave_check check (clave in (
  'vigia','capataz','soporte','auditor','escriba','cronista','pendientes','ingeniero','guardian',
  'vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler','personal'));
insert into sgc.agentes (clave, nombre, rol, nivel_max, ambito) values
  ('personal','Agente personal','Motor de los agentes personales por rol: recordatorios, entregables, preguntas entre agentes y reportes por persona. Solo recuerda, avisa, pregunta y reporta; lo que crea registros es borrador.',1,'sistema')
on conflict (clave) do nothing;

-- ── 1) Tablas ─────────────────────────────────────────────────────────────────────────

-- 1.1 Plantilla por rol
create table if not exists sgc.agente_plantillas_rol (
  rol_id integer primary key references sgc.roles(id) on delete cascade,
  activo boolean not null default true,
  instrucciones text not null default '',
  herramientas text[] not null default array['crear_recordatorio','mis_recordatorios','mis_entregables','preguntar_a_agente','mi_agenda','recordar'],
  autonomia jsonb not null default jsonb_build_object(
    'solo', jsonb_build_array('recordar','avisar','preguntar','insistir','responder_con_hechos','reportes'),
    'borrador', jsonb_build_array('tareas','requisiciones','mensajes','reuniones'),
    'nunca', jsonb_build_array('inventario','conduces','dinero','aprobar','borrar')),
  reportes jsonb not null default jsonb_build_array(
    jsonb_build_object('tipo','manana','hora','07:00','dias', jsonb_build_array(1,2,3,4,5,6)),
    jsonb_build_object('tipo','dia','hora','18:00','dias', jsonb_build_array(1,2,3,4,5)),
    jsonb_build_object('tipo','semana','hora','16:00','dias', jsonb_build_array(5))),
  tope_diario_usd numeric not null default 0.50 check (tope_diario_usd >= 0),
  persona_puede_cambiar_hora boolean not null default true,
  ve_equipo_de text[] not null default '{}',        -- códigos de rol cuyo equipo ve («*» = todos)
  recibe_avisos text[] not null default '{}',       -- ámbitos de agente (flota/inventario) — EK-H2
  semilla_ek boolean not null default false,
  updated_by uuid references sgc.usuarios(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 1.2 Agente personal (uno por usuario real y activo)
create table if not exists sgc.agente_personal (
  usuario_id uuid primary key references sgc.usuarios(id) on delete cascade,
  activo boolean not null default true,
  pausado boolean not null default false,
  ajustes jsonb not null default jsonb_build_object(
    'canales', jsonb_build_object('campana', true, 'push', true, 'correo', false, 'whatsapp', false),
    'silencio', jsonb_build_object('desde','19:00','hasta','06:30','domingo', true),
    'hora_reportes', null,
    'avisos_mensajes_en', 'auto',
    'recordar_evento_min', 15),
  ultima_corrida timestamptz,
  created_at timestamptz not null default now()
);

-- 1.3 Entregables (por rol o por persona)
create table if not exists sgc.agente_entregables (
  id uuid primary key default gen_random_uuid(),
  rol_id integer references sgc.roles(id) on delete cascade,
  usuario_id uuid references sgc.usuarios(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  frecuencia text not null check (frecuencia in ('diaria','semanal','mensual','por_evento')),
  dias integer[] not null default '{1,2,3,4,5,6}',  -- ISO: 1=lun … 7=dom (mensual: día del mes)
  hora_limite time not null default '17:00',
  detector text not null default 'manual' check (detector in (
    'bitacora_dia','informe_semanal_obra','requisicion_semana','tarea_completada','documento_subido',
    'personal_doc_firmado','combustible_registro','checklist_vehiculo','manual')),
  parametros jsonb not null default '{}',
  espera_rol_id integer references sgc.roles(id) on delete set null,
  espera_usuario_id uuid references sgc.usuarios(id) on delete set null,
  recordar jsonb not null default '["-30m","limite"]',
  activo boolean not null default true,
  semilla_ek boolean not null default false,
  created_at timestamptz not null default now(),
  constraint agente_entregables_dueno check ((rol_id is not null) <> (usuario_id is not null))
);
create index if not exists agente_entregables_rol_idx on sgc.agente_entregables (rol_id) where activo;
create index if not exists agente_entregables_usuario_idx on sgc.agente_entregables (usuario_id) where activo;

-- 1.4 Entregas (persona × entregable × periodo)
create table if not exists sgc.agente_entregas (
  id uuid primary key default gen_random_uuid(),
  entregable_id uuid not null references sgc.agente_entregables(id) on delete cascade,
  usuario_id uuid not null references sgc.usuarios(id) on delete cascade,
  periodo date not null,
  vence_at timestamptz,
  estado text not null default 'pendiente' check (estado in ('pendiente','entregado','atrasado','exento')),
  entregado_at timestamptz,
  evidencia_tabla text,
  evidencia_id uuid,
  evidencia_nota text,
  detectado_por text check (detectado_por in ('trigger','conciliacion','manual')),
  aviso_previo_at timestamptz,
  aviso_atraso_at timestamptz,
  created_at timestamptz not null default now(),
  unique (entregable_id, usuario_id, periodo)
);
create index if not exists agente_entregas_usuario_idx on sgc.agente_entregas (usuario_id, estado, vence_at);

-- 1.5 Libro de hechos
create table if not exists sgc.agente_hechos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  usuario_id uuid references sgc.usuarios(id) on delete set null,
  proyecto_id uuid,
  ref_tabla text,
  ref_id uuid,
  resumen text not null,
  ocurrido_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists agente_hechos_usuario_idx on sgc.agente_hechos (usuario_id, ocurrido_at desc);
create unique index if not exists agente_hechos_ref_uq on sgc.agente_hechos (ref_tabla, ref_id, tipo) where ref_id is not null;

-- 1.6 Recordatorios
create table if not exists sgc.agente_recordatorios (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references sgc.usuarios(id) on delete cascade,
  texto text not null check (length(trim(texto)) > 0 and length(texto) <= 500),
  cuando timestamptz not null,
  repetir jsonb,                                     -- {"tipo":"diaria"|"semanal"|"dias","dias":[1,3]}
  origen text not null default 'usuario' check (origen in ('usuario','agente','entregable','calendario')),
  ref text,
  estado text not null default 'pendiente' check (estado in ('pendiente','enviado','pospuesto','hecho','cancelado')),
  canal text not null default 'auto',
  enviado_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists agente_recordatorios_pend_idx on sgc.agente_recordatorios (cuando) where estado in ('pendiente','pospuesto');
create index if not exists agente_recordatorios_usuario_idx on sgc.agente_recordatorios (usuario_id, estado, cuando);

-- 1.7 Preguntas entre agentes
create table if not exists sgc.agente_solicitudes (
  id uuid primary key default gen_random_uuid(),
  de_usuario uuid not null references sgc.usuarios(id) on delete cascade,
  para_usuario uuid not null references sgc.usuarios(id) on delete cascade,
  pregunta text not null check (length(trim(pregunta)) > 0 and length(pregunta) <= 1000),
  contexto jsonb not null default '{}',
  estado text not null default 'abierta' check (estado in ('abierta','respondida_auto','respondida','vencida','cancelada')),
  respuesta text,
  respondida_por text check (respondida_por in ('agente','persona')),
  intentos integer not null default 0,
  proximo_intento timestamptz,
  created_at timestamptz not null default now(),
  cerrada_at timestamptz,
  constraint agente_solicitudes_distintos check (de_usuario <> para_usuario)
);
create index if not exists agente_solicitudes_para_idx on sgc.agente_solicitudes (para_usuario, estado);
create index if not exists agente_solicitudes_de_idx on sgc.agente_solicitudes (de_usuario, estado);
create index if not exists agente_solicitudes_pend_idx on sgc.agente_solicitudes (proximo_intento) where estado = 'abierta';

-- 1.8 Informes personales
create table if not exists sgc.agente_informes_personales (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references sgc.usuarios(id) on delete cascade,
  tipo text not null check (tipo in ('dia','semana','equipo','manana')),
  periodo date not null,
  contenido_md text not null default '',
  pdf_path text,
  enviado_at timestamptz,
  created_at timestamptz not null default now(),
  unique (usuario_id, tipo, periodo)
);
create index if not exists agente_informes_personales_idx on sgc.agente_informes_personales (usuario_id, created_at desc);

-- ── 2) Auxiliares ───────────────────────────────────────────────────────────────────────

create or replace function sgc.agente_usuario_tiene_rol(p_usuario uuid, p_codigos text[])
returns boolean language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                  where ur.usuario_id = p_usuario and r.codigo = any(p_codigos));
$$;

create or replace function sgc.agente_usuario_tiene_modulo(p_usuario uuid, p_modulos text[])
returns boolean language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                  where ur.usuario_id = p_usuario and (r.codigo = 'admin' or r.modulos && p_modulos));
$$;

-- Inicio del periodo de una fecha según la frecuencia (diaria: el día; semanal: lunes; mensual: día 1)
create or replace function sgc.agente_periodo_de(p_frecuencia text, p_fecha date)
returns date language sql immutable as $$
  select case p_frecuencia when 'semanal' then date_trunc('week', p_fecha)::date
                           when 'mensual' then date_trunc('month', p_fecha)::date
                           else p_fecha end;
$$;

-- Registro de errores de los detectores (nunca rompe)
create or replace function sgc.agente_log_error(p_origen text, p_mensaje text)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  insert into sgc.app_error_reports (platform, error_type, message, source, context)
  values ('db', 'other', left(p_mensaje, 500), 'web', jsonb_build_object('origen', p_origen, 'modulo', 'agente_personal'));
exception when others then null;
end $$;

-- ── 3) Libro de hechos y cierre de entregas ─────────────────────────────────────────────

-- Cierra las entregas pendientes/atrasadas que coincidan con un hecho. Devuelve cuántas cerró.
create or replace function sgc.agente_cerrar_entregas_por_hecho(p_hecho uuid, p_por text default 'trigger')
returns integer language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare h sgc.agente_hechos%rowtype; n integer := 0;
begin
  select * into h from sgc.agente_hechos where id = p_hecho;
  if not found or h.usuario_id is null then return 0; end if;
  with cand as (
    select en.id
      from sgc.agente_entregas en
      join sgc.agente_entregables e on e.id = en.entregable_id
     where en.usuario_id = h.usuario_id
       and en.estado in ('pendiente','atrasado')
       and e.detector = h.tipo
       and en.periodo = sgc.agente_periodo_de(e.frecuencia, (h.ocurrido_at at time zone 'America/Santo_Domingo')::date)
       and (not (e.parametros ? 'categoria')
            or e.parametros ->> 'categoria' is not distinct from (select split_part(h.resumen, '|', 2)))
  ), up as (
    update sgc.agente_entregas en
       set estado = 'entregado', entregado_at = h.ocurrido_at, evidencia_tabla = h.ref_tabla,
           evidencia_id = h.ref_id, detectado_por = p_por
      from cand where en.id = cand.id
    returning 1)
  select count(*) into n from up;
  return n;
exception when others then
  perform sgc.agente_log_error('cerrar_entregas', sqlerrm);
  return 0;
end $$;

-- Inserta el hecho (idempotente por origen) y cierra entregas. NUNCA lanza.
create or replace function sgc.agente_registrar_hecho(
  p_tipo text, p_usuario uuid, p_proyecto uuid, p_ref_tabla text, p_ref_id uuid, p_resumen text,
  p_ocurrido timestamptz default now(), p_por text default 'trigger')
returns uuid language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_id uuid;
begin
  insert into sgc.agente_hechos (tipo, usuario_id, proyecto_id, ref_tabla, ref_id, resumen, ocurrido_at)
  values (p_tipo, p_usuario, p_proyecto, p_ref_tabla, p_ref_id, left(coalesce(p_resumen, p_tipo), 300), coalesce(p_ocurrido, now()))
  on conflict (ref_tabla, ref_id, tipo) where ref_id is not null do nothing
  returning id into v_id;
  if v_id is not null then perform sgc.agente_cerrar_entregas_por_hecho(v_id, p_por); end if;
  return v_id;
exception when others then
  perform sgc.agente_log_error('registrar_hecho:' || coalesce(p_tipo, '?'), sqlerrm);
  return null;
end $$;

-- ¿Puede `p_viewer` ver este hecho? Reusa el criterio de la tabla de origen (por rol/módulo/obra).
-- RRHH sensible (documentos firmados de personal) = solo dueño, RRHH y admin.
create or replace function sgc.agente_puede_ver_hecho(p_viewer uuid, p_hecho uuid)
returns boolean language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
declare h sgc.agente_hechos%rowtype;
begin
  select * into h from sgc.agente_hechos where id = p_hecho;
  if not found or p_viewer is null then return false; end if;
  if h.usuario_id = p_viewer then return true; end if;
  if sgc.agente_usuario_tiene_rol(p_viewer, array['admin']) then return true; end if;
  case h.tipo
    when 'bitacora_dia','informe_semanal_obra','requisicion_semana','tarea_completada','documento_subido' then
      return (h.proyecto_id is not null and sgc.es_mia_proyecto(h.proyecto_id, p_viewer))
          or sgc.agente_usuario_tiene_modulo(p_viewer, array['proyectos','direccion']);
    when 'combustible_registro','checklist_vehiculo' then
      return sgc.agente_usuario_tiene_rol(p_viewer, array['jefe_flota','logistica','gerencia','direccion']);
    when 'personal_doc_firmado' then
      return sgc.agente_usuario_tiene_rol(p_viewer, array['jefe_rrhh','abogado']);
    else
      return false;
  end case;
exception when others then return false;
end $$;

-- ── 4) Triggers detectores (after, baratos, jamás rompen la escritura original) ─────────

create or replace function sgc.tg_agente_hecho_bitacora() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if new.tipo = 'parte_diario' and not coalesce(new.es_prueba, false) and new.usuario_id is not null then
      perform sgc.agente_registrar_hecho('bitacora_dia', new.usuario_id, new.proyecto_id, 'bitacoras', new.id,
        'Parte diario del ' || to_char(new.fecha, 'DD/MM'), coalesce(new.created_at, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_bitacora', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_bitacora on sgc.bitacoras;
create trigger agente_hecho_bitacora after insert on sgc.bitacoras
  for each row execute function sgc.tg_agente_hecho_bitacora();

create or replace function sgc.tg_agente_hecho_informe() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if new.estado = 'enviado' and (tg_op = 'INSERT' or old.estado is distinct from 'enviado') and new.creado_por is not null then
      perform sgc.agente_registrar_hecho('informe_semanal_obra', new.creado_por, new.proyecto_id, 'informes_semanales', new.id,
        'Informe semanal de obra enviado', coalesce(new.enviado_en, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_informe', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_informe on sgc.informes_semanales;
create trigger agente_hecho_informe after insert or update of estado on sgc.informes_semanales
  for each row execute function sgc.tg_agente_hecho_informe();

create or replace function sgc.tg_agente_hecho_requisicion() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if not coalesce(new.es_prueba, false) and new.solicitante_id is not null then
      perform sgc.agente_registrar_hecho('requisicion_semana', new.solicitante_id, new.proyecto_id, 'solicitudes_material', new.id,
        'Requisición ' || coalesce(new.folio::text, ''), coalesce(new.created_at, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_requisicion', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_requisicion on sgc.solicitudes_material;
create trigger agente_hecho_requisicion after insert on sgc.solicitudes_material
  for each row execute function sgc.tg_agente_hecho_requisicion();

create or replace function sgc.tg_agente_hecho_tarea() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if new.estado = 'completada' and old.estado is distinct from 'completada' and new.asignado_a is not null then
      perform sgc.agente_registrar_hecho('tarea_completada', new.asignado_a, new.proyecto_id, 'tareas', new.id,
        'Tarea completada: ' || left(new.titulo, 120), coalesce(new.fecha_completada::timestamptz, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_tarea', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_tarea on sgc.tareas;
create trigger agente_hecho_tarea after update of estado on sgc.tareas
  for each row execute function sgc.tg_agente_hecho_tarea();

create or replace function sgc.tg_agente_hecho_personal_doc() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if new.estado = 'firmado' and old.estado is distinct from 'firmado' and not coalesce(new.es_prueba, false)
       and new.firmado_por is not null then
      perform sgc.agente_registrar_hecho('personal_doc_firmado', new.firmado_por, null, 'personal_documentos', new.id,
        'Documento de personal firmado', coalesce(new.firmado_at, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_personal_doc', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_personal_doc on sgc.personal_documentos;
create trigger agente_hecho_personal_doc after update of estado on sgc.personal_documentos
  for each row execute function sgc.tg_agente_hecho_personal_doc();

create or replace function sgc.tg_agente_hecho_documento() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
declare v_cat text;
begin
  begin
    if new.generado_por is not null then
      select categoria into v_cat from sgc.plantillas_documento where id = new.plantilla_id;
      perform sgc.agente_registrar_hecho('documento_subido', new.generado_por, new.proyecto_id, 'documentos_generados', new.id,
        left(coalesce(new.nombre, 'Documento'), 120) || '|' || coalesce(v_cat, ''), coalesce(new.created_at, now()));
    end if;
  exception when others then perform sgc.agente_log_error('tg_documento', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_documento on sgc.documentos_generados;
create trigger agente_hecho_documento after insert on sgc.documentos_generados
  for each row execute function sgc.tg_agente_hecho_documento();

create or replace function sgc.tg_agente_hecho_combustible() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
declare v_u uuid;
begin
  begin
    if not coalesce(new.es_prueba, false) then
      v_u := coalesce(new.registrado_por, (select c.usuario_id from sgc.conductores c where c.id = new.conductor_id));
      if v_u is not null then
        perform sgc.agente_registrar_hecho('combustible_registro', v_u, new.proyecto_id, 'registros_combustible', new.id,
          'Combustible registrado', coalesce(new.created_at, now()));
      end if;
    end if;
  exception when others then perform sgc.agente_log_error('tg_combustible', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_combustible on sgc.registros_combustible;
create trigger agente_hecho_combustible after insert on sgc.registros_combustible
  for each row execute function sgc.tg_agente_hecho_combustible();

create or replace function sgc.tg_agente_hecho_checklist() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
declare v_u uuid;
begin
  begin
    if not coalesce(new.es_prueba, false) then
      v_u := coalesce(new.creado_por, (select c.usuario_id from sgc.conductores c where c.id = new.conductor_id));
      if v_u is not null then
        perform sgc.agente_registrar_hecho('checklist_vehiculo', v_u, null, 'checklists_vehiculo', new.id,
          'Checklist de vehículo', coalesce(new.capturado_en, new.created_at, now()));
      end if;
    end if;
  exception when others then perform sgc.agente_log_error('tg_checklist', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_hecho_checklist on sgc.checklists_vehiculo;
create trigger agente_hecho_checklist after insert on sgc.checklists_vehiculo
  for each row execute function sgc.tg_agente_hecho_checklist();

-- ── 5) Generación y conciliación de entregas ────────────────────────────────────────────

-- Crea las filas «pendiente» de los entregables en el rango. Idempotente (unique + on conflict).
create or replace function sgc.agente_entregas_generar(p_desde date, p_hasta date)
returns integer language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare n integer;
begin
  with dias as (select d::date as d from generate_series(p_desde, p_hasta, interval '1 day') d),
  base as (
    select ap.usuario_id, e.id as entregable_id, e.frecuencia, e.dias, e.hora_limite, dd.d
      from sgc.agente_personal ap
      join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
      join sgc.agente_entregables e on e.activo and e.frecuencia <> 'por_evento'
       and (e.usuario_id = ap.usuario_id
            or e.rol_id in (select ur.rol_id from sgc.usuarios_roles ur where ur.usuario_id = ap.usuario_id))
      cross join dias dd
     where ap.activo
  ),
  fila as (
    select usuario_id, entregable_id,
      case frecuencia
        when 'diaria'  then d
        when 'semanal' then (date_trunc('week', d)::date + (dias[1] - 1))
        else (date_trunc('month', d)::date + (dias[1] - 1)) end as vence_dia,
      sgc.agente_periodo_de(frecuencia, d) as periodo, hora_limite, frecuencia, dias, d
      from base
  )
  insert into sgc.agente_entregas (entregable_id, usuario_id, periodo, vence_at)
  select distinct on (entregable_id, usuario_id, periodo)
         entregable_id, usuario_id, periodo,
         ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo')
    from fila
   where ((frecuencia = 'diaria' and extract(isodow from d)::int = any(dias)) or frecuencia in ('semanal','mensual'))
     and ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo') >= now() - interval '1 day'
   order by entregable_id, usuario_id, periodo
  on conflict (entregable_id, usuario_id, periodo) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Respaldo cada 15 min: (1) re-barre las tablas de origen (por si un trigger falló), (2) marca atrasadas.
create or replace function sgc.agente_entregas_reconciliar()
returns jsonb language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_hechos integer := 0; v_atr integer := 0; r record;
begin
  -- (1) barrido de los últimos 3 días
  for r in
    select 'bitacora_dia' t, b.usuario_id u, b.proyecto_id p, 'bitacoras' tb, b.id i, 'Parte diario del ' || to_char(b.fecha,'DD/MM') s, b.created_at o
      from sgc.bitacoras b where b.created_at > now() - interval '3 days' and b.tipo = 'parte_diario' and not coalesce(b.es_prueba,false)
       and b.usuario_id is not null
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='bitacoras' and h.ref_id=b.id and h.tipo='bitacora_dia')
    union all
    select 'requisicion_semana', m.solicitante_id, m.proyecto_id, 'solicitudes_material', m.id, 'Requisición ' || coalesce(m.folio::text,''), m.created_at
      from sgc.solicitudes_material m where m.created_at > now() - interval '3 days' and not coalesce(m.es_prueba,false)
       and m.solicitante_id is not null
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='solicitudes_material' and h.ref_id=m.id and h.tipo='requisicion_semana')
    union all
    select 'tarea_completada', t.asignado_a, t.proyecto_id, 'tareas', t.id, 'Tarea completada: ' || left(t.titulo,120), coalesce(t.fecha_completada::timestamptz, t.created_at)
      from sgc.tareas t where t.estado='completada' and coalesce(t.fecha_completada::timestamptz, t.created_at) > now() - interval '3 days'
       and t.asignado_a is not null
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='tareas' and h.ref_id=t.id and h.tipo='tarea_completada')
    union all
    select 'informe_semanal_obra', i.creado_por, i.proyecto_id, 'informes_semanales', i.id, 'Informe semanal de obra enviado', coalesce(i.enviado_en, i.created_at)
      from sgc.informes_semanales i where i.estado='enviado' and coalesce(i.enviado_en, i.created_at) > now() - interval '3 days'
       and i.creado_por is not null
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='informes_semanales' and h.ref_id=i.id and h.tipo='informe_semanal_obra')
    union all
    select 'checklist_vehiculo', coalesce(c.creado_por, (select cc.usuario_id from sgc.conductores cc where cc.id=c.conductor_id)),
           null::uuid, 'checklists_vehiculo', c.id, 'Checklist de vehículo', coalesce(c.capturado_en, c.created_at)
      from sgc.checklists_vehiculo c where coalesce(c.capturado_en, c.created_at) > now() - interval '3 days' and not coalesce(c.es_prueba,false)
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='checklists_vehiculo' and h.ref_id=c.id and h.tipo='checklist_vehiculo')
    union all
    select 'combustible_registro', coalesce(f.registrado_por, (select cc.usuario_id from sgc.conductores cc where cc.id=f.conductor_id)),
           f.proyecto_id, 'registros_combustible', f.id, 'Combustible registrado', f.created_at
      from sgc.registros_combustible f where f.created_at > now() - interval '3 days' and not coalesce(f.es_prueba,false)
       and not exists (select 1 from sgc.agente_hechos h where h.ref_tabla='registros_combustible' and h.ref_id=f.id and h.tipo='combustible_registro')
  loop
    if r.u is not null and sgc.agente_registrar_hecho(r.t, r.u, r.p, r.tb, r.i, r.s, r.o, 'conciliacion') is not null then
      v_hechos := v_hechos + 1;
    end if;
  end loop;
  -- (2) atrasadas
  update sgc.agente_entregas set estado = 'atrasado'
   where estado = 'pendiente' and vence_at is not null and vence_at < now();
  get diagnostics v_atr = row_count;
  return jsonb_build_object('hechos_recuperados', v_hechos, 'atrasadas', v_atr);
exception when others then
  perform sgc.agente_log_error('reconciliar', sqlerrm);
  return jsonb_build_object('error', true);
end $$;

-- ── 6) Recordatorios ────────────────────────────────────────────────────────────────────

create or replace function sgc.agente_recordatorio_crear(p_texto text, p_cuando timestamptz, p_repetir jsonb default null, p_origen text default 'usuario')
returns uuid language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  if p_texto is null or length(trim(p_texto)) = 0 then raise exception 'Escribe qué quieres recordar.' using errcode = '22023'; end if;
  if p_cuando is null then raise exception 'Indica cuándo quieres el recordatorio.' using errcode = '22023'; end if;
  if p_repetir is not null and coalesce(p_repetir ->> 'tipo', '') not in ('diaria','semanal','dias') then
    raise exception 'La repetición debe ser diaria, semanal o por días.' using errcode = '22023';
  end if;
  insert into sgc.agente_recordatorios (usuario_id, texto, cuando, repetir, origen)
  values (v_uid, trim(p_texto), p_cuando, p_repetir, case when p_origen in ('usuario','agente') then p_origen else 'usuario' end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function sgc.agente_recordatorio_posponer(p_id uuid, p_minutos integer default 60)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  update sgc.agente_recordatorios
     set cuando = now() + make_interval(mins => greatest(1, least(coalesce(p_minutos, 60), 60 * 24 * 14))),
         estado = 'pospuesto', enviado_at = null
   where id = p_id and usuario_id = auth.uid() and estado in ('pendiente','enviado','pospuesto');
  if not found then raise exception 'No encontré ese recordatorio.' using errcode = 'P0002'; end if;
end $$;

create or replace function sgc.agente_recordatorio_hecho(p_id uuid)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  update sgc.agente_recordatorios set estado = 'hecho'
   where id = p_id and usuario_id = auth.uid() and estado in ('pendiente','enviado','pospuesto');
  if not found then raise exception 'No encontré ese recordatorio.' using errcode = 'P0002'; end if;
end $$;

create or replace function sgc.agente_recordatorio_cancelar(p_id uuid)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  update sgc.agente_recordatorios set estado = 'cancelado'
   where id = p_id and usuario_id = auth.uid() and estado in ('pendiente','enviado','pospuesto');
  if not found then raise exception 'No encontré ese recordatorio.' using errcode = 'P0002'; end if;
end $$;

-- ── 7) Preguntas entre agentes ──────────────────────────────────────────────────────────

create or replace function sgc.agente_solicitud_crear(p_para uuid, p_pregunta text, p_contexto jsonb default '{}')
returns uuid language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  if p_para is null or p_para = v_uid then raise exception 'Elige a otra persona para preguntarle.' using errcode = '22023'; end if;
  if not exists (select 1 from sgc.usuarios u where u.id = p_para and u.activo and not coalesce(u.es_prueba, false)) then
    raise exception 'Esa persona no está disponible.' using errcode = '22023';
  end if;
  if p_pregunta is null or length(trim(p_pregunta)) = 0 then raise exception 'Escribe tu pregunta.' using errcode = '22023'; end if;
  insert into sgc.agente_solicitudes (de_usuario, para_usuario, pregunta, contexto, proximo_intento)
  values (v_uid, p_para, trim(p_pregunta), coalesce(p_contexto, '{}'), now())
  returning id into v_id;
  return v_id;
end $$;

create or replace function sgc.agente_solicitud_responder(p_id uuid, p_respuesta text)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if p_respuesta is null or length(trim(p_respuesta)) = 0 then raise exception 'Escribe la respuesta.' using errcode = '22023'; end if;
  update sgc.agente_solicitudes
     set respuesta = trim(p_respuesta), estado = 'respondida', respondida_por = 'persona', cerrada_at = now(), proximo_intento = null
   where id = p_id and para_usuario = auth.uid() and estado = 'abierta';
  if not found then raise exception 'Esa pregunta ya no está abierta.' using errcode = 'P0002'; end if;
end $$;

create or replace function sgc.agente_solicitud_cancelar(p_id uuid)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  update sgc.agente_solicitudes set estado = 'cancelada', cerrada_at = now(), proximo_intento = null
   where id = p_id and de_usuario = auth.uid() and estado = 'abierta';
  if not found then raise exception 'Esa pregunta ya no está abierta.' using errcode = 'P0002'; end if;
end $$;

-- ── 8) Entrega manual, ajustes, panel y equipo ──────────────────────────────────────────

create or replace function sgc.agente_entrega_marcar_manual(p_id uuid, p_nota text default null)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  update sgc.agente_entregas
     set estado = 'entregado', entregado_at = now(), detectado_por = 'manual', evidencia_nota = left(p_nota, 500)
   where id = p_id and usuario_id = auth.uid() and estado in ('pendiente','atrasado');
  if not found then raise exception 'Esa entrega ya está cerrada o no es tuya.' using errcode = 'P0002'; end if;
end $$;

create or replace function sgc.agente_ajustes_guardar(p_ajustes jsonb, p_pausado boolean default null)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_uid uuid := auth.uid(); v_hora text;
begin
  if v_uid is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  v_hora := p_ajustes #>> '{silencio,desde}';
  if v_hora is not null and v_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'La hora de silencio no es válida.' using errcode = '22023'; end if;
  v_hora := p_ajustes #>> '{silencio,hasta}';
  if v_hora is not null and v_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'La hora de silencio no es válida.' using errcode = '22023'; end if;
  if p_ajustes ->> 'avisos_mensajes_en' is not null and p_ajustes ->> 'avisos_mensajes_en' not in ('auto','csd_chat','csd_app','ambas') then
    raise exception 'Elige dónde recibir los avisos de mensajes.' using errcode = '22023';
  end if;
  insert into sgc.agente_personal (usuario_id) values (v_uid) on conflict do nothing;
  update sgc.agente_personal
     set ajustes = ajustes || coalesce(p_ajustes, '{}'::jsonb),
         pausado = coalesce(p_pausado, pausado)
   where usuario_id = v_uid;
end $$;

-- «Mi agente» en una llamada (lo que pinta la pantalla)
create or replace function sgc.agente_mi_panel()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
declare v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null then return null; end if;
  select jsonb_build_object(
    'agente', (select to_jsonb(ap) from sgc.agente_personal ap where ap.usuario_id = v_uid),
    'entregas', coalesce((select jsonb_agg(x order by x.vence_at) from (
        select en.id, e.nombre, e.frecuencia, e.detector, en.periodo, en.vence_at, en.estado, en.entregado_at, en.detectado_por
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

-- Equipo de un jefe: según `ve_equipo_de` de las plantillas de sus roles («*» = todos)
create or replace function sgc.agente_mi_equipo()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
declare v_uid uuid := auth.uid(); v_roles text[]; v_todos boolean;
begin
  if v_uid is null then return '[]'::jsonb; end if;
  select coalesce(array_agg(distinct x), '{}') into v_roles
    from sgc.usuarios_roles ur join sgc.agente_plantillas_rol p on p.rol_id = ur.rol_id and p.activo,
         lateral unnest(p.ve_equipo_de) x
   where ur.usuario_id = v_uid;
  v_todos := '*' = any(v_roles);
  if coalesce(array_length(v_roles, 1), 0) = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(t order by t.nombre) from (
    select u.id as usuario_id, u.nombre,
           (select string_agg(distinct r.nombre, ', ') from sgc.usuarios_roles ur2 join sgc.roles r on r.id = ur2.rol_id where ur2.usuario_id = u.id) as roles,
           count(*) filter (where en.estado = 'entregado' and en.periodo >= date_trunc('week', (now() at time zone 'America/Santo_Domingo'))::date) as entregadas_semana,
           count(*) filter (where en.estado = 'pendiente') as pendientes,
           count(*) filter (where en.estado = 'atrasado') as atrasadas,
           (select count(*) from sgc.agente_solicitudes s where s.para_usuario = u.id and s.estado = 'abierta' and s.created_at < now() - interval '4 hours') as preguntas_sin_respuesta
      from sgc.agente_personal ap
      join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
      left join sgc.agente_entregas en on en.usuario_id = u.id and en.periodo >= current_date - 14
     where u.id <> v_uid
       and (v_todos or exists (select 1 from sgc.usuarios_roles ur3 join sgc.roles r3 on r3.id = ur3.rol_id
                                where ur3.usuario_id = u.id and r3.codigo = any(v_roles)))
     group by u.id, u.nombre) t), '[]'::jsonb);
end $$;

-- ── 9) RLS ──────────────────────────────────────────────────────────────────────────────
alter table sgc.agente_plantillas_rol enable row level security;
alter table sgc.agente_personal enable row level security;
alter table sgc.agente_entregables enable row level security;
alter table sgc.agente_entregas enable row level security;
alter table sgc.agente_hechos enable row level security;
alter table sgc.agente_recordatorios enable row level security;
alter table sgc.agente_solicitudes enable row level security;
alter table sgc.agente_informes_personales enable row level security;

-- Plantillas y entregables: todo usuario ve lo suyo; solo admin escribe
drop policy if exists "agente_plantillas_rol: ver" on sgc.agente_plantillas_rol;
create policy "agente_plantillas_rol: ver" on sgc.agente_plantillas_rol for select to authenticated
  using ((select sgc.is_admin()) or rol_id in (select ur.rol_id from sgc.usuarios_roles ur where ur.usuario_id = (select auth.uid())));
drop policy if exists "agente_plantillas_rol: admin escribe" on sgc.agente_plantillas_rol;
create policy "agente_plantillas_rol: admin escribe" on sgc.agente_plantillas_rol for all to authenticated
  using ((select sgc.is_admin())) with check ((select sgc.is_admin()));
drop policy if exists "agente_entregables: ver" on sgc.agente_entregables;
create policy "agente_entregables: ver" on sgc.agente_entregables for select to authenticated
  using ((select sgc.is_admin()) or usuario_id = (select auth.uid())
         or rol_id in (select ur.rol_id from sgc.usuarios_roles ur where ur.usuario_id = (select auth.uid())));
drop policy if exists "agente_entregables: admin escribe" on sgc.agente_entregables;
create policy "agente_entregables: admin escribe" on sgc.agente_entregables for all to authenticated
  using ((select sgc.is_admin())) with check ((select sgc.is_admin()));

-- Agente personal: el dueño (y el admin ve solo la configuración)
drop policy if exists "agente_personal: ver" on sgc.agente_personal;
create policy "agente_personal: ver" on sgc.agente_personal for select to authenticated
  using (usuario_id = (select auth.uid()) or (select sgc.is_admin()));

-- Entregas, hechos propios, recordatorios, solicitudes, informes: SOLO el dueño (admin NO ve el texto libre)
drop policy if exists "agente_entregas: dueno" on sgc.agente_entregas;
create policy "agente_entregas: dueno" on sgc.agente_entregas for select to authenticated using (usuario_id = (select auth.uid()));
drop policy if exists "agente_hechos: dueno" on sgc.agente_hechos;
create policy "agente_hechos: dueno" on sgc.agente_hechos for select to authenticated using (usuario_id = (select auth.uid()));
drop policy if exists "agente_recordatorios: dueno" on sgc.agente_recordatorios;
create policy "agente_recordatorios: dueno" on sgc.agente_recordatorios for select to authenticated using (usuario_id = (select auth.uid()));
drop policy if exists "agente_solicitudes: partes" on sgc.agente_solicitudes;
create policy "agente_solicitudes: partes" on sgc.agente_solicitudes for select to authenticated
  using (de_usuario = (select auth.uid()) or para_usuario = (select auth.uid()));
drop policy if exists "agente_informes_personales: dueno" on sgc.agente_informes_personales;
create policy "agente_informes_personales: dueno" on sgc.agente_informes_personales for select to authenticated
  using (usuario_id = (select auth.uid()));

grant select on sgc.agente_plantillas_rol, sgc.agente_personal, sgc.agente_entregables, sgc.agente_entregas,
  sgc.agente_hechos, sgc.agente_recordatorios, sgc.agente_solicitudes, sgc.agente_informes_personales to authenticated;
grant insert, update, delete on sgc.agente_plantillas_rol, sgc.agente_entregables to authenticated;  -- RLS: solo admin
grant select, insert, update, delete on sgc.agente_plantillas_rol, sgc.agente_personal, sgc.agente_entregables,
  sgc.agente_entregas, sgc.agente_hechos, sgc.agente_recordatorios, sgc.agente_solicitudes,
  sgc.agente_informes_personales to service_role;

-- Funciones: lo interno solo service_role; lo de la persona, authenticated
revoke all on function sgc.agente_usuario_tiene_rol(uuid, text[]), sgc.agente_usuario_tiene_modulo(uuid, text[]),
  sgc.agente_log_error(text, text), sgc.agente_cerrar_entregas_por_hecho(uuid, text),
  sgc.agente_registrar_hecho(text, uuid, uuid, text, uuid, text, timestamptz, text),
  sgc.agente_puede_ver_hecho(uuid, uuid), sgc.agente_entregas_generar(date, date), sgc.agente_entregas_reconciliar()
  from public, anon, authenticated;
grant execute on function sgc.agente_usuario_tiene_rol(uuid, text[]), sgc.agente_usuario_tiene_modulo(uuid, text[]),
  sgc.agente_log_error(text, text), sgc.agente_cerrar_entregas_por_hecho(uuid, text),
  sgc.agente_registrar_hecho(text, uuid, uuid, text, uuid, text, timestamptz, text),
  sgc.agente_puede_ver_hecho(uuid, uuid), sgc.agente_entregas_generar(date, date), sgc.agente_entregas_reconciliar()
  to service_role;
revoke all on function sgc.agente_recordatorio_crear(text, timestamptz, jsonb, text), sgc.agente_recordatorio_posponer(uuid, integer),
  sgc.agente_recordatorio_hecho(uuid), sgc.agente_recordatorio_cancelar(uuid), sgc.agente_solicitud_crear(uuid, text, jsonb),
  sgc.agente_solicitud_responder(uuid, text), sgc.agente_solicitud_cancelar(uuid), sgc.agente_entrega_marcar_manual(uuid, text),
  sgc.agente_ajustes_guardar(jsonb, boolean), sgc.agente_mi_panel(), sgc.agente_mi_equipo() from public, anon;
grant execute on function sgc.agente_recordatorio_crear(text, timestamptz, jsonb, text) to authenticated, service_role;
grant execute on function sgc.agente_recordatorio_posponer(uuid, integer) to authenticated, service_role;
grant execute on function sgc.agente_recordatorio_hecho(uuid) to authenticated, service_role;
grant execute on function sgc.agente_recordatorio_cancelar(uuid) to authenticated, service_role;
grant execute on function sgc.agente_solicitud_crear(uuid, text, jsonb) to authenticated, service_role;
grant execute on function sgc.agente_solicitud_responder(uuid, text) to authenticated, service_role;
grant execute on function sgc.agente_solicitud_cancelar(uuid) to authenticated, service_role;
grant execute on function sgc.agente_entrega_marcar_manual(uuid, text) to authenticated, service_role;
grant execute on function sgc.agente_ajustes_guardar(jsonb, boolean) to authenticated, service_role;
grant execute on function sgc.agente_mi_panel() to authenticated, service_role;
grant execute on function sgc.agente_mi_equipo() to authenticated, service_role;

-- ── 10) Agente personal por usuario: alta automática + backfill ─────────────────────────
create or replace function sgc.tg_agente_personal_alta() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if new.activo and not coalesce(new.es_prueba, false) then
      insert into sgc.agente_personal (usuario_id) values (new.id) on conflict (usuario_id) do nothing;
    end if;
  exception when others then perform sgc.agente_log_error('tg_agente_personal_alta', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_personal_alta on sgc.usuarios;
create trigger agente_personal_alta after insert or update of activo, es_prueba on sgc.usuarios
  for each row execute function sgc.tg_agente_personal_alta();

insert into sgc.agente_personal (usuario_id)
select u.id from sgc.usuarios u where u.activo and not coalesce(u.es_prueba, false)
on conflict (usuario_id) do nothing;

-- Plantilla base para todo rol (y para los que se creen después)
insert into sgc.agente_plantillas_rol (rol_id, semilla_ek)
select r.id, true from sgc.roles r on conflict (rol_id) do nothing;

create or replace function sgc.tg_agente_plantilla_rol_nuevo() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  insert into sgc.agente_plantillas_rol (rol_id) values (new.id) on conflict (rol_id) do nothing;
  return null;
end $$;
drop trigger if exists agente_plantilla_rol_nuevo on sgc.roles;
create trigger agente_plantilla_rol_nuevo after insert on sgc.roles
  for each row execute function sgc.tg_agente_plantilla_rol_nuevo();

-- ── 11) Semillas por rol (PROPUESTA — se ajusta en Admin › Agentes por rol) ─────────────
-- Jefes: equipo que ven; herramienta extra
update sgc.agente_plantillas_rol p set ve_equipo_de = v.eq,
  herramientas = p.herramientas || array['estado_entregas_equipo'],
  reportes = p.reportes || jsonb_build_array(jsonb_build_object('tipo','equipo','hora','08:00','dias', jsonb_build_array(1)))
from (select r.id, e.eq from sgc.roles r join (values
  ('gerente_proyectos', array['ingeniero_campo','capataz','ingeniero_oficina']),
  ('jefe_ingenieros',   array['ingeniero_campo','capataz','ingeniero_oficina']),
  ('jefe_flota',        array['chofer_transportista','chofer_privado']),
  ('gerencia',          array['*']), ('direccion', array['*']), ('admin', array['*'])
) as e(codigo, eq) on e.codigo = r.codigo) v
where p.rol_id = v.id;

-- Avisos de ámbito que hoy están escritos en SQL (EK-H2): se copian EXACTO a la plantilla
update sgc.agente_plantillas_rol p set recibe_avisos = v.amb
from (select r.id, e.amb from sgc.roles r join (values
  ('jefe_flota',      array['flota']),
  ('logistica',       array['flota','inventario']),
  ('guarda_almacen',  array['inventario']),
  ('coord_compras',   array['inventario'])
) as e(codigo, amb) on e.codigo = r.codigo) v
where p.rol_id = v.id;

insert into sgc.agente_entregables (rol_id, nombre, frecuencia, dias, hora_limite, detector, espera_rol_id, semilla_ek)
select r.id, s.nombre, s.frecuencia, s.dias, s.hora::time, s.detector,
       (select id from sgc.roles where codigo = s.espera), true
from (values
  ('ingeniero_campo','Bitácora diaria','diaria',array[1,2,3,4,5,6],'17:00','bitacora_dia',null),
  ('ingeniero_campo','Informe semanal de obra','semanal',array[5],'17:00','informe_semanal_obra','gerente_proyectos'),
  ('ingeniero_campo','Requisición semanal','semanal',array[1],'12:00','requisicion_semana',null),
  ('capataz','Parte diario','diaria',array[1,2,3,4,5,6],'17:00','bitacora_dia',null),
  ('chofer_transportista','Checklist del vehículo','diaria',array[1,2,3,4,5,6],'09:00','checklist_vehiculo',null),
  ('chofer_transportista','Combustible registrado por echada','por_evento',array[1,2,3,4,5,6],'17:00','combustible_registro',null),
  ('chofer_privado','Checklist del vehículo','diaria',array[1,2,3,4,5,6],'09:00','checklist_vehiculo',null),
  ('chofer_privado','Combustible registrado por echada','por_evento',array[1,2,3,4,5,6],'17:00','combustible_registro',null),
  ('jefe_flota','Mantenimientos vencidos revisados','semanal',array[1],'12:00','manual',null),
  ('logistica','Conduces por cerrar del día','diaria',array[1,2,3,4,5,6],'17:00','manual',null),
  ('guarda_almacen','Conduces por cerrar del día','diaria',array[1,2,3,4,5,6],'17:00','manual',null),
  ('coord_compras','Requisiciones sin atender (más de 24 h)','diaria',array[1,2,3,4,5],'16:00','manual',null),
  ('gerente_proyectos','Revisar informes semanales de tu equipo','semanal',array[1],'12:00','manual',null),
  ('jefe_ingenieros','Revisar informes semanales de tu equipo','semanal',array[1],'12:00','manual',null),
  ('asistente_administrativa','Bandeja de Aseguramiento al día','diaria',array[1,2,3,4,5],'16:00','manual',null),
  ('abogado','Aprobaciones legales pendientes','semanal',array[1],'12:00','manual',null),
  ('jefe_rrhh','Altas y bajas de la semana','semanal',array[5],'16:00','manual',null),
  ('gerencia','Resumen semanal de operaciones','semanal',array[1],'09:00','manual',null),
  ('direccion','Resumen semanal de operaciones','semanal',array[1],'09:00','manual',null),
  ('tecnologia','Reportes de soporte sin responder (más de 48 h)','diaria',array[1,2,3,4,5],'16:00','manual',null),
  ('encargado_tecnologia','Reportes de soporte sin responder (más de 48 h)','diaria',array[1,2,3,4,5],'16:00','manual',null),
  ('admin','Reportes de soporte sin responder (más de 48 h)','diaria',array[1,2,3,4,5],'16:00','manual',null)
) as s(codigo, nombre, frecuencia, dias, hora, detector, espera)
join sgc.roles r on r.codigo = s.codigo
where not exists (select 1 from sgc.agente_entregables e where e.rol_id = r.id and e.nombre = s.nombre);

-- Filas de hoy en adelante
select sgc.agente_entregas_generar(current_date, current_date + 14);

-- ── 12) EK-H2: destinatarios desde la plantilla del rol (misma lista que hoy) ───────────
create or replace function sgc.agente_destinatarios(p_ambito text)
returns uuid[] language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select coalesce(array_agg(distinct u.id), '{}')
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  left join sgc.agente_plantillas_rol p on p.rol_id = r.id and p.activo
  where u.activo and not coalesce(u.es_prueba, false)
    and (p_ambito = any(coalesce(p.recibe_avisos, '{}'))
      -- el Jefe de Flota recibe también los avisos de inventario si su rol tiene ese módulo (regla de ED, sin cambio)
      or (p_ambito = 'inventario' and r.codigo = 'jefe_flota' and 'inventario' = any(r.modulos)));
$$;
revoke all on function sgc.agente_destinatarios(text) from public, anon, authenticated;
grant execute on function sgc.agente_destinatarios(text) to service_role;

-- ── 13) Chat: conversación «Mi agente» ──────────────────────────────────────────────────
alter table sgc.conversaciones drop constraint if exists conversaciones_tipo_check;
alter table sgc.conversaciones add constraint conversaciones_tipo_check check (tipo in ('directa','grupo','agente'));
alter table sgc.mensajes add column if not exists remitente_agente boolean not null default false;

-- El admin no lee la conversación privada de otra persona con su agente
drop policy if exists "conversaciones: select" on sgc.conversaciones;
drop policy if exists "conversaciones: select" on sgc.conversaciones;
create policy "conversaciones: select" on sgc.conversaciones for select to authenticated
  using (((select sgc.is_admin()) and tipo <> 'agente') or sgc.es_participante(id));

create or replace function sgc.agente_conversacion_mia()
returns uuid language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  select c.id into v_id from sgc.conversaciones c
    join sgc.conversacion_participantes cp on cp.conversacion_id = c.id and cp.usuario_id = v_uid
   where c.tipo = 'agente' and c.creado_por = v_uid limit 1;
  if v_id is null then
    insert into sgc.conversaciones (tipo, nombre, creado_por) values ('agente', 'Mi agente', v_uid) returning id into v_id;
    insert into sgc.conversacion_participantes (conversacion_id, usuario_id, rol) values (v_id, v_uid, 'miembro');
  end if;
  return v_id;
end $$;
revoke all on function sgc.agente_conversacion_mia() from public, anon;
grant execute on function sgc.agente_conversacion_mia() to authenticated, service_role;

-- Cuando la persona le escribe a su agente, se llama al motor (responde en el chat)
create or replace function sgc.tg_agente_chat_disparar() returns trigger
language plpgsql security definer set search_path to 'sgc','pg_temp' as $$
begin
  begin
    if not new.remitente_agente and exists (select 1 from sgc.conversaciones c where c.id = new.conversacion_id and c.tipo = 'agente')
       and sgc.envio_automatico_activo('agentes_personales') then
      perform net.http_post(
        url := sgc.edge_base_url() || '/functions/v1/agente-personal',
        headers := jsonb_build_object('Content-Type','application/json',
          'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
        body := jsonb_build_object('modo','chat','mensaje_id', new.id));
    end if;
  exception when others then perform sgc.agente_log_error('tg_chat_disparar', sqlerrm);
  end;
  return null;
end $$;
drop trigger if exists agente_chat_disparar on sgc.mensajes;
create trigger agente_chat_disparar after insert on sgc.mensajes
  for each row execute function sgc.tg_agente_chat_disparar();

-- Nadie puede hacerse pasar por su agente desde el cliente (solo el motor, con service_role, escribe remitente_agente = true)
drop policy if exists "mensajes: insert" on sgc.mensajes;
create policy "mensajes: insert" on sgc.mensajes for insert to authenticated
  with check (autor_id = (select auth.uid()) and sgc.es_participante(conversacion_id) and not remitente_agente);

-- Los mensajes del agente (autor = la propia persona, remitente_agente = true) cuentan como no leídos
create or replace function sgc.contar_mensajes_no_leidos() returns integer
language sql stable security definer set search_path to 'sgc' as $$
  select coalesce(count(m.id), 0)::int
  from sgc.mensajes m
  join sgc.conversacion_participantes p
    on p.conversacion_id = m.conversacion_id and p.usuario_id = auth.uid()
  where m.created_at > p.last_read_at and (m.autor_id <> auth.uid() or m.remitente_agente);
$$;

-- ── 14) Push por producto ───────────────────────────────────────────────────────────────
alter table sgc.device_tokens add column if not exists producto text not null default 'csd_app';
alter table sgc.device_tokens drop constraint if exists device_tokens_producto_check;
alter table sgc.device_tokens add constraint device_tokens_producto_check check (producto in ('csd_app','csd_chat','sgc_web'));
alter table sgc.push_suscripciones_web add column if not exists producto text not null default 'sgc_web';
alter table sgc.push_suscripciones_web drop constraint if exists push_suscripciones_web_producto_check;
alter table sgc.push_suscripciones_web add constraint push_suscripciones_web_producto_check check (producto in ('csd_app','csd_chat','sgc_web'));

-- p_tipo: 'token' (nativo, clave = token) | 'web' (clave = endpoint). Solo toca lo de quien llama.
create or replace function sgc.push_registrar_producto(p_tipo text, p_clave text, p_producto text)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if auth.uid() is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  if p_producto not in ('csd_app','csd_chat','sgc_web') then raise exception 'Producto no válido.' using errcode = '22023'; end if;
  if p_tipo = 'token' then
    update sgc.device_tokens set producto = p_producto where token = p_clave and usuario_id = auth.uid();
  elsif p_tipo = 'web' then
    update sgc.push_suscripciones_web set producto = p_producto where endpoint = p_clave and usuario_id = auth.uid();
  else
    raise exception 'Tipo no válido.' using errcode = '22023';
  end if;
end $$;
revoke all on function sgc.push_registrar_producto(text, text, text) from public, anon;
grant execute on function sgc.push_registrar_producto(text, text, text) to authenticated, service_role;

-- ── 15) Envíos automáticos, tope de costo y crons ───────────────────────────────────────
insert into sgc.envios_automaticos (familia, nombre, activo) values
  ('agentes_personales', 'Agentes personales (recordatorios, entregables, reportes)',
   (select coalesce(valor,'') <> 'dev' from sgc.config_entorno where clave = 'entorno'))
on conflict (familia) do nothing;

insert into sgc.parametros (clave, valor, descripcion) values
  ('agente_personal_tope_diario_usd', '0.50', 'EK1 — tope de costo de IA por PERSONA y día (uso_ia.funcion = ''agente_personal''). Pasado el tope el agente sigue, solo con lo determinista.')
on conflict (clave) do nothing;

select cron.schedule('agente-personal-motor', '*/5 * * * *', $cron$select case when sgc.envio_automatico_activo('agentes_personales') then net.http_post(
    url := sgc.edge_base_url() || '/functions/v1/agente-personal',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"modo":"motor"}'::jsonb) end;$cron$);
select cron.schedule('agente-personal-conciliar', '*/15 * * * *', $cron$select sgc.agente_entregas_reconciliar();$cron$);
-- 04:10 RD (08:10 UTC): genera las entregas de hoy y de los próximos 7 días + retención (hechos y entregas 180 días, preguntas y recordatorios cerrados 90, informes 180)
select cron.schedule('agente-personal-generar', '10 8 * * *', $cron$select sgc.agente_entregas_generar(current_date, current_date + 7);
  delete from sgc.agente_hechos where ocurrido_at < now() - interval '180 days';
  delete from sgc.agente_recordatorios where estado in ('hecho','cancelado','enviado') and created_at < now() - interval '90 days' and repetir is null;
  delete from sgc.agente_solicitudes where estado <> 'abierta' and coalesce(cerrada_at, created_at) < now() - interval '90 days';
  delete from sgc.agente_entregas where estado in ('entregado','exento','atrasado') and periodo < current_date - 180;
  delete from sgc.agente_informes_personales where created_at < now() - interval '180 days';$cron$);

commit;
