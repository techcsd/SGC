-- EI3 (14-dic-2026) — Pase de lista con carnet: el ingeniero escanea el QR del carnet y el sistema dice si la persona
-- es de SU obra, la marca presente en el «Levantamiento de hoy» (mismo levantamiento, origen 'carnet') o deja rastro
-- cuando la persona no coincide con la foto. La página pública /verificar NO cambia (datos mínimos).
-- Aditiva e idempotente. Reversa: sql/_reversa/2026-12-14-ei3-pase-lista-carnet.reversa.sql
--   node scripts/apply-migration.mjs sql/2026-12-14-ei3-pase-lista-carnet.sql --env dev

-- 1) El levantamiento acepta el origen 'carnet'.
alter table sgc.personal_obra_levantamiento_lineas drop constraint if exists personal_obra_levantamiento_lineas_origen_check;
alter table sgc.personal_obra_levantamiento_lineas
  add constraint personal_obra_levantamiento_lineas_origen_check check (origen in ('registro', 'marcado', 'carnet'));

-- 2) Eventos del pase de lista (rastro de «no es la persona de la foto»).
create table if not exists sgc.personal_obra_pase_lista_eventos (
  id          uuid primary key default gen_random_uuid(),
  personal_id uuid not null references sgc.personal_obra(id) on delete cascade,
  proyecto_id uuid not null references sgc.proyectos(id),
  tipo        text not null check (tipo in ('no_coincide')),
  nota        text,
  creado_por  uuid references sgc.usuarios(id),
  creado_at   timestamptz not null default now()
);
create index if not exists idx_pol_pase_eventos_personal on sgc.personal_obra_pase_lista_eventos (personal_id, creado_at desc);
alter table sgc.personal_obra_pase_lista_eventos enable row level security;
drop policy if exists pol_pase_eventos_ver on sgc.personal_obra_pase_lista_eventos;
create policy pol_pase_eventos_ver on sgc.personal_obra_pase_lista_eventos for select to authenticated
  using (sgc.puede_ver_personal_obra(proyecto_id));
grant select on sgc.personal_obra_pase_lista_eventos to authenticated;
grant all on sgc.personal_obra_pase_lista_eventos to service_role;

-- 3) Verificar un carnet (texto del QR: URL /verificar/<carnet> o el número suelto) contra una obra.
create or replace function sgc.personal_obra_verificar_carnet(p_texto text, p_proyecto_id uuid)
returns jsonb
language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
  v_num text; p sgc.personal_obra%rowtype; v_res text; v_ve_ficha boolean; v_veto sgc.personal_obra_vetos%rowtype;
  v_marca_at timestamptz; v_marca_por text; v_fp text; v_fd text;
begin
  if not sgc.puede_ver_personal_obra(p_proyecto_id) then
    raise exception 'No tienes acceso al personal de esta obra.' using errcode = '42501';
  end if;
  -- número del carnet: último segmento de la URL (sin query/hash) o el texto tal cual
  v_num := upper(btrim(regexp_replace(regexp_replace(coalesce(p_texto, ''), '[?#].*$', ''), '^.*/', '')));
  if v_num = '' or length(v_num) > 40 then return jsonb_build_object('resultado', 'no_existe'); end if;

  select * into p from sgc.personal_obra where upper(carnet_numero) = v_num and eliminado_at is null limit 1;
  if not found then
    -- carnet reemitido: el número ya no es el vigente de esa persona
    if exists (select 1 from sgc.carnet_reimpresiones r join sgc.personal_obra x on x.id = r.personal_id
                where upper(r.carnet_numero) = v_num and upper(coalesce(x.carnet_numero, '')) <> v_num) then
      return jsonb_build_object('resultado', 'reemitido');
    end if;
    return jsonb_build_object('resultado', 'no_existe');
  end if;

  v_ve_ficha := sgc.puede_ver_personal_obra(p.proyecto_id);
  select * into v_veto from sgc.personal_obra_vetos v
   where v.estado = 'vigente'
     and (v.personal_obra_id = p.id
          or (v.doc_normalizado is not null and v.doc_normalizado = sgc.doc_normalizado(p.tipo_documento, p.documento_numero)
              and v.es_prueba = coalesce(p.es_prueba, false)))
   limit 1;

  select l.marcado_at, u.nombre into v_marca_at, v_marca_por
    from sgc.personal_obra_levantamientos lev
    join sgc.personal_obra_levantamiento_lineas l on l.levantamiento_id = lev.id and l.personal_id = p.id and l.presente
    left join sgc.usuarios u on u.id = l.marcado_por
   where lev.proyecto_id = p.proyecto_id and lev.fecha = v_hoy;

  v_res := case
    when v_veto.id is not null then 'vetado'
    when p.estado <> 'activo' or not coalesce(p.activo_en_obra, true) then 'inactivo'
    when p.proyecto_id <> p_proyecto_id then 'otra_obra'
    when v_marca_at is not null then 'ya_marcado'
    else 'misma_obra' end;

  if v_ve_ficha then
    select foto_path into v_fp from sgc.personal_obra_fotos where personal_id = p.id and tipo = 'persona';
    select foto_path into v_fd from sgc.personal_obra_fotos where personal_id = p.id and tipo = 'documento';
  end if;

  return jsonb_build_object(
    'resultado', v_res,
    'personal_id', p.id,
    'nombre', p.nombre,
    'apellido', p.apellido,
    'cargo', (select c.nombre from sgc.cargos c where c.id = p.cargo_id),
    'documento_numero', case when v_ve_ficha then p.documento_numero end,
    'carnet_numero', p.carnet_numero,
    'obra_real', jsonb_build_object('id', p.proyecto_id, 'nombre', (select pr.nombre from sgc.proyectos pr where pr.id = p.proyecto_id)),
    'foto_persona_path', v_fp,
    'foto_documento_path', v_fd,
    'aseguramiento_estado', case when v_ve_ficha then p.aseguramiento_estado end,
    'tiene_contrato', case when v_ve_ficha then exists (select 1 from sgc.personal_obra_firmas f where f.personal_id = p.id) end,
    -- el motivo del veto solo lo ve quien puede ver vetos
    'veto_categoria', case when v_res = 'vetado' and sgc.veto_puede_ver() then v_veto.categoria end,
    'marcado_por', case when v_res = 'ya_marcado' then v_marca_por end,
    'marcado_at', case when v_res = 'ya_marcado' then v_marca_at end
  );
