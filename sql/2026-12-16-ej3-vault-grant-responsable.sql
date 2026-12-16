-- EJ3 (ronda 16-dic-2026) — Vault no abre: `dh4` agregó `responsable_id` pero la tabla usa permisos por
-- COLUMNA (cz4): sin grant de esa columna, el select del cliente da "permission denied for table boveda_entradas".
-- + Registro de accesos: RPC paginada con nombres, y contadores. Solo admin (is_admin()).
begin;

grant select (responsable_id) on sgc.boveda_entradas to authenticated;

-- ── Registro de accesos (lista paginada con nombre de persona y de entrada) ──────────────────────
create or replace function sgc.boveda_accesos_listar(
  p_desde timestamptz default null, p_hasta timestamptz default null,
  p_accion text default null, p_usuario uuid default null, p_entrada uuid default null,
  p_buscar text default null, p_limit int default 50, p_offset int default 0
) returns table (
  id uuid, created_at timestamptz, accion text, detalle text, ip text, user_agent text,
  usuario_id uuid, usuario_nombre text, entrada_id uuid, entrada_nombre text, entrada_eliminada boolean, total bigint
)
language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v_busq text := nullif(btrim(coalesce(p_buscar, '')), '');
begin
  if not sgc.is_admin() then raise exception 'Solo administración puede ver el registro de accesos.' using errcode = '42501'; end if;
  return query
  with base as (
    select a.*, u.nombre::text as u_nombre, e.nombre::text as e_nombre, (a.entrada_id is not null and e.id is null) as e_borrada
      from sgc.boveda_accesos a
      left join sgc.usuarios u on u.id = a.usuario_id
      left join sgc.boveda_entradas e on e.id = a.entrada_id
     where (p_desde is null or a.created_at >= p_desde)
       and (p_hasta is null or a.created_at < p_hasta)
       and (p_accion is null or a.accion = p_accion)
       and (p_usuario is null or a.usuario_id = p_usuario)
       and (p_entrada is null or a.entrada_id = p_entrada)
  ), filtrada as (
    select * from base b
     where v_busq is null
        or b.u_nombre ilike '%' || v_busq || '%' or b.e_nombre ilike '%' || v_busq || '%'
        or b.accion ilike '%' || v_busq || '%' or b.ip ilike '%' || v_busq || '%' or b.detalle ilike '%' || v_busq || '%'
  )
  select f.id, f.created_at, f.accion::text, f.detalle::text, f.ip::text, f.user_agent::text, f.usuario_id,
         coalesce(f.u_nombre, 'Usuario desconocido')::text,
         f.entrada_id, (case when f.entrada_id is null then null when f.e_borrada then 'Entrada eliminada' else f.e_nombre end)::text,
         coalesce(f.e_borrada, false), count(*) over ()
    from filtrada f
   order by f.created_at desc
   limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0);
end $$;
revoke all on function sgc.boveda_accesos_listar(timestamptz, timestamptz, text, uuid, uuid, text, int, int) from public, anon;
grant execute on function sgc.boveda_accesos_listar(timestamptz, timestamptz, text, uuid, uuid, text, int, int) to authenticated;

-- ── Contadores (últimos 7 días) ──────────────────────────────────────────────────────────────────
create or replace function sgc.boveda_accesos_contadores()
returns table (aperturas_7d bigint, reveladas_7d bigint, fallos_7d bigint, bloqueos_7d bigint)
language plpgsql stable security definer set search_path = sgc, pg_temp as $$
begin
  if not sgc.is_admin() then raise exception 'Solo administración puede ver el registro de accesos.' using errcode = '42501'; end if;
  return query
  select count(*) filter (where accion = 'abrir_sesion'),
         count(*) filter (where accion in ('revelar','copiar','mostrar_semilla','codigo_2fa')),
         count(*) filter (where accion = 'fallo_reautenticacion'),
         count(*) filter (where accion = 'bloqueo')
    from sgc.boveda_accesos where created_at >= now() - interval '7 days';
end $$;
revoke all on function sgc.boveda_accesos_contadores() from public, anon;
grant execute on function sgc.boveda_accesos_contadores() to authenticated;

notify pgrst, 'reload schema';
commit;
