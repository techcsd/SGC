-- EJ6 (ronda 16-dic-2026) — Aseguramiento (pólizas) por el SGC, no por WhatsApp.
-- Los ingenieros dejan de mandarle a Yonairy cédula / nombre+cargo+obra / fecha de nacimiento / contrato firmado por WhatsApp:
-- el contrato firmado crea solo la solicitud de ALTA; un descargo/renuncia firmado (o ficha inactiva) crea la BAJA.
-- Permiso: submódulo `rrhh.aseguramiento` (admin y todo el que tenga el módulo `rrhh`, p. ej. asistente_administrativa y
-- jefe_rrhh, lo reciben por herencia de AG12; el rol `abogado` se otorga explícito abajo).
-- Aditiva. Escrituras SOLO por RPC security definer; el cliente no escribe en estas tablas.
begin;

-- ── 1) Tablas ────────────────────────────────────────────────────────────────────────────────────
create table if not exists sgc.personal_aseguramiento_solicitudes (
  id             uuid primary key default gen_random_uuid(),
  personal_id    uuid not null references sgc.personal_obra(id) on delete cascade,
  proyecto_id    uuid references sgc.proyectos(id),
  tipo           text not null check (tipo in ('alta','baja')),
  estado         text not null default 'por_asegurar'
                   check (estado in ('por_asegurar','faltan_datos','enviado','asegurado','rechazado','baja_pendiente','dado_de_baja')),
  pedido_por     uuid references sgc.usuarios(id),
  atendido_por   uuid references sgc.usuarios(id),
  poliza_numero  text,
  aseguradora    text,
  vence          date,
  pdf_path       text,
  falta_texto    text,
  notas          text,
  es_prueba      boolean not null default false,
  aviso_vence_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
comment on table sgc.personal_aseguramiento_solicitudes is 'EJ6 — bandeja de Aseguramiento (RRHH). Una abierta por persona y tipo.';
-- Sin duplicados: una solicitud ABIERTA por persona y tipo.
create unique index if not exists uq_aseg_sol_abierta on sgc.personal_aseguramiento_solicitudes (personal_id, tipo)
  where estado not in ('asegurado','rechazado','dado_de_baja');
create index if not exists idx_aseg_sol_estado on sgc.personal_aseguramiento_solicitudes (estado, created_at desc);

create table if not exists sgc.personal_aseguramiento_eventos (
  id           uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references sgc.personal_aseguramiento_solicitudes(id) on delete cascade,
  tipo         text not null,
  detalle      text,
  usuario_id   uuid references sgc.usuarios(id),
  created_at   timestamptz not null default now()
);
create index if not exists idx_aseg_ev_sol on sgc.personal_aseguramiento_eventos (solicitud_id, created_at);

alter table sgc.personal_aseguramiento_solicitudes enable row level security;
alter table sgc.personal_aseguramiento_eventos enable row level security;
-- Ver: quien tiene el permiso, o quien la pidió. (Los datos de la persona salen por la RPC `aseguramiento_bandeja`, no por aquí.)
drop policy if exists aseg_sol_sel on sgc.personal_aseguramiento_solicitudes;
create policy aseg_sol_sel on sgc.personal_aseguramiento_solicitudes for select to authenticated
  using (sgc.puede_ver_submodulo('rrhh.aseguramiento') or pedido_por = auth.uid());
drop policy if exists aseg_ev_sel on sgc.personal_aseguramiento_eventos;
create policy aseg_ev_sel on sgc.personal_aseguramiento_eventos for select to authenticated
  using (exists (select 1 from sgc.personal_aseguramiento_solicitudes s where s.id = solicitud_id
                  and (sgc.puede_ver_submodulo('rrhh.aseguramiento') or s.pedido_por = auth.uid())));
grant select on sgc.personal_aseguramiento_solicitudes, sgc.personal_aseguramiento_eventos to authenticated;
grant all on sgc.personal_aseguramiento_solicitudes, sgc.personal_aseguramiento_eventos to service_role;

-- Bucket privado para el PDF de la póliza.
insert into storage.buckets (id, name, public, file_size_limit)
values ('aseguramiento-docs', 'aseguramiento-docs', false, 15728640) on conflict (id) do nothing;
drop policy if exists "aseguramiento-docs: leer" on storage.objects;
create policy "aseguramiento-docs: leer" on storage.objects for select to authenticated
  using (bucket_id = 'aseguramiento-docs' and sgc.puede_ver_submodulo('rrhh.aseguramiento'));
drop policy if exists "aseguramiento-docs: subir" on storage.objects;
create policy "aseguramiento-docs: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'aseguramiento-docs' and sgc.puede_operar_submodulo('rrhh.aseguramiento'));
drop policy if exists "aseguramiento-docs: reemplazar" on storage.objects;
create policy "aseguramiento-docs: reemplazar" on storage.objects for update to authenticated
  using (bucket_id = 'aseguramiento-docs' and sgc.puede_operar_submodulo('rrhh.aseguramiento'));

-- ── 2) Helpers internos ──────────────────────────────────────────────────────────────────────────
create or replace function sgc._aseg_evento(p_sol uuid, p_tipo text, p_detalle text) returns void
language sql security definer set search_path = sgc, pg_temp as $$
  insert into sgc.personal_aseguramiento_eventos (solicitud_id, tipo, detalle, usuario_id) values (p_sol, p_tipo, p_detalle, auth.uid());
