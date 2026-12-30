-- ============================================================================
-- EO2 (PROMPT-182) — RRHH › «Ingreso»: checklist de nuevo empleado.
--
-- Aditiva. Lo que ya está en el sistema NO se copia: los ítems con `regla_auto`
-- se calculan en vivo (empleados, empleado_documentos, usuario ligado,
-- dispositivos, tec_equipos, carnet). Escrituras solo por RPC.
-- Nada retroactivo: el ingreso se crea al registrar un empleado nuevo o al
-- contratar un candidato.
--
-- Apply: node scripts/apply-migration.mjs sql/2026-12-29-eo2-rrhh-ingreso.sql --env dev
-- ============================================================================
begin;
set local search_path = sgc, public;

-- ── 0) Tipos de documento que pide el checklist ─────────────────────────────
alter table sgc.empleado_documentos drop constraint if exists empleado_documentos_tipo_check;
alter table sgc.empleado_documentos add constraint empleado_documentos_tipo_check
  check (tipo in ('contrato','cedula','titulo','certificacion','amonestacion','evaluacion','otro','foto_2x2','no_antecedentes'));

-- ── 1) Plantilla (una fila por ítem; rol_id y cargo nulos = general) ────────
create table if not exists sgc.rrhh_ingreso_plantillas (
  id               uuid primary key default gen_random_uuid(),
  rol_id           integer references sgc.roles(id) on delete cascade,
  cargo            text,
  clave            text not null,
  bloque           smallint not null check (bloque between 1 and 4),
  orden            integer not null default 0,
  titulo           text not null,
  descripcion      text,
  regla_auto       text check (regla_auto in ('doc_cedula','doc_foto','contacto_emergencia','afp_ars','cuenta_banco',
                     'doc_antecedentes','doc_contrato','correo_corporativo','usuario_sgc','csd_app','laptop','carnet')),
  doc_tipo         text,
  tutorial_slug    text,
  requiere_modulos text[],
  activo           boolean not null default true,
  created_at       timestamptz not null default now()
);
create unique index if not exists rrhh_ingreso_plantillas_uq
  on sgc.rrhh_ingreso_plantillas (coalesce(rol_id, 0), coalesce(lower(cargo), ''), clave);

create table if not exists sgc.rrhh_ingresos (
  id            uuid primary key default gen_random_uuid(),
  empleado_id   uuid not null unique references sgc.empleados(id) on delete cascade,
  estado        text not null default 'en_curso' check (estado in ('en_curso','completado','cancelado')),
  origen        text not null default 'empleado' check (origen in ('empleado','candidato','manual')),
  creado_por    uuid references sgc.usuarios(id) on delete set null,
  creado_at     timestamptz not null default now(),
  completado_at timestamptz
);

create table if not exists sgc.rrhh_ingreso_items (
  id               uuid primary key default gen_random_uuid(),
  ingreso_id       uuid not null references sgc.rrhh_ingresos(id) on delete cascade,
  clave            text not null,
  bloque           smallint not null check (bloque between 1 and 4),
  orden            integer not null default 0,
  titulo           text not null,
  descripcion      text,
  regla_auto       text,
  doc_tipo         text,
  tutorial_slug    text,
  requiere_modulos text[],
  estado           text not null default 'pendiente' check (estado in ('pendiente','completado','no_aplica')),
  origen           text not null default 'manual' check (origen in ('manual','auto')),
  completado_por   uuid references sgc.usuarios(id) on delete set null,
  completado_at    timestamptz,
  documento_id     uuid references sgc.empleado_documentos(id) on delete set null,
  nota             text,
  unique (ingreso_id, clave)
);
create index if not exists rrhh_ingreso_items_doc on sgc.rrhh_ingreso_items (documento_id);

-- ── 2) RLS y grants (patrón dn27; el propio empleado lee lo suyo) ───────────
alter table sgc.rrhh_ingreso_plantillas enable row level security;
alter table sgc.rrhh_ingresos enable row level security;
alter table sgc.rrhh_ingreso_items enable row level security;

