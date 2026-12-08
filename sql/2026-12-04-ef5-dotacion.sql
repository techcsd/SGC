-- EF5 (R5 de Corianny) — «registro de toda la dotación que se le entrega a cada empleado».
-- Extiende sgc.empleado_asignaciones (AF33) — NO se duplica: se añaden cantidad, talla y acta_id; se crea la entrega
-- (acta) como cabecera de varios renglones, con RLS igual que las asignaciones, y una RPC que registra todo atómico.
-- Aditiva e idempotente. Reversa: sql/_reversa/2026-12-04-ef5-dotacion.sql
alter table sgc.empleado_asignaciones add column if not exists cantidad int not null default 1;
alter table sgc.empleado_asignaciones add column if not exists talla text;
alter table sgc.empleado_asignaciones add column if not exists acta_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'empleado_asignaciones_cantidad_ck') then
    alter table sgc.empleado_asignaciones add constraint empleado_asignaciones_cantidad_ck check (cantidad > 0);
  end if;
end $$;

create table if not exists sgc.dotacion_actas (
  id                  uuid primary key default gen_random_uuid(),
  empleado_id         uuid not null references sgc.empleados(id) on delete cascade,
  fecha               date not null default current_date,
  entregado_por       uuid references sgc.usuarios(id),
  recibido_por_nombre text,                 -- quien firma la recepción (normalmente el propio empleado)
  notas               text,
  archivo_firmado     text,                 -- ruta en el bucket sgc-rrhh (escaneo del acta firmada), opcional
  es_prueba           boolean not null default false,
  es_prueba_origen    text not null default 'manual',
  created_at          timestamptz not null default now()
);
create index if not exists idx_dotacion_actas_empleado on sgc.dotacion_actas (empleado_id, fecha desc);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'empleado_asignaciones_acta_fk') then
    alter table sgc.empleado_asignaciones add constraint empleado_asignaciones_acta_fk
      foreign key (acta_id) references sgc.dotacion_actas(id) on delete set null;
  end if;
end $$;
create index if not exists idx_emp_asig_acta on sgc.empleado_asignaciones (acta_id) where acta_id is not null;

alter table sgc.dotacion_actas enable row level security;
drop policy if exists "dotacion_actas: read" on sgc.dotacion_actas;
create policy "dotacion_actas: read" on sgc.dotacion_actas
  for select to authenticated
  using (
    sgc.is_admin() or sgc.puede_ver_submodulo('rrhh.dotacion')
    or exists (select 1 from sgc.empleados e where e.id = empleado_id and e.usuario_id = (select auth.uid()))
  );
drop policy if exists "es_prueba: oculta a no-admin" on sgc.dotacion_actas;
create policy "es_prueba: oculta a no-admin" on sgc.dotacion_actas
  as restrictive for select to authenticated
  using (not es_prueba or sgc.is_admin());
grant select on sgc.dotacion_actas to authenticated;
grant all on sgc.dotacion_actas to service_role;
-- Escritura solo vía RPC SECURITY DEFINER (abajo).

-- Registrar una entrega: acta + varios renglones en UNA transacción (+ evento por renglón).
-- p_items = [{ item_nombre, item_tipo?, item_id?, categoria?, cantidad?, talla?, notas? }]
create or replace function sgc.dotacion_registrar_entrega(
  p_empleado_id uuid,
  p_items jsonb,
  p_notas text default null,
  p_recibido_por text default null,
  p_fecha date default current_date
) returns uuid
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_acta uuid; v_es_prueba boolean := false; v_item jsonb; v_asig uuid; v_cant int; v_nombre text; v_tipo text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if not (sgc.is_admin() or sgc.puede_operar_submodulo('rrhh.dotacion')) then
    raise exception 'Sin permiso para registrar entregas de dotación.';
  end if;
  select coalesce(es_prueba, false) into v_es_prueba from sgc.empleados where id = p_empleado_id;
  if not found then raise exception 'Empleado no encontrado.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un artículo a la entrega.';
  end if;

  insert into sgc.dotacion_actas (empleado_id, fecha, entregado_por, recibido_por_nombre, notas, es_prueba, es_prueba_origen)
  values (p_empleado_id, coalesce(p_fecha, current_date), v_uid, nullif(btrim(coalesce(p_recibido_por, '')), ''),
          nullif(btrim(coalesce(p_notas, '')), ''), coalesce(v_es_prueba, false),
          case when coalesce(v_es_prueba, false) then 'heredado' else 'manual' end)
  returning id into v_acta;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_nombre := btrim(coalesce(v_item->>'item_nombre', ''));
    if v_nombre = '' then raise exception 'Cada artículo necesita un nombre.'; end if;
    v_cant := coalesce(nullif(v_item->>'cantidad', '')::int, 1);
    if v_cant <= 0 then raise exception 'La cantidad de «%» debe ser mayor que cero.', v_nombre; end if;
    v_tipo := coalesce(nullif(v_item->>'item_tipo', ''), 'libre');
    if v_tipo not in ('activo_fijo', 'articulo', 'libre') then raise exception 'Tipo de artículo inválido.'; end if;
    insert into sgc.empleado_asignaciones (empleado_id, item_tipo, item_id, item_nombre, categoria, cantidad, talla, acta_id,
                                           estado, asignado_por, asignado_en, es_prueba, es_prueba_origen)
    values (p_empleado_id, v_tipo, nullif(v_item->>'item_id', '')::uuid, v_nombre, nullif(v_item->>'categoria', ''), v_cant,
            nullif(btrim(coalesce(v_item->>'talla', '')), ''), v_acta, 'asignado', v_uid,
            coalesce(p_fecha, current_date)::timestamptz, coalesce(v_es_prueba, false),
            case when coalesce(v_es_prueba, false) then 'heredado' else 'manual' end)
    returning id into v_asig;
    insert into sgc.empleado_asignacion_eventos (asignacion_id, estado, nota, por)
    values (v_asig, 'asignado', nullif(v_item->>'notas', ''), v_uid);
  end loop;
  return v_acta;
end;
$function$;
revoke all on function sgc.dotacion_registrar_entrega(uuid, jsonb, text, text, date) from public, anon;
grant execute on function sgc.dotacion_registrar_entrega(uuid, jsonb, text, text, date) to authenticated, service_role;

-- Adjunta (o reemplaza) el escaneo del acta firmada.
create or replace function sgc.dotacion_acta_adjuntar(p_acta_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not (sgc.is_admin() or sgc.puede_operar_submodulo('rrhh.dotacion')) then
    raise exception 'Sin permiso para adjuntar el acta.';
  end if;
  update sgc.dotacion_actas set archivo_firmado = nullif(btrim(coalesce(p_path, '')), '') where id = p_acta_id;
  if not found then raise exception 'Acta no encontrada.'; end if;
end;
$function$;
revoke all on function sgc.dotacion_acta_adjuntar(uuid, text) from public, anon;
grant execute on function sgc.dotacion_acta_adjuntar(uuid, text) to authenticated, service_role;