$$;
revoke all on function sgc._aseg_evento(uuid, text, text) from public, anon, authenticated;

-- Crea la solicitud si no hay una abierta del mismo tipo. Devuelve su id (la existente o la nueva).
create or replace function sgc._aseg_crear(p_personal uuid, p_tipo text, p_usuario uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid; v_p sgc.personal_obra%rowtype;
begin
  select * into v_p from sgc.personal_obra where id = p_personal;
  if not found then return null; end if;
  select id into v_id from sgc.personal_aseguramiento_solicitudes
   where personal_id = p_personal and tipo = p_tipo and estado not in ('asegurado','rechazado','dado_de_baja');
  if v_id is not null then return v_id; end if;
  insert into sgc.personal_aseguramiento_solicitudes (personal_id, proyecto_id, tipo, estado, pedido_por, es_prueba)
  values (p_personal, v_p.proyecto_id, p_tipo, case when p_tipo = 'alta' then 'por_asegurar' else 'baja_pendiente' end,
          p_usuario, coalesce(v_p.es_prueba, false))
  returning id into v_id;
  insert into sgc.personal_aseguramiento_eventos (solicitud_id, tipo, detalle, usuario_id) values (v_id, 'creada', p_motivo, p_usuario);
  -- Aviso (campana + correo del SGC según preferencias) a quienes operan Aseguramiento. Sin datos personales en el texto.
  perform sgc.notificar_modulo('rrhh', 'info',
    case when p_tipo = 'alta' then 'Nueva solicitud de aseguramiento' else 'Baja de póliza pendiente' end,
    case when p_tipo = 'alta' then 'Hay una persona por asegurar. Ábrela en RRHH › Aseguramiento.' else 'Hay una baja de póliza pendiente. Ábrela en RRHH › Aseguramiento.' end,
    '/rrhh/aseguramiento');
  return v_id;
end $$;
revoke all on function sgc._aseg_crear(uuid, text, uuid, text) from public, anon, authenticated;

-- ── 3) RPC: pedir aseguramiento (desde el expediente) ───────────────────────────────────────────
create or replace function sgc.aseguramiento_solicitar(p_personal uuid, p_tipo text default 'alta') returns uuid
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_p sgc.personal_obra%rowtype;
begin
  if p_tipo not in ('alta','baja') then raise exception 'Tipo inválido.' using errcode = '22023'; end if;
  select * into v_p from sgc.personal_obra where id = p_personal;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  if not (sgc.puede_gestionar_personal_obra(v_p.proyecto_id) or sgc.puede_operar_submodulo('rrhh.aseguramiento')) then
    raise exception 'No tienes permiso para pedir aseguramiento de esta persona.' using errcode = '42501';
  end if;
  return sgc._aseg_crear(p_personal, p_tipo, auth.uid(), 'Pedida desde el expediente');
end $$;
revoke all on function sgc.aseguramiento_solicitar(uuid, text) from public, anon;
grant execute on function sgc.aseguramiento_solicitar(uuid, text) to authenticated;

