-- EM1/EM10: módulo «Alquiler de maquinaria» (aparte de Flota).
-- Una máquina de Flota pasa a estado `alquilada` mientras dura un contrato; operadores (nuestros o del cliente)
-- reportan el día (horario, horómetro, qué hizo, foto del talonario) y el sistema calcula el cobro: horas × tarifa.
-- Aditiva. Escrituras SOLO por RPC (security definer); las tablas se leen con RLS por contrato.
-- Probar: sql/tests/em10-alquiler-maquinaria.test.sql (incluye aislamiento del usuario externo)
-- Reversa: sql/_reversa/2026-12-22-em10-alquiler-maquinaria.reversa.sql

-- ── Clientes ─────────────────────────────────────────────────────────────────
create table if not exists sgc.clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) > 1),
  rnc text,
  contacto text,
  telefono text,
  correo text,
  notas text,
  activo boolean not null default true,
  es_prueba boolean not null default false,
  creado_por uuid references sgc.usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Contratos ────────────────────────────────────────────────────────────────
create sequence if not exists sgc.alquiler_contratos_codigo_seq;
create table if not exists sgc.alquiler_contratos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique default ('ALQ-' || lpad(nextval('sgc.alquiler_contratos_codigo_seq')::text, 5, '0')),
  vehiculo_id uuid not null references sgc.vehiculos(id),
  cliente_id uuid not null references sgc.clientes(id),
  obra_cliente text,
  desde date not null,
  hasta date,
  opera text not null default 'ambos' check (opera in ('csd','cliente','ambos')),
  tarifa_hora numeric(12,2) not null check (tarifa_hora >= 0),
  minimo_horas numeric(8,2) check (minimo_horas is null or minimo_horas >= 0),
  minimo_periodo text check (minimo_periodo in ('dia','mes')),
  combustible_a_cargo text not null default 'cliente' check (combustible_a_cargo in ('cliente','csd')),
  horometro_entrega numeric(12,1) not null check (horometro_entrega >= 0),
  horometro_devolucion numeric(12,1),
  estado text not null default 'activo' check (estado in ('activo','cerrado','anulado')),
  notas text,
  es_prueba boolean not null default false,
  creado_por uuid references sgc.usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint alquiler_minimo_coherente check ((minimo_horas is null) = (minimo_periodo is null)),
  constraint alquiler_fechas_ok check (hasta is null or hasta >= desde)
);
-- Un vehículo solo puede tener un contrato activo.
create unique index if not exists alquiler_un_activo_por_vehiculo on sgc.alquiler_contratos (vehiculo_id) where estado = 'activo';

create table if not exists sgc.alquiler_contrato_personas (
  contrato_id uuid not null references sgc.alquiler_contratos(id) on delete cascade,
  usuario_id uuid not null references sgc.usuarios(id),
  papel text not null check (papel in ('operador','supervisor')),
  externo boolean not null default false,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (contrato_id, usuario_id, papel)
);

-- ── Reportes diarios ─────────────────────────────────────────────────────────
create table if not exists sgc.alquiler_reportes_diarios (
  id uuid primary key default gen_random_uuid(),
  client_uuid uuid unique,
  contrato_id uuid not null references sgc.alquiler_contratos(id),
  vehiculo_id uuid not null references sgc.vehiculos(id),
  fecha date not null,
  hora_inicio time not null,
  hora_fin time not null,
  almuerzo_min integer not null default 60 check (almuerzo_min between 0 and 240),
  horometro_inicio numeric(12,1) not null check (horometro_inicio >= 0),
  horometro_fin numeric(12,1) not null,
  horas_horometro numeric(8,1) generated always as (horometro_fin - horometro_inicio) stored,
  que_hizo text not null check (length(trim(que_hizo)) > 2),
  talonario_numero text,
  talonario_foto_path text,
  galones numeric(8,2) check (galones is null or galones >= 0),
  motivo_exceso text,
  reportado_por uuid not null references sgc.usuarios(id),
  confirmado_por_supervisor uuid references sgc.usuarios(id),
  confirmado_en timestamptz,
  estado text not null default 'por_revisar' check (estado in ('por_revisar','aprobado','devuelto')),
  nota_revision text,
  revisado_por uuid references sgc.usuarios(id),
  revisado_en timestamptz,
  historial jsonb not null default '[]'::jsonb,
  es_prueba boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint alquiler_horometro_ok check (horometro_fin >= horometro_inicio),
  unique (contrato_id, fecha)
);
create index if not exists alquiler_reportes_estado_idx on sgc.alquiler_reportes_diarios (contrato_id, estado, fecha desc);