drop policy if exists rrhh_ingreso_plantillas_sel on sgc.rrhh_ingreso_plantillas;
create policy rrhh_ingreso_plantillas_sel on sgc.rrhh_ingreso_plantillas
  for select to authenticated using ((select sgc.puede_ver_submodulo('rrhh.ingreso')));

drop policy if exists rrhh_ingresos_sel on sgc.rrhh_ingresos;
create policy rrhh_ingresos_sel on sgc.rrhh_ingresos
  for select to authenticated using (
    (select sgc.puede_ver_submodulo('rrhh.ingreso'))
    or exists (select 1 from sgc.empleados e where e.id = empleado_id and e.usuario_id = (select auth.uid()))
  );

drop policy if exists rrhh_ingreso_items_sel on sgc.rrhh_ingreso_items;
create policy rrhh_ingreso_items_sel on sgc.rrhh_ingreso_items
  for select to authenticated using (
    (select sgc.puede_ver_submodulo('rrhh.ingreso'))
    or exists (select 1 from sgc.rrhh_ingresos i join sgc.empleados e on e.id = i.empleado_id
                where i.id = ingreso_id and e.usuario_id = (select auth.uid()))
  );

-- EM10 — los operadores externos de alquiler no ven nada interno.
drop policy if exists em10_externo_fuera on sgc.rrhh_ingreso_plantillas;
create policy em10_externo_fuera on sgc.rrhh_ingreso_plantillas as restrictive for all to authenticated
  using ((select not sgc.alquiler_es_externo())) with check ((select not sgc.alquiler_es_externo()));
drop policy if exists em10_externo_fuera on sgc.rrhh_ingresos;
create policy em10_externo_fuera on sgc.rrhh_ingresos as restrictive for all to authenticated
  using ((select not sgc.alquiler_es_externo())) with check ((select not sgc.alquiler_es_externo()));
drop policy if exists em10_externo_fuera on sgc.rrhh_ingreso_items;
create policy em10_externo_fuera on sgc.rrhh_ingreso_items as restrictive for all to authenticated
  using ((select not sgc.alquiler_es_externo())) with check ((select not sgc.alquiler_es_externo()));

revoke all on sgc.rrhh_ingreso_plantillas, sgc.rrhh_ingresos, sgc.rrhh_ingreso_items from anon, authenticated;
grant select on sgc.rrhh_ingreso_plantillas, sgc.rrhh_ingresos, sgc.rrhh_ingreso_items to authenticated;
grant all on sgc.rrhh_ingreso_plantillas, sgc.rrhh_ingresos, sgc.rrhh_ingreso_items to service_role;

-- ── 3) Semilla de la plantilla general (CONTEXTO-88 §3 EO2-c) ───────────────
insert into sgc.rrhh_ingreso_plantillas (clave, bloque, orden, titulo, descripcion, regla_auto, doc_tipo, tutorial_slug, requiere_modulos)
values
  ('cedula',              1, 1, 'Copia de la cédula', null, 'doc_cedula', 'cedula', null, null),
  ('foto',                1, 2, 'Foto 2×2', null, 'doc_foto', 'foto_2x2', null, null),
  ('contacto_emergencia', 1, 3, 'Contacto de emergencia', 'Nombre y teléfono en la ficha.', 'contacto_emergencia', null, null, null),
  ('afp_ars',             1, 4, 'AFP y ARS', 'Fondo de pensiones y seguro de salud.', 'afp_ars', null, null, null),
  ('cuenta_banco',        1, 5, 'Cuenta de banco', 'Banco y número de cuenta para la nómina.', 'cuenta_banco', null, null, null),
  ('antecedentes',        1, 6, 'Certificado de no antecedentes penales', null, 'doc_antecedentes', 'no_antecedentes', null, null),
  ('contrato',            1, 7, 'Contrato firmado', null, 'doc_contrato', 'contrato', null, null),
  ('correo',              2, 1, 'Correo @constructorasd.com', null, 'correo_corporativo', null, null, null),
  ('usuario_sgc',         2, 2, 'Usuario del SGC con su rol', null, 'usuario_sgc', null, null, null),
  ('csd_app',             2, 3, 'CSD App instalada', 'Se marca sola cuando entra desde la app.', 'csd_app', null, 'instalar-android', null),
  ('claude_puesto',       2, 4, 'Puesto de Claude', null, null, null, null, null),
  ('laptop',              2, 5, 'Laptop asignada', 'Desde el inventario de Tecnología.', 'laptop', null, null, null),
  ('carnet',              2, 6, 'Carnet', null, 'carnet', null, null, null),
  ('acceso_puerta',       2, 7, 'Acceso a la puerta', null, null, null, null, null),
  ('drive_carpetas',      3, 1, 'Carpetas de Drive de su rol', 'Sugeridas según las que comparte la mayoría de su rol.', null, null, null, null),
  ('google_workspace',    4, 1, 'Google Workspace', 'Correo, calendario y Drive de la empresa.', null, null, null, null),
  ('sgc',                 4, 2, 'SGC', 'El sistema de gestión de la constructora.', null, null, 'conoce-sgc', null),
  ('csd_app_uso',         4, 3, 'CSD App', 'La aplicación móvil de la empresa.', null, null, 'instalar-android', null),
  ('claude_uso',          4, 4, 'Claude', 'Asistente de IA de la empresa.', null, null, null, null),
  ('odoo',                4, 5, 'Odoo', 'Compras y contabilidad.', null, null, null, array['compras'])
