-- EG1 — quien opera Proveedores de tecnología también puede agregar el municipio/sector que falte en el
-- catálogo RD (el catálogo base es chico: 10 municipios). Mismo cuerpo que AU4 + un permiso más.
create or replace function sgc.agregar_municipio(p_provincia_id int, p_nombre text)
returns int language plpgsql security definer set search_path = sgc, public, pg_temp as $function$
declare v_id int;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('proyectos') or sgc.puede_operar_submodulo('tecnologia.proveedores')) then
    raise exception 'No tienes permiso para agregar municipios.' using errcode = '42501';
  end if;
  if coalesce(trim(p_nombre),'') = '' then raise exception 'El municipio no puede estar vacío.'; end if;
  insert into sgc.municipios (provincia_id, nombre) values (p_provincia_id, btrim(p_nombre))
  on conflict (provincia_id, nombre) do update set activo = true
  returning id into v_id;
  return v_id;
end; $function$;
grant execute on function sgc.agregar_municipio(int, text) to authenticated, service_role;

create or replace function sgc.agregar_sector(p_municipio_id int, p_nombre text)
returns int language plpgsql security definer set search_path = sgc, public, pg_temp as $function$
declare v_id int;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('proyectos') or sgc.puede_operar_submodulo('tecnologia.proveedores')) then
    raise exception 'No tienes permiso para agregar sectores.' using errcode = '42501';
  end if;
  if coalesce(trim(p_nombre),'') = '' then raise exception 'El sector no puede estar vacío.'; end if;
  insert into sgc.sectores (municipio_id, nombre, created_by) values (p_municipio_id, btrim(p_nombre), auth.uid())
  on conflict (municipio_id, nombre) do update set activo = true
  returning id into v_id;
  return v_id;
end; $function$;
grant execute on function sgc.agregar_sector(int, text) to authenticated, service_role;