-- Combustible del alquiler: NO entra a sgc.combustible (ni a sus alertas de consumo).
create table if not exists sgc.alquiler_combustible (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references sgc.alquiler_contratos(id),
  fecha date not null,
  galones numeric(8,2) not null check (galones > 0),
  pagado_por text not null default 'cliente' check (pagado_por in ('cliente','csd')),
  foto_path text,
  nota text,
  registrado_por uuid not null references sgc.usuarios(id),
  es_prueba boolean not null default false,
  created_at timestamptz not null default now()
);

-- ── Rol y módulo ─────────────────────────────────────────────────────────────
insert into sgc.roles (codigo, nombre, modulos, descripcion, es_operativo, permisos, comparte_ubicacion)
select 'alquiler_externo', 'Operador de alquiler (externo)', array['alquiler'],
       'Persona del cliente que reporta las horas de una máquina alquilada. Solo ve sus contratos.', false, '{}'::jsonb, false
 where not exists (select 1 from sgc.roles where codigo = 'alquiler_externo');

update sgc.roles set modulos = array_append(modulos, 'alquiler')
 where codigo in ('admin','jefe_flota','logistica','direccion') and not ('alquiler' = any(modulos));

-- ── Helpers de permisos ──────────────────────────────────────────────────────
create or replace function sgc.alquiler_es_externo(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                  where ur.usuario_id = p_uid and r.codigo = 'alquiler_externo')
$$;

create or replace function sgc.alquiler_gestor()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select auth.uid() is not null and (sgc.is_admin() or (sgc.tiene_modulo('alquiler') and not sgc.alquiler_es_externo()))
$$;

create or replace function sgc.alquiler_en_contrato(p_contrato uuid, p_papel text default null)
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select exists (select 1 from sgc.alquiler_contrato_personas p
                  where p.contrato_id = p_contrato and p.usuario_id = auth.uid() and p.activo
                    and (p_papel is null or p.papel = p_papel))
$$;

-- ── RLS (solo lectura directa; escrituras por RPC) ───────────────────────────
alter table sgc.clientes enable row level security;
alter table sgc.alquiler_contratos enable row level security;
alter table sgc.alquiler_contrato_personas enable row level security;
alter table sgc.alquiler_reportes_diarios enable row level security;
alter table sgc.alquiler_combustible enable row level security;

drop policy if exists "clientes: gestor" on sgc.clientes;
create policy "clientes: gestor" on sgc.clientes for select to authenticated using (sgc.alquiler_gestor());
drop policy if exists "alquiler_contratos: ver" on sgc.alquiler_contratos;
create policy "alquiler_contratos: ver" on sgc.alquiler_contratos for select to authenticated
  using (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(id));
drop policy if exists "alquiler_personas: ver" on sgc.alquiler_contrato_personas;
create policy "alquiler_personas: ver" on sgc.alquiler_contrato_personas for select to authenticated
  using (sgc.alquiler_gestor() or usuario_id = auth.uid());
drop policy if exists "alquiler_reportes: ver" on sgc.alquiler_reportes_diarios;
create policy "alquiler_reportes: ver" on sgc.alquiler_reportes_diarios for select to authenticated
  using (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(contrato_id));
drop policy if exists "alquiler_combustible: ver" on sgc.alquiler_combustible;
create policy "alquiler_combustible: ver" on sgc.alquiler_combustible for select to authenticated
  using (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(contrato_id));