on conflict (coalesce(rol_id, 0), coalesce(lower(cargo), ''), clave) do nothing;

-- ── 4) Creación del ingreso (interna) ───────────────────────────────────────
create or replace function sgc._rrhh_ingreso_crear(p_empleado uuid, p_origen text)
returns uuid
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare v_id uuid; v_cargo text; v_usuario uuid;
begin
  select cargo, usuario_id into v_cargo, v_usuario from sgc.empleados where id = p_empleado;
  if not found then return null; end if;

  insert into sgc.rrhh_ingresos (empleado_id, origen, creado_por)
  values (p_empleado, p_origen, (select u.id from sgc.usuarios u where u.id = auth.uid()))
  on conflict (empleado_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from sgc.rrhh_ingresos where empleado_id = p_empleado;
    return v_id;
  end if;

  -- Si una clave está en la general y en una específica, gana la específica.
  insert into sgc.rrhh_ingreso_items (ingreso_id, clave, bloque, orden, titulo, descripcion, regla_auto, doc_tipo, tutorial_slug, requiere_modulos)
  select distinct on (p.clave) v_id, p.clave, p.bloque, p.orden, p.titulo, p.descripcion, p.regla_auto, p.doc_tipo, p.tutorial_slug, p.requiere_modulos
    from sgc.rrhh_ingreso_plantillas p
   where p.activo
     and (p.cargo is null or lower(p.cargo) = lower(v_cargo))
     and (p.rol_id is null or exists (select 1 from sgc.usuarios_roles ur where ur.usuario_id = v_usuario and ur.rol_id = p.rol_id))
   order by p.clave, (p.cargo is not null) desc, (p.rol_id is not null) desc;
  return v_id;
end $$;
revoke all on function sgc._rrhh_ingreso_crear(uuid, text) from public, anon, authenticated;

-- ── 5) Estado vivo de los ítems (interna; sin gate: la llaman las RPC) ──────
create or replace function sgc._rrhh_ingreso_items_vivos(p_ingreso uuid)
returns table (
  id uuid, clave text, bloque smallint, orden integer, titulo text, descripcion text, regla_auto text, doc_tipo text,
  tutorial_slug text, estado text, origen text, completado_por uuid, completado_at timestamptz,
  documento_id uuid, nota text, ref_id uuid)