-- ── 4) RPC: actualizar estado (RRHH) ─────────────────────────────────────────────────────────────
create or replace function sgc.aseguramiento_actualizar(
  p_id uuid, p_estado text, p_poliza text default null, p_aseguradora text default null,
  p_vence date default null, p_pdf_path text default null, p_nota text default null
) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_s sgc.personal_aseguramiento_solicitudes%rowtype;
begin
  if not sgc.puede_operar_submodulo('rrhh.aseguramiento') then raise exception 'No tienes permiso para atender aseguramientos.' using errcode = '42501'; end if;
  if p_estado not in ('por_asegurar','faltan_datos','enviado','asegurado','rechazado','baja_pendiente','dado_de_baja') then
    raise exception 'Estado inválido.' using errcode = '22023';
  end if;
  select * into v_s from sgc.personal_aseguramiento_solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  if p_estado = 'asegurado' and (coalesce(btrim(p_poliza), '') = '' or coalesce(btrim(p_aseguradora), '') = '') then
    raise exception 'Para marcar asegurado se necesita el número de póliza y la aseguradora.' using errcode = '22023';
  end if;
  if p_estado = 'rechazado' and coalesce(btrim(p_nota), '') = '' then
    raise exception 'Indica el motivo del rechazo.' using errcode = '22023';
  end if;
  update sgc.personal_aseguramiento_solicitudes set
    estado = p_estado, atendido_por = auth.uid(),
    poliza_numero = coalesce(nullif(btrim(p_poliza), ''), poliza_numero),
    aseguradora   = coalesce(nullif(btrim(p_aseguradora), ''), aseguradora),
    vence         = coalesce(p_vence, vence),
    pdf_path      = coalesce(p_pdf_path, pdf_path),
    notas         = coalesce(nullif(btrim(p_nota), ''), notas),
    updated_at = now()
   where id = p_id;
  perform sgc._aseg_evento(p_id, 'estado:' || p_estado, p_nota);
  -- Resultado al expediente (semáforo de aseguramiento que ya existe).
  if p_estado = 'asegurado' and v_s.tipo = 'alta' then
    update sgc.personal_obra set aseguramiento_estado = 'asegurado', aseguramiento_fecha = current_date,
           aseguramiento_doc_path = coalesce(p_pdf_path, aseguramiento_doc_path) where id = v_s.personal_id;
  elsif p_estado = 'dado_de_baja' then
    update sgc.personal_obra set aseguramiento_estado = 'no_asegurado', aseguramiento_fecha = current_date where id = v_s.personal_id;
  end if;
  -- Aviso al ingeniero que la pidió.
  if v_s.pedido_por is not null and p_estado in ('asegurado','rechazado','dado_de_baja') then
    perform sgc.notificar(v_s.pedido_por, 'info',
      case p_estado when 'asegurado' then 'Persona asegurada' when 'rechazado' then 'Aseguramiento rechazado' else 'Baja de póliza hecha' end,
      case p_estado when 'rechazado' then 'Aseguramiento rechazado: ' || coalesce(p_nota, '') else 'Revisa el expediente de la persona.' end,
      '/proyectos/personal/' || v_s.personal_id);
  end if;
end $$;
revoke all on function sgc.aseguramiento_actualizar(uuid, text, text, text, date, text, text) from public, anon;
grant execute on function sgc.aseguramiento_actualizar(uuid, text, text, text, date, text, text) to authenticated;

-- ── 5) RPC: pedir lo que falta (RRHH → ingeniero) y responder (ingeniero → RRHH) ───────────────────
create or replace function sgc.aseguramiento_pedir_faltante(p_id uuid, p_que text) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_s sgc.personal_aseguramiento_solicitudes%rowtype;
begin
  if not sgc.puede_operar_submodulo('rrhh.aseguramiento') then raise exception 'No tienes permiso para atender aseguramientos.' using errcode = '42501'; end if;
  if coalesce(btrim(p_que), '') = '' then raise exception 'Escribe qué falta.' using errcode = '22023'; end if;
  select * into v_s from sgc.personal_aseguramiento_solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  update sgc.personal_aseguramiento_solicitudes set estado = 'faltan_datos', falta_texto = btrim(p_que), atendido_por = auth.uid(), updated_at = now() where id = p_id;
  perform sgc._aseg_evento(p_id, 'falta', p_que);
  perform sgc.notificar(v_s.pedido_por, 'info', 'Falta información para asegurar', 'Aseguramiento pide: ' || btrim(p_que), '/proyectos/personal/' || v_s.personal_id);