revoke all on sgc.clientes, sgc.alquiler_contratos, sgc.alquiler_contrato_personas, sgc.alquiler_reportes_diarios, sgc.alquiler_combustible from anon, authenticated;
grant select on sgc.clientes, sgc.alquiler_contratos, sgc.alquiler_contrato_personas, sgc.alquiler_reportes_diarios, sgc.alquiler_combustible to authenticated;
grant all on sgc.clientes, sgc.alquiler_contratos, sgc.alquiler_contrato_personas, sgc.alquiler_reportes_diarios, sgc.alquiler_combustible to service_role;
grant usage, select on sequence sgc.alquiler_contratos_codigo_seq to authenticated, service_role;

-- ── Bucket privado `alquiler` (<contrato>/<fecha>/talonario-<uuid>.jpg) ──────
insert into storage.buckets (id, name, public) values ('alquiler', 'alquiler', false) on conflict (id) do nothing;

-- uuid seguro: nunca lanza error al evaluarse sobre objetos de OTROS buckets.
create or replace function sgc.alquiler_uuid_seguro(p text)
returns uuid language sql immutable as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end
$$;
grant execute on function sgc.alquiler_uuid_seguro(text) to authenticated, service_role;

drop policy if exists "alquiler: leer" on storage.objects;
create policy "alquiler: leer" on storage.objects for select to authenticated
  using (bucket_id = 'alquiler' and (sgc.alquiler_gestor()
         or sgc.alquiler_en_contrato(sgc.alquiler_uuid_seguro(split_part(name, '/', 1)))));
drop policy if exists "alquiler: subir" on storage.objects;
create policy "alquiler: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'alquiler' and (sgc.alquiler_gestor()
         or sgc.alquiler_en_contrato(sgc.alquiler_uuid_seguro(split_part(name, '/', 1)))));