language sql stable security definer
set search_path to 'sgc', 'pg_temp'
as $$
  with ing as (
    select i.id as ingreso_id, e.* from sgc.rrhh_ingresos i join sgc.empleados e on e.id = i.empleado_id where i.id = p_ingreso
  ), base as (
    select it.*, e.id as emp_id, e.usuario_id,
      (select d.id from sgc.empleado_documentos d
        where d.empleado_id = e.id
          and ((it.regla_auto = 'doc_cedula' and d.tipo = 'cedula')
            or (it.regla_auto = 'doc_foto' and d.tipo = 'foto_2x2')
            or (it.regla_auto = 'doc_antecedentes' and d.tipo = 'no_antecedentes')
            or (it.regla_auto = 'doc_contrato' and (d.tipo = 'contrato' or d.es_contrato)))
        order by d.created_at desc limit 1) as doc_auto,
      case when it.regla_auto = 'carnet' then
        (select po.id from sgc.personal_obra po
          where po.eliminado_at is null and po.carnet_emitido_at is not null
            and (po.empleado_id = e.id or (e.usuario_id is not null and po.usuario_id = e.usuario_id))
          order by po.carnet_emitido_at desc limit 1) end as carnet_ref,
      case it.regla_auto
        when 'contacto_emergencia' then nullif(btrim(e.contacto_emergencia_nombre), '') is not null
                                    and nullif(btrim(e.contacto_emergencia_telefono), '') is not null
        when 'afp_ars' then nullif(btrim(e.afp), '') is not null and nullif(btrim(e.ars), '') is not null
        when 'cuenta_banco' then nullif(btrim(e.banco), '') is not null and nullif(btrim(e.cuenta_banco), '') is not null
        when 'correo_corporativo' then coalesce(e.email ilike '%@constructorasd.com', false)
              or exists (select 1 from sgc.usuarios u where u.id = e.usuario_id and u.email ilike '%@constructorasd.com')
        when 'usuario_sgc' then exists (select 1 from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id = u.id
                                         where u.id = e.usuario_id and u.activo)
        when 'csd_app' then exists (select 1 from sgc.usuarios u where u.id = e.usuario_id and u.ultima_actividad_app is not null)
              or exists (select 1 from sgc.usuario_dispositivos d where d.usuario_id = e.usuario_id and d.plataforma in ('android', 'ios'))
        when 'laptop' then exists (select 1 from sgc.tec_equipos t where t.empleado_id = e.id and t.tipo = 'laptop' and t.activo)
        else false
      end as dato_auto
    from sgc.rrhh_ingreso_items it
    join ing e on e.ingreso_id = it.ingreso_id
    where it.requiere_modulos is null
       or exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                   where ur.usuario_id = e.usuario_id and r.modulos && it.requiere_modulos)
  ), vivo as (
    select b.*, (b.dato_auto or b.doc_auto is not null or b.carnet_ref is not null) as es_auto from base b
  )
  select v.id, v.clave, v.bloque, v.orden, v.titulo, v.descripcion, v.regla_auto, v.doc_tipo,
         (select a.slug from sgc.ayuda_contenido a where a.tipo = 'guia' and a.activo and a.slug = v.tutorial_slug limit 1),
         case when v.es_auto then 'completado' else v.estado end,
         case when v.es_auto then 'auto' else 'manual' end,
         case when v.es_auto then null else v.completado_por end,
         case when v.es_auto then null else v.completado_at end,
         coalesce(v.doc_auto, v.documento_id), v.nota, v.carnet_ref
    from vivo v
   order by v.bloque, v.orden, v.titulo;
$$;
revoke all on function sgc._rrhh_ingreso_items_vivos(uuid) from public, anon, authenticated;