end $$;
revoke all on function sgc.aseguramiento_pedir_faltante(uuid, text) from public, anon;
grant execute on function sgc.aseguramiento_pedir_faltante(uuid, text) to authenticated;

create or replace function sgc.aseguramiento_responder(p_id uuid, p_respuesta text) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_s sgc.personal_aseguramiento_solicitudes%rowtype;
begin
  select * into v_s from sgc.personal_aseguramiento_solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  if not (v_s.pedido_por = auth.uid() or exists (select 1 from sgc.personal_obra p where p.id = v_s.personal_id and sgc.puede_gestionar_personal_obra(p.proyecto_id))) then
    raise exception 'No puedes responder esta solicitud.' using errcode = '42501';
  end if;
  update sgc.personal_aseguramiento_solicitudes set estado = 'por_asegurar', falta_texto = null, updated_at = now() where id = p_id and estado = 'faltan_datos';
  perform sgc._aseg_evento(p_id, 'respuesta', p_respuesta);
  perform sgc.notificar_modulo('rrhh', 'info', 'Respondieron una solicitud de aseguramiento', 'Ya hay lo que faltaba. Ábrela en RRHH › Aseguramiento.', '/rrhh/aseguramiento');
end $$;
revoke all on function sgc.aseguramiento_responder(uuid, text) from public, anon;
grant execute on function sgc.aseguramiento_responder(uuid, text) to authenticated;

-- ── 6) RPC: bandeja (solo los campos de aseguramiento, no todo Personal de obra) ───────────────────
create or replace function sgc.aseguramiento_bandeja(p_estado text default null, p_buscar text default null)
returns table (
  id uuid, tipo text, estado text, created_at timestamptz, updated_at timestamptz, personal_id uuid,
  nombre text, documento text, tipo_documento text, cargo text, obra text, fecha_nacimiento date, tarifa_hora numeric,
  cedula_path text, contrato_firmado_path text, contrato_firmado_at timestamptz,
  poliza_numero text, aseguradora text, vence date, pdf_path text, falta_texto text, notas text, pedido_por_nombre text
)
language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v_b text := nullif(btrim(coalesce(p_buscar, '')), '');
begin
  if not sgc.puede_ver_submodulo('rrhh.aseguramiento') then raise exception 'No tienes permiso para ver aseguramientos.' using errcode = '42501'; end if;
  return query
  select s.id, s.tipo, s.estado, s.created_at, s.updated_at, s.personal_id,
         btrim(p.nombre || ' ' || coalesce(p.apellido, ''))::text, p.documento_numero::text, p.tipo_documento::text,
         c.nombre::text, pr.nombre::text, p.fecha_nacimiento, p.tarifa_hora::numeric,
         (select f.foto_path from sgc.personal_obra_fotos f where f.personal_id = p.id and f.tipo = 'documento')::text,
         (select d.firmado_path from sgc.personal_documentos d where d.personal_id = p.id and d.categoria = 'contrato_obra' and d.estado = 'firmado' order by d.firmado_at desc nulls last limit 1)::text,
         (select d.firmado_at from sgc.personal_documentos d where d.personal_id = p.id and d.categoria = 'contrato_obra' and d.estado = 'firmado' order by d.firmado_at desc nulls last limit 1),
         s.poliza_numero::text, s.aseguradora::text, s.vence, s.pdf_path::text, s.falta_texto::text, s.notas::text,
         (select u.nombre from sgc.usuarios u where u.id = s.pedido_por)::text
    from sgc.personal_aseguramiento_solicitudes s
    join sgc.personal_obra p on p.id = s.personal_id
    left join sgc.cargos c on c.id = p.cargo_id
    left join sgc.proyectos pr on pr.id = coalesce(s.proyecto_id, p.proyecto_id)
   where (p_estado is null or s.estado = p_estado)
     and (v_b is null or p.nombre ilike '%' || v_b || '%' or p.apellido ilike '%' || v_b || '%' or p.documento_numero ilike '%' || v_b || '%')
   order by (s.estado in ('por_asegurar','faltan_datos','baja_pendiente')) desc, s.created_at desc
   limit 500;