-- ── RPC: contratos ───────────────────────────────────────────────────────────
create or replace function sgc.alquiler_cliente_guardar(p_id uuid, p_nombre text, p_rnc text default null,
  p_contacto text default null, p_telefono text default null, p_correo text default null, p_notas text default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v uuid := coalesce(p_id, gen_random_uuid());
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para gestionar clientes de alquiler.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'El nombre del cliente es obligatorio.' using errcode = '22023'; end if;
  insert into sgc.clientes (id, nombre, rnc, contacto, telefono, correo, notas, creado_por)
  values (v, trim(p_nombre), nullif(trim(p_rnc), ''), nullif(trim(p_contacto), ''), nullif(trim(p_telefono), ''),
          nullif(trim(p_correo), ''), p_notas, auth.uid())
  on conflict (id) do update set nombre = excluded.nombre, rnc = excluded.rnc, contacto = excluded.contacto,
    telefono = excluded.telefono, correo = excluded.correo, notas = excluded.notas, updated_at = now();
  return v;
end $$;

create or replace function sgc.alquiler_contrato_crear(
  p_vehiculo_id uuid, p_cliente_id uuid, p_obra_cliente text, p_desde date, p_hasta date,
  p_opera text, p_tarifa_hora numeric, p_minimo_horas numeric, p_minimo_periodo text,
  p_combustible_a_cargo text, p_horometro_entrega numeric, p_notas text default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid; v_estado text;
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para crear contratos de alquiler.' using errcode = '42501'; end if;
  select estado into v_estado from sgc.vehiculos where id = p_vehiculo_id for update;
  if not found then raise exception 'Vehículo no encontrado.' using errcode = 'P0002'; end if;
  if v_estado = 'alquilada' or exists (select 1 from sgc.alquiler_contratos where vehiculo_id = p_vehiculo_id and estado = 'activo') then
    raise exception 'Esa máquina ya está alquilada.' using errcode = '23505';
  end if;
  if v_estado in ('baja') then raise exception 'Esa máquina está dada de baja.' using errcode = '22023'; end if;
  if not exists (select 1 from sgc.clientes where id = p_cliente_id and activo) then
    raise exception 'Cliente no válido.' using errcode = '22023'; end if;
  insert into sgc.alquiler_contratos (vehiculo_id, cliente_id, obra_cliente, desde, hasta, opera, tarifa_hora, minimo_horas,
      minimo_periodo, combustible_a_cargo, horometro_entrega, notas, creado_por)
  values (p_vehiculo_id, p_cliente_id, nullif(trim(p_obra_cliente), ''), p_desde, p_hasta, coalesce(p_opera, 'ambos'), p_tarifa_hora,
      p_minimo_horas, p_minimo_periodo, coalesce(p_combustible_a_cargo, 'cliente'), p_horometro_entrega, p_notas, auth.uid())
  returning id into v_id;
  update sgc.vehiculos set estado = 'alquilada' where id = p_vehiculo_id;
  return v_id;
end $$;

create or replace function sgc.alquiler_contrato_cerrar(p_id uuid, p_horometro_devolucion numeric, p_fecha date default current_date)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v sgc.alquiler_contratos%rowtype;
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para cerrar contratos de alquiler.' using errcode = '42501'; end if;
  select * into v from sgc.alquiler_contratos where id = p_id for update;
  if not found then raise exception 'Contrato no encontrado.' using errcode = 'P0002'; end if;
  if v.estado <> 'activo' then raise exception 'El contrato ya está cerrado.' using errcode = '22023'; end if;
  if p_horometro_devolucion is null or p_horometro_devolucion < v.horometro_entrega then
    raise exception 'El horómetro de devolución no puede ser menor al de entrega (%).', v.horometro_entrega using errcode = '22023'; end if;
  update sgc.alquiler_contratos set estado = 'cerrado', horometro_devolucion = p_horometro_devolucion,
         hasta = greatest(p_fecha, desde), updated_at = now() where id = p_id;
  update sgc.vehiculos set estado = 'activo' where id = v.vehiculo_id and estado = 'alquilada';
  -- Los externos de este contrato pierden acceso (y el usuario se desactiva si no tiene otro contrato activo).
  update sgc.alquiler_contrato_personas set activo = false where contrato_id = p_id and externo;
  update sgc.usuarios u set activo = false, updated_at = now()
   where u.id in (select usuario_id from sgc.alquiler_contrato_personas where contrato_id = p_id and externo)
     and not exists (select 1 from sgc.alquiler_contrato_personas p2
                      join sgc.alquiler_contratos c2 on c2.id = p2.contrato_id
                     where p2.usuario_id = u.id and p2.activo and c2.estado = 'activo');
end $$;

create or replace function sgc.alquiler_persona_asignar(p_contrato uuid, p_usuario uuid, p_papel text, p_externo boolean default false)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para asignar personas al contrato.' using errcode = '42501'; end if;
  if p_papel not in ('operador','supervisor') then raise exception 'Papel no válido.' using errcode = '22023'; end if;
  if not exists (select 1 from sgc.alquiler_contratos where id = p_contrato and estado = 'activo') then
    raise exception 'El contrato no está activo.' using errcode = '22023'; end if;
  if p_externo and not sgc.alquiler_es_externo(p_usuario) then
    raise exception 'Esa persona no es un usuario externo de alquiler.' using errcode = '22023'; end if;
  insert into sgc.alquiler_contrato_personas (contrato_id, usuario_id, papel, externo, activo)
  values (p_contrato, p_usuario, p_papel, coalesce(p_externo, false), true)
  on conflict (contrato_id, usuario_id, papel) do update set activo = true, externo = excluded.externo;
end $$;

-- ── RPC: reportes ────────────────────────────────────────────────────────────
create or replace function sgc.alquiler_reporte_guardar(
  p_client_uuid uuid, p_contrato uuid, p_fecha date, p_hora_inicio time, p_hora_fin time, p_almuerzo_min integer,
  p_horometro_inicio numeric, p_horometro_fin numeric, p_que_hizo text, p_talonario_numero text default null,
  p_talonario_foto_path text default null, p_galones numeric default null, p_motivo_exceso text default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  v_c sgc.alquiler_contratos%rowtype; v_gestor boolean := sgc.alquiler_gestor(); v_prev sgc.alquiler_reportes_diarios%rowtype;
  v_id uuid; v_hist jsonb;
begin
  if auth.uid() is null then raise exception 'No autenticado.' using errcode = '42501'; end if;
  -- Idempotente (outbox de la app): mismo client_uuid => mismo reporte.
  if p_client_uuid is not null then
    select id into v_id from sgc.alquiler_reportes_diarios where client_uuid = p_client_uuid;
    if found then return v_id; end if;
  end if;
  select * into v_c from sgc.alquiler_contratos where id = p_contrato;
  if not found then raise exception 'Contrato no encontrado.' using errcode = 'P0002'; end if;
  if not (v_gestor or sgc.alquiler_en_contrato(p_contrato, 'operador')) then
    raise exception 'No eres operador de este contrato.' using errcode = '42501'; end if;
  if v_c.estado <> 'activo' then raise exception 'El contrato no está activo.' using errcode = '22023'; end if;
  if p_fecha > current_date then raise exception 'No se pueden reportar días futuros.' using errcode = '22023'; end if;
  if not v_gestor and p_fecha < current_date - 7 then
    raise exception 'Solo se pueden reportar los últimos 7 días; pide a CSD que lo registre.' using errcode = '22023'; end if;
  if p_fecha < v_c.desde then raise exception 'Ese día es anterior al inicio del contrato.' using errcode = '22023'; end if;
  if p_horometro_fin < p_horometro_inicio then raise exception 'El horómetro final no puede ser menor al inicial.' using errcode = '22023'; end if;
  if p_horometro_fin - p_horometro_inicio > 16 and nullif(trim(coalesce(p_motivo_exceso, '')), '') is null then
    raise exception 'Más de 16 horas en un día: escribe el motivo.' using errcode = '22023'; end if;
  if p_hora_fin <= p_hora_inicio then raise exception 'La hora de fin debe ser después de la de inicio.' using errcode = '22023'; end if;

  select * into v_prev from sgc.alquiler_reportes_diarios where contrato_id = p_contrato and fecha = p_fecha for update;
  if found then
    if v_prev.estado = 'aprobado' and not v_gestor then
      raise exception 'Ese día ya fue aprobado; pide a CSD que lo corrija.' using errcode = '22023'; end if;
    v_hist := v_prev.historial || jsonb_build_array(jsonb_build_object('cuando', now(), 'por', auth.uid(),
      'antes', jsonb_build_object('hora_inicio', v_prev.hora_inicio, 'hora_fin', v_prev.hora_fin, 'horometro_inicio', v_prev.horometro_inicio,
        'horometro_fin', v_prev.horometro_fin, 'que_hizo', v_prev.que_hizo, 'estado', v_prev.estado)));
    update sgc.alquiler_reportes_diarios set hora_inicio = p_hora_inicio, hora_fin = p_hora_fin, almuerzo_min = coalesce(p_almuerzo_min, 60),
        horometro_inicio = p_horometro_inicio, horometro_fin = p_horometro_fin, que_hizo = p_que_hizo,
        talonario_numero = coalesce(p_talonario_numero, talonario_numero),
        talonario_foto_path = coalesce(p_talonario_foto_path, talonario_foto_path),
        galones = coalesce(p_galones, galones), motivo_exceso = p_motivo_exceso, estado = 'por_revisar', nota_revision = null,
        confirmado_por_supervisor = null, confirmado_en = null, historial = v_hist, updated_at = now()
     where id = v_prev.id;
    return v_prev.id;
  end if;

  insert into sgc.alquiler_reportes_diarios (client_uuid, contrato_id, vehiculo_id, fecha, hora_inicio, hora_fin, almuerzo_min,
      horometro_inicio, horometro_fin, que_hizo, talonario_numero, talonario_foto_path, galones, motivo_exceso, reportado_por, es_prueba)
  values (p_client_uuid, p_contrato, v_c.vehiculo_id, p_fecha, p_hora_inicio, p_hora_fin, coalesce(p_almuerzo_min, 60),
      p_horometro_inicio, p_horometro_fin, p_que_hizo, p_talonario_numero, p_talonario_foto_path, p_galones, p_motivo_exceso, auth.uid(), v_c.es_prueba)
  returning id into v_id;
  return v_id;
end $$;

create or replace function sgc.alquiler_reporte_revisar(p_id uuid, p_estado text, p_nota text default null)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v sgc.alquiler_reportes_diarios%rowtype; v_cod text;
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para revisar reportes de alquiler.' using errcode = '42501'; end if;
  if p_estado not in ('aprobado','devuelto') then raise exception 'Estado no válido.' using errcode = '22023'; end if;
  if p_estado = 'devuelto' and length(trim(coalesce(p_nota, ''))) < 3 then
    raise exception 'Escribe por qué lo devuelves.' using errcode = '22023'; end if;
  update sgc.alquiler_reportes_diarios set estado = p_estado, nota_revision = p_nota, revisado_por = auth.uid(), revisado_en = now(), updated_at = now()
   where id = p_id returning * into v;
  if not found then raise exception 'Reporte no encontrado.' using errcode = 'P0002'; end if;
  if p_estado = 'devuelto' then
    select codigo into v_cod from sgc.alquiler_contratos where id = v.contrato_id;
    perform sgc.notificar(v.reportado_por, 'alquiler', 'Reporte de alquiler devuelto',
      format('%s · %s: %s', v_cod, to_char(v.fecha, 'DD/MM/YYYY'), p_nota), '/alquiler?id=' || v.contrato_id::text);
  end if;
end $$;

create or replace function sgc.alquiler_reporte_confirmar(p_id uuid)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_contrato uuid;
begin
  select contrato_id into v_contrato from sgc.alquiler_reportes_diarios where id = p_id;
  if not found then raise exception 'Reporte no encontrado.' using errcode = 'P0002'; end if;
  if not sgc.alquiler_en_contrato(v_contrato, 'supervisor') then
    raise exception 'Solo el supervisor del contrato puede confirmar.' using errcode = '42501'; end if;
  update sgc.alquiler_reportes_diarios set confirmado_por_supervisor = auth.uid(), confirmado_en = now() where id = p_id;
end $$;

create or replace function sgc.alquiler_combustible_registrar(p_contrato uuid, p_fecha date, p_galones numeric,
  p_pagado_por text default 'cliente', p_foto_path text default null, p_nota text default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid;
begin
  if not (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(p_contrato, 'operador')) then
    raise exception 'No eres operador de este contrato.' using errcode = '42501'; end if;
  if p_galones is null or p_galones <= 0 then raise exception 'Los galones deben ser mayores a 0.' using errcode = '22023'; end if;
  insert into sgc.alquiler_combustible (contrato_id, fecha, galones, pagado_por, foto_path, nota, registrado_por)
  values (p_contrato, p_fecha, p_galones, coalesce(p_pagado_por, 'cliente'), p_foto_path, p_nota, auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- Contratos de quien llama (para la app y el externo): sin tarifa ni datos de otros módulos.
create or replace function sgc.alquiler_mis_contratos()
returns jsonb language sql stable security definer set search_path = sgc, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'codigo', c.codigo, 'estado', c.estado, 'desde', c.desde, 'hasta', c.hasta,
    'obra_cliente', c.obra_cliente, 'cliente', cl.nombre, 'horometro_entrega', c.horometro_entrega,
    'maquina', jsonb_build_object('id', v.id, 'placa', v.placa, 'tipo', v.tipo),
    'papel', (select string_agg(p.papel, ',') from sgc.alquiler_contrato_personas p where p.contrato_id = c.id and p.usuario_id = auth.uid() and p.activo),
    'ultimo_horometro', (select r.horometro_fin from sgc.alquiler_reportes_diarios r where r.contrato_id = c.id order by r.fecha desc limit 1),
    'reportes', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'fecha', r.fecha, 'estado', r.estado, 'horas', r.horas_horometro,
                    'nota_revision', r.nota_revision, 'talonario_foto_path', r.talonario_foto_path) order by r.fecha desc)
                 from (select * from sgc.alquiler_reportes_diarios x where x.contrato_id = c.id order by x.fecha desc limit 14) r), '[]'::jsonb)
  ) order by c.created_at desc), '[]'::jsonb)
  from sgc.alquiler_contratos c
  join sgc.clientes cl on cl.id = c.cliente_id
  join sgc.vehiculos v on v.id = c.vehiculo_id
  where c.estado = 'activo' and (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(c.id))