-- ── 6) RPC de detalle (web y app). p_empleado nulo = el propio ──────────────
create or replace function sgc.rrhh_ingreso_detalle(p_empleado uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare
  e sgc.empleados%rowtype; i sgc.rrhh_ingresos%rowtype;
  v_ver boolean; v_operar boolean; v_propio boolean;
  v_items jsonb; v_total int; v_hechos int;
begin
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '42501'; end if;
  if sgc.alquiler_es_externo() then raise exception 'Sin permiso' using errcode = '42501'; end if;

  if p_empleado is null then
    select * into e from sgc.empleados where usuario_id = auth.uid() order by activo desc, created_at desc limit 1;
    if not found then return jsonb_build_object('existe', false); end if;
  else
    select * into e from sgc.empleados where id = p_empleado;
  end if;

  v_ver := sgc.puede_ver_submodulo('rrhh.ingreso');
  v_operar := sgc.puede_operar_submodulo('rrhh.ingreso');
  v_propio := coalesce(e.usuario_id = auth.uid(), false);
  if not (v_ver or v_propio) then raise exception 'Sin permiso para ver este ingreso' using errcode = '42501'; end if;
  if e.id is null then raise exception 'Empleado no encontrado' using errcode = 'P0002'; end if;

  select * into i from sgc.rrhh_ingresos where empleado_id = e.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'clave', v.clave, 'bloque', v.bloque, 'orden', v.orden, 'titulo', v.titulo,
           'descripcion', v.descripcion, 'regla_auto', v.regla_auto, 'doc_tipo', v.doc_tipo,
           'tutorial_slug', v.tutorial_slug, 'estado', v.estado, 'origen', v.origen,
           'completado_at', v.completado_at,
           'completado_por_nombre', (select u.nombre from sgc.usuarios u where u.id = v.completado_por),
           'documento_id', v.documento_id, 'nota', v.nota, 'ref_id', v.ref_id,
           'puede_marcar_visto', v_propio and v.bloque = 4
         ) order by v.bloque, v.orden, v.titulo), '[]'::jsonb),
         count(*) filter (where v.estado <> 'no_aplica'),
         count(*) filter (where v.estado = 'completado')
    into v_items, v_total, v_hechos
    from sgc._rrhh_ingreso_items_vivos(i.id) v;

  return jsonb_build_object(
    'existe', i.id is not null,
    'ingreso', case when i.id is null then null else jsonb_build_object(
       'id', i.id,
       'estado', case when i.estado = 'cancelado' then 'cancelado' when v_total > 0 and v_hechos = v_total then 'completado' else 'en_curso' end,
       'creado_at', i.creado_at, 'completado_at', i.completado_at) end,
    'empleado', jsonb_build_object(
       'id', e.id, 'nombre', e.nombre, 'apellido', e.apellido, 'cargo', e.cargo, 'departamento', e.departamento,
       'fecha_ingreso', e.fecha_ingreso, 'usuario_id', e.usuario_id),
    'puede_operar', v_operar,
    'es_propio', v_propio,
    'total', v_total,
    'completados', v_hechos,
    'items', v_items);
end $$;
revoke all on function sgc.rrhh_ingreso_detalle(uuid) from public, anon;
grant execute on function sgc.rrhh_ingreso_detalle(uuid) to authenticated, service_role;

-- ── 7) RPC de marcar ────────────────────────────────────────────────────────
create or replace function sgc.rrhh_ingreso_marcar(p_item uuid, p_estado text, p_documento_id uuid default null, p_nota text default null)
returns jsonb
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare
  it sgc.rrhh_ingreso_items%rowtype; v_emp uuid; v_usuario uuid; v_operar boolean; v_total int; v_hechos int;
begin
  perform sgc.rechazar_si_cliente_oauth();
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '42501'; end if;
  if sgc.alquiler_es_externo() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if p_estado is null or p_estado not in ('pendiente', 'completado', 'no_aplica') then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;

  select * into it from sgc.rrhh_ingreso_items where id = p_item for update;
  if found then
    select i.empleado_id, e.usuario_id into v_emp, v_usuario
      from sgc.rrhh_ingresos i join sgc.empleados e on e.id = i.empleado_id where i.id = it.ingreso_id;
  end if;

  v_operar := sgc.puede_operar_submodulo('rrhh.ingreso');
  if not v_operar then
    -- El propio empleado solo marca «visto» (o lo deshace) en el bloque 4.
    if not (coalesce(v_usuario = auth.uid(), false) and it.bloque = 4 and p_estado in ('pendiente', 'completado')
            and p_documento_id is null and p_nota is null) then
      raise exception 'Sin permiso para marcar este punto' using errcode = '42501';
    end if;
  end if;
  if it.id is null then raise exception 'Punto no encontrado' using errcode = 'P0002'; end if;

  if p_documento_id is not null and not exists (
       select 1 from sgc.empleado_documentos d where d.id = p_documento_id and d.empleado_id = v_emp) then
    raise exception 'El documento no es de este empleado' using errcode = '22023';
  end if;

  update sgc.rrhh_ingreso_items set
    estado         = p_estado,
    completado_por = case when p_estado = 'pendiente' then null else auth.uid() end,
    completado_at  = case when p_estado = 'pendiente' then null else now() end,
    documento_id   = case when p_estado = 'pendiente' then null else coalesce(p_documento_id, documento_id) end,
    nota           = coalesce(nullif(btrim(p_nota), ''), nota)
  where id = p_item;

  select count(*) filter (where v.estado <> 'no_aplica'), count(*) filter (where v.estado = 'completado')
    into v_total, v_hechos from sgc._rrhh_ingreso_items_vivos(it.ingreso_id) v;
  update sgc.rrhh_ingresos set
    estado        = case when v_total > 0 and v_hechos = v_total then 'completado' else 'en_curso' end,
    completado_at = case when v_total > 0 and v_hechos = v_total then coalesce(completado_at, now()) end
  where id = it.ingreso_id and estado <> 'cancelado';

  return sgc.rrhh_ingreso_detalle(v_emp);