end $$;
revoke all on function sgc.aseguramiento_bandeja(text, text) from public, anon;
grant execute on function sgc.aseguramiento_bandeja(text, text) to authenticated;

-- Quién bajó el paquete para la aseguradora (rastro).
create or replace function sgc.aseguramiento_registrar_descarga(p_ids uuid[]) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v uuid;
begin
  if not sgc.puede_ver_submodulo('rrhh.aseguramiento') then raise exception 'No tienes permiso.' using errcode = '42501'; end if;
  foreach v in array coalesce(p_ids, '{}') loop
    perform sgc._aseg_evento(v, 'descarga_paquete', 'Paquete para la aseguradora descargado');
  end loop;
end $$;
revoke all on function sgc.aseguramiento_registrar_descarga(uuid[]) from public, anon;
grant execute on function sgc.aseguramiento_registrar_descarga(uuid[]) to authenticated;

-- ── 7) Altas y bajas solas ─────────────────────────────────────────────────────────────────────────
create or replace function sgc.tg_personal_documentos_aseguramiento() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if new.estado = 'firmado' and (tg_op = 'INSERT' or old.estado is distinct from 'firmado') and not coalesce(new.es_prueba, false) then
    if new.categoria = 'contrato_obra' then
      perform sgc._aseg_crear(new.personal_id, 'alta', coalesce(new.firmado_por, new.generado_por), 'Contrato por obra firmado');
    elsif new.categoria in ('descargo_csd','descargo_maestro','carta_renuncia') then
      perform sgc._aseg_crear(new.personal_id, 'baja', coalesce(new.firmado_por, new.generado_por), 'Documento de salida firmado');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_personal_documentos_aseguramiento on sgc.personal_documentos;
create trigger trg_personal_documentos_aseguramiento after insert or update of estado on sgc.personal_documentos
  for each row execute function sgc.tg_personal_documentos_aseguramiento();

create or replace function sgc.tg_personal_obra_baja_aseguramiento() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if new.estado = 'inactivo' and old.estado is distinct from 'inactivo' and new.aseguramiento_estado = 'asegurado' and not coalesce(new.es_prueba, false) then
    perform sgc._aseg_crear(new.id, 'baja', auth.uid(), 'Ficha marcada inactiva');
  end if;
  return new;
end $$;
drop trigger if exists trg_personal_obra_baja_aseguramiento on sgc.personal_obra;
create trigger trg_personal_obra_baja_aseguramiento after update of estado on sgc.personal_obra
  for each row execute function sgc.tg_personal_obra_baja_aseguramiento();

-- ── 8) Avisos 30 días antes del vencimiento (uno por póliza) ───────────────────────────────────────
create or replace function sgc.aseguramiento_avisar_vencimientos() returns int
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare r record; n int := 0;
begin
  for r in select id, personal_id, vence from sgc.personal_aseguramiento_solicitudes
            where tipo = 'alta' and estado = 'asegurado' and vence is not null and aviso_vence_at is null and not es_prueba
              and vence <= current_date + 30
  loop
    perform sgc.notificar_modulo('rrhh', 'info', 'Una póliza vence pronto', 'Una póliza vence el ' || to_char(r.vence, 'DD/MM/YYYY') || '. Revísala en RRHH › Aseguramiento.', '/rrhh/aseguramiento');
    update sgc.personal_aseguramiento_solicitudes set aviso_vence_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function sgc.aseguramiento_avisar_vencimientos() from public, anon, authenticated;
grant execute on function sgc.aseguramiento_avisar_vencimientos() to service_role;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('sgc-aseguramiento-vencimientos') where exists (select 1 from cron.job where jobname = 'sgc-aseguramiento-vencimientos');
    perform cron.schedule('sgc-aseguramiento-vencimientos', '0 11 * * *', 'select sgc.aseguramiento_avisar_vencimientos()');
  end if;
end $$;

-- ── 9) Permiso: el rol abogado (legal) también opera Aseguramiento. admin/rrhh lo reciben por el módulo padre. ──
update sgc.roles set permisos = coalesce(permisos, '{}'::jsonb) || '{"rrhh.aseguramiento":"operar"}'::jsonb
 where codigo = 'abogado' and coalesce(permisos->>'rrhh.aseguramiento', '') <> 'operar';

notify pgrst, 'reload schema';
commit;