$$;

-- Cobro: una sola fórmula. Solo días APROBADOS. Mínimo por día o por mes (sin ITBIS).
create or replace function sgc.alquiler_estado_cuenta(p_contrato uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare
  c sgc.alquiler_contratos%rowtype; v_dias jsonb; v_horas numeric; v_fact numeric; v_gal numeric; v_gal_c numeric;
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes permiso para ver el estado de cuenta.' using errcode = '42501'; end if;
  select * into c from sgc.alquiler_contratos where id = p_contrato;
  if not found then raise exception 'Contrato no encontrado.' using errcode = 'P0002'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('fecha', r.fecha, 'horas', r.horas_horometro, 'hora_inicio', r.hora_inicio,
           'hora_fin', r.hora_fin, 'talonario', r.talonario_numero, 'que_hizo', r.que_hizo) order by r.fecha), '[]'::jsonb),
         coalesce(sum(r.horas_horometro), 0)
    into v_dias, v_horas
    from sgc.alquiler_reportes_diarios r
   where r.contrato_id = p_contrato and r.estado = 'aprobado' and r.fecha between p_desde and p_hasta;

  v_fact := case
    when c.minimo_periodo = 'dia' then
      (select coalesce(sum(greatest(r.horas_horometro, c.minimo_horas)), 0) from sgc.alquiler_reportes_diarios r
        where r.contrato_id = p_contrato and r.estado = 'aprobado' and r.fecha between p_desde and p_hasta)
    when c.minimo_periodo = 'mes' then
      (select coalesce(sum(greatest(m.h, c.minimo_horas)), 0) from (
         select date_trunc('month', r.fecha) mes, sum(r.horas_horometro) h from sgc.alquiler_reportes_diarios r
          where r.contrato_id = p_contrato and r.estado = 'aprobado' and r.fecha between p_desde and p_hasta group by 1) m)
    else v_horas end;

  select coalesce(sum(galones), 0) into v_gal from sgc.alquiler_reportes_diarios
   where contrato_id = p_contrato and fecha between p_desde and p_hasta and galones is not null;
  select coalesce(sum(galones), 0) into v_gal_c from sgc.alquiler_combustible
   where contrato_id = p_contrato and fecha between p_desde and p_hasta;

  return jsonb_build_object('contrato', c.codigo, 'desde', p_desde, 'hasta', p_hasta, 'dias', v_dias,
    'horas', v_horas, 'minimo_horas', c.minimo_horas, 'minimo_periodo', c.minimo_periodo, 'horas_facturables', v_fact,
    'tarifa_hora', c.tarifa_hora, 'total', round(v_fact * c.tarifa_hora, 2), 'itbis', 'no incluido',
    'galones', v_gal + v_gal_c, 'galones_por_hora', case when v_horas > 0 then round((v_gal + v_gal_c) / v_horas, 2) end,
    'pendientes_de_aprobar', (select count(*) from sgc.alquiler_reportes_diarios r where r.contrato_id = p_contrato
                               and r.estado <> 'aprobado' and r.fecha between p_desde and p_hasta));
end $$;

do $$
declare f text;
begin
  for f in select unnest(array[
    'sgc.alquiler_es_externo(uuid)','sgc.alquiler_gestor()','sgc.alquiler_en_contrato(uuid,text)',
    'sgc.alquiler_cliente_guardar(uuid,text,text,text,text,text,text)',
    'sgc.alquiler_contrato_crear(uuid,uuid,text,date,date,text,numeric,numeric,text,text,numeric,text)',
    'sgc.alquiler_contrato_cerrar(uuid,numeric,date)','sgc.alquiler_persona_asignar(uuid,uuid,text,boolean)',
    'sgc.alquiler_reporte_guardar(uuid,uuid,date,time,time,integer,numeric,numeric,text,text,text,numeric,text)',
    'sgc.alquiler_reporte_revisar(uuid,text,text)','sgc.alquiler_reporte_confirmar(uuid)',
    'sgc.alquiler_combustible_registrar(uuid,date,numeric,text,text,text)','sgc.alquiler_mis_contratos()',
    'sgc.alquiler_estado_cuenta(uuid,date,date)'])
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
