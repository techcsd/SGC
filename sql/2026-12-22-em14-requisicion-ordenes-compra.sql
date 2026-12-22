-- EM14 (N14): vincular una orden de compra de Odoo (P01098…) a una requisición, y cerrarla, desde la web y el conector.
-- Hallazgo: NO existía ese vínculo (la respuesta «vincúlalas desde ahí» a Raykler era falsa). Aditiva.
-- No se vinculan las requisiciones de Raykler por script: las vincula él con la pantalla o el conector.

create table if not exists sgc.requisicion_ordenes_compra (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references sgc.solicitudes_material(id) on delete cascade,
  po_name text not null check (po_name ~ '^[A-Za-z0-9._/-]{2,40}$'),
  orden_compra_id uuid references sgc.ordenes_compra(id) on delete set null,
  nota text,
  vinculado_por uuid references sgc.usuarios(id),
  created_at timestamptz not null default now(),
  unique (solicitud_id, po_name)
);
create index if not exists requisicion_oc_po_idx on sgc.requisicion_ordenes_compra (upper(po_name));

alter table sgc.requisicion_ordenes_compra enable row level security;
drop policy if exists "req_oc: ver" on sgc.requisicion_ordenes_compra;
create policy "req_oc: ver" on sgc.requisicion_ordenes_compra for select to authenticated
  using (sgc.puede_gestionar_requisicion(solicitud_id));
revoke all on sgc.requisicion_ordenes_compra from anon, authenticated;
grant select on sgc.requisicion_ordenes_compra to authenticated;
grant all on sgc.requisicion_ordenes_compra to service_role;

-- «REQ-000195», «req-195», «195» o el uuid → id de la requisición.
create or replace function sgc._requisicion_id_de(p text)
returns uuid language sql stable security definer set search_path = sgc, pg_temp as $$
  select case
    when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid
    else (select s.id from sgc.solicitudes_material s
           where nullif(regexp_replace(coalesce(p,''), '\D', '', 'g'), '') is not null
             and s.folio = regexp_replace(p, '\D', '', 'g')::bigint
           limit 1)
  end
$$;
revoke all on function sgc._requisicion_id_de(text) from public, anon;
grant execute on function sgc._requisicion_id_de(text) to authenticated, service_role;

create or replace function sgc.requisicion_vincular_oc(p_ref text, p_po_names text[], p_nota text default null)
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid := sgc._requisicion_id_de(p_ref); n text; v_ok text[] := '{}'; v_oc uuid;
begin
  if v_id is null then raise exception 'Requisición no encontrada: %.', p_ref using errcode = 'P0002'; end if;
  if not sgc.puede_gestionar_requisicion(v_id) then
    raise exception 'No tienes permiso para vincular órdenes a esta requisición.' using errcode = '42501'; end if;
  if p_po_names is null or cardinality(p_po_names) = 0 then
    raise exception 'Indica al menos una orden de compra (ej. P01098).' using errcode = '22023'; end if;
  foreach n in array p_po_names loop
    n := upper(trim(n));
    if n !~ '^[A-Z0-9._/-]{2,40}$' then raise exception 'Número de orden no válido: %.', n using errcode = '22023'; end if;
    select id into v_oc from sgc.ordenes_compra where upper(numero) = n limit 1;
    insert into sgc.requisicion_ordenes_compra (solicitud_id, po_name, orden_compra_id, nota, vinculado_por)
    values (v_id, n, v_oc, p_nota, auth.uid()) on conflict (solicitud_id, po_name) do nothing;
    v_ok := v_ok || n;
  end loop;
  return jsonb_build_object('requisicion', p_ref, 'ordenes', to_jsonb(v_ok));
end $$;

create or replace function sgc.requisicion_desvincular_oc(p_ref text, p_po_name text)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid := sgc._requisicion_id_de(p_ref);
begin
  if v_id is null then raise exception 'Requisición no encontrada.' using errcode = 'P0002'; end if;
  if not sgc.puede_gestionar_requisicion(v_id) then raise exception 'No tienes permiso.' using errcode = '42501'; end if;
  delete from sgc.requisicion_ordenes_compra where solicitud_id = v_id and upper(po_name) = upper(trim(p_po_name));
end $$;

create or replace function sgc.requisicion_ordenes_de(p_ref text)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v_id uuid := sgc._requisicion_id_de(p_ref);
begin
  if v_id is null then raise exception 'Requisición no encontrada.' using errcode = 'P0002'; end if;
  if not sgc.puede_gestionar_requisicion(v_id) then raise exception 'No tienes permiso.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'requisicion', (select 'REQ-' || lpad(folio::text, 6, '0') from sgc.solicitudes_material where id = v_id),
    'estado', (select estado from sgc.solicitudes_material where id = v_id),
    'ordenes', coalesce((select jsonb_agg(jsonb_build_object('orden', o.po_name, 'vinculada_en', o.created_at, 'nota', o.nota,
                  'en_sgc', o.orden_compra_id is not null) order by o.created_at)
                from sgc.requisicion_ordenes_compra o where o.solicitud_id = v_id), '[]'::jsonb));
end $$;

-- Cerrar por folio (la herramienta del conector no conoce el uuid). Reusa requisicion_cerrar (mismo permiso, misma regla).
create or replace function sgc.requisicion_cerrar_ref(p_ref text, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid := sgc._requisicion_id_de(p_ref);
begin
  if v_id is null then raise exception 'Requisición no encontrada: %.', p_ref using errcode = 'P0002'; end if;
  perform sgc.requisicion_cerrar(v_id);
  return jsonb_build_object('requisicion', p_ref, 'estado', (select estado from sgc.solicitudes_material where id = v_id), 'motivo', p_motivo);
end $$;

do $$
declare f text;
begin
  for f in select unnest(array['sgc.requisicion_vincular_oc(text,text[],text)','sgc.requisicion_desvincular_oc(text,text)',
                               'sgc.requisicion_ordenes_de(text)','sgc.requisicion_cerrar_ref(text,text)'])
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- El usuario externo de alquiler no ve nada de esto (aislamiento EM10b).
select sgc.alquiler_cerrar_tabla('requisicion_ordenes_compra') where to_regprocedure('sgc.alquiler_cerrar_tabla(text)') is not null;