end $$;
revoke all on function sgc.rrhh_ingreso_marcar(uuid, text, uuid, text) from public, anon;
grant execute on function sgc.rrhh_ingreso_marcar(uuid, text, uuid, text) to authenticated, service_role;

-- ── 8) Lista «Ingresos en curso» ────────────────────────────────────────────
create or replace function sgc.rrhh_ingresos_listar(p_incluir_completados boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc', 'pg_temp'
as $$
begin
  if not sgc.puede_ver_submodulo('rrhh.ingreso') or sgc.alquiler_es_externo() then
    raise exception 'Sin permiso para ver los ingresos' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(f) order by f.creado_at desc)
      from (
        select i.id, i.empleado_id, e.nombre, e.apellido, e.cargo, e.departamento, e.fecha_ingreso, i.creado_at,
               c.total, c.completados
          from sgc.rrhh_ingresos i
          join sgc.empleados e on e.id = i.empleado_id
          cross join lateral (
            select count(*) filter (where v.estado <> 'no_aplica') as total,
                   count(*) filter (where v.estado = 'completado') as completados
              from sgc._rrhh_ingreso_items_vivos(i.id) v) c
         where i.estado <> 'cancelado' and e.activo
           and (not e.es_prueba or sgc.is_admin() or sgc.usuario_actual_es_prueba())
           and (p_incluir_completados or c.completados < c.total)
      ) f), '[]'::jsonb);
end $$;
revoke all on function sgc.rrhh_ingresos_listar(boolean) from public, anon;
grant execute on function sgc.rrhh_ingresos_listar(boolean) to authenticated, service_role;

-- ── 9) Iniciar a mano (empleados de antes: nunca automático) ────────────────
create or replace function sgc.rrhh_ingreso_iniciar(p_empleado uuid)
returns jsonb
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
begin
  perform sgc.rechazar_si_cliente_oauth();
  if not sgc.puede_operar_submodulo('rrhh.ingreso') or sgc.alquiler_es_externo() then
    raise exception 'Sin permiso para iniciar el ingreso' using errcode = '42501';
  end if;
  if sgc._rrhh_ingreso_crear(p_empleado, 'manual') is null then
    raise exception 'Empleado no encontrado' using errcode = 'P0002';
  end if;
  return sgc.rrhh_ingreso_detalle(p_empleado);
end $$;
revoke all on function sgc.rrhh_ingreso_iniciar(uuid) from public, anon;
grant execute on function sgc.rrhh_ingreso_iniciar(uuid) to authenticated, service_role;