end $function$;

revoke all on function sgc.personal_obra_verificar_carnet(text, uuid) from public, anon;
grant execute on function sgc.personal_obra_verificar_carnet(text, uuid) to authenticated, service_role;

-- 4) Marcar presente por carnet (solo si es de esta obra, activo y sin veto). Idempotente.
create or replace function sgc.personal_obra_pase_lista_marcar(p_personal_id uuid, p_proyecto_id uuid, p_origen text default 'carnet')
returns jsonb
language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
  p sgc.personal_obra%rowtype; v_lev uuid; v_cerrado timestamptz; v_ya boolean;
begin
  if not sgc.puede_gestionar_personal_obra(p_proyecto_id) then
    raise exception 'No puedes gestionar el personal de esta obra.' using errcode = '42501';
  end if;
  select * into p from sgc.personal_obra where id = p_personal_id and eliminado_at is null;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  if p.proyecto_id <> p_proyecto_id then raise exception 'La persona no es de esta obra.' using errcode = '22023'; end if;
  if p.estado <> 'activo' or not coalesce(p.activo_en_obra, true) then raise exception 'La persona no está activa en la obra.' using errcode = '22023'; end if;
  if exists (select 1 from sgc.personal_obra_vetos v where v.estado = 'vigente'
              and (v.personal_obra_id = p.id or (v.doc_normalizado is not null
                   and v.doc_normalizado = sgc.doc_normalizado(p.tipo_documento, p.documento_numero) and v.es_prueba = coalesce(p.es_prueba, false)))) then
    raise exception 'persona_vetada' using errcode = 'P0001';
  end if;

  insert into sgc.personal_obra_levantamientos (proyecto_id, fecha, registrado_por, es_prueba)
  values (p_proyecto_id, v_hoy, auth.uid(), coalesce(p.es_prueba, false))
  on conflict (proyecto_id, fecha) do update set proyecto_id = excluded.proyecto_id
  returning id, cerrado_at into v_lev, v_cerrado;

  select presente into v_ya from sgc.personal_obra_levantamiento_lineas where levantamiento_id = v_lev and personal_id = p.id;
  if coalesce(v_ya, false) then return jsonb_build_object('ok', true, 'ya_marcado', true); end if;
  if v_cerrado is not null then raise exception 'El levantamiento de hoy ya está cerrado.' using errcode = '22023'; end if;

  insert into sgc.personal_obra_levantamiento_lineas (levantamiento_id, personal_id, presente, origen, marcado_por)
  values (v_lev, p.id, true, case when p_origen in ('carnet', 'marcado') then p_origen else 'carnet' end, auth.uid())
  on conflict (levantamiento_id, personal_id)
    do update set presente = true, origen = excluded.origen, marcado_por = auth.uid(), marcado_at = now();
  return jsonb_build_object('ok', true, 'ya_marcado', false);
end $function$;
revoke all on function sgc.personal_obra_pase_lista_marcar(uuid, uuid, text) from public, anon;
grant execute on function sgc.personal_obra_pase_lista_marcar(uuid, uuid, text) to authenticated, service_role;

-- 5) «No es la persona de la foto»: deja evento y avisa a quien registró a la persona.
create or replace function sgc.personal_obra_pase_lista_no_coincide(p_personal_id uuid, p_proyecto_id uuid, p_nota text default null)
returns void
language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare p sgc.personal_obra%rowtype;
begin
  if not sgc.puede_ver_personal_obra(p_proyecto_id) then
    raise exception 'No tienes acceso al personal de esta obra.' using errcode = '42501';
  end if;
  select * into p from sgc.personal_obra where id = p_personal_id and eliminado_at is null;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  insert into sgc.personal_obra_pase_lista_eventos (personal_id, proyecto_id, tipo, nota, creado_por)
  values (p.id, p_proyecto_id, 'no_coincide', nullif(left(btrim(coalesce(p_nota, '')), 500), ''), auth.uid());
  if p.registrado_por is not null and p.registrado_por is distinct from auth.uid() then
    insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta)
    values (p.registrado_por, 'alerta', 'Pase de lista: no coincide con la foto',
            p.nombre || coalesce(' ' || p.apellido, '') || ': quien presentó el carnet no coincide con la foto del registro.',
            '/proyectos/personal/' || p.id);
  end if;
end $function$;
revoke all on function sgc.personal_obra_pase_lista_no_coincide(uuid, uuid, text) from public, anon;
grant execute on function sgc.personal_obra_pase_lista_no_coincide(uuid, uuid, text) to authenticated, service_role;