-- ── 10) «Pedir a Tecnología que las comparta» → tarea (no comparte nada) ────
create or replace function sgc.rrhh_ingreso_pedir_drive(p_empleado uuid, p_carpetas text[])
returns uuid
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
declare v_nombre text; v_correo text; v_asignado uuid; v_titulo text; v_desc text; v_id uuid;
begin
  perform sgc.rechazar_si_cliente_oauth();
  if not sgc.puede_operar_submodulo('rrhh.ingreso') or sgc.alquiler_es_externo() then
    raise exception 'Sin permiso para pedir las carpetas' using errcode = '42501';
  end if;
  if coalesce(array_length(p_carpetas, 1), 0) = 0 or array_length(p_carpetas, 1) > 100 then
    raise exception 'Elige entre 1 y 100 carpetas' using errcode = '22023';
  end if;
  select btrim(e.nombre || ' ' || e.apellido), coalesce(u.email, e.email) into v_nombre, v_correo
    from sgc.empleados e left join sgc.usuarios u on u.id = e.usuario_id where e.id = p_empleado;
  if v_nombre is null then raise exception 'Empleado no encontrado' using errcode = 'P0002'; end if;

  select u.id into v_asignado
    from sgc.usuarios u
    join sgc.usuarios_roles ur on ur.usuario_id = u.id
    join sgc.roles r on r.id = ur.rol_id
   where u.activo and not u.es_prueba and r.codigo in ('encargado_tecnologia', 'tecnologia', 'admin')
   order by array_position(array['encargado_tecnologia', 'tecnologia', 'admin'], r.codigo::text), u.nombre
   limit 1;
  if v_asignado is null then raise exception 'No hay nadie de Tecnología para asignar la solicitud' using errcode = 'P0002'; end if;

  v_titulo := 'Compartir carpetas de Drive: ' || v_nombre;
  v_desc := 'Ingreso de ' || v_nombre || coalesce(' (' || v_correo || ')', '') || E'.\nCarpetas:\n- ' || array_to_string(p_carpetas, E'\n- ');

  -- Pedirlo dos veces actualiza la misma tarea abierta.
  update sgc.tareas set descripcion = v_desc
   where id = (select t.id from sgc.tareas t where t.titulo = v_titulo and t.estado in ('pendiente', 'en_progreso') limit 1)
  returning id into v_id;
  if v_id is null then
    insert into sgc.tareas (titulo, descripcion, estado, prioridad, asignado_a, asignado_por)
    values (v_titulo, v_desc, 'pendiente', 'media', v_asignado, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function sgc.rrhh_ingreso_pedir_drive(uuid, text[]) from public, anon;
grant execute on function sgc.rrhh_ingreso_pedir_drive(uuid, text[]) to authenticated, service_role;

-- ── 11) Disparadores (un fallo aquí nunca impide guardar al empleado) ───────
create or replace function sgc.tg_rrhh_ingreso_empleado()
returns trigger
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
begin
  -- «Nada retroactivo»: registrar a alguien que entró hace más de 60 días no abre un ingreso.
  if new.activo and new.fecha_ingreso >= current_date - 60 then
    begin
      perform sgc._rrhh_ingreso_crear(new.id, 'empleado');
    exception when others then
      raise warning 'rrhh ingreso no creado para %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end $$;
revoke all on function sgc.tg_rrhh_ingreso_empleado() from public, anon, authenticated;
drop trigger if exists rrhh_ingreso_al_crear on sgc.empleados;
create trigger rrhh_ingreso_al_crear after insert on sgc.empleados
  for each row execute function sgc.tg_rrhh_ingreso_empleado();

create or replace function sgc.tg_rrhh_ingreso_candidato()
returns trigger
language plpgsql security definer
set search_path to 'sgc', 'pg_temp'
as $$
begin
  if new.etapa = 'contratado' and new.empleado_id is not null
     and (tg_op = 'INSERT' or old.etapa is distinct from new.etapa or old.empleado_id is distinct from new.empleado_id) then
    begin
      perform sgc._rrhh_ingreso_crear(new.empleado_id, 'candidato');
    exception when others then
      raise warning 'rrhh ingreso no creado para %: %', new.empleado_id, sqlerrm;
    end;
  end if;
  return new;
end $$;
revoke all on function sgc.tg_rrhh_ingreso_candidato() from public, anon, authenticated;
drop trigger if exists rrhh_ingreso_al_contratar on sgc.rrhh_candidatos;
create trigger rrhh_ingreso_al_contratar after insert or update of etapa, empleado_id on sgc.rrhh_candidatos
  for each row execute function sgc.tg_rrhh_ingreso_candidato();

commit;
