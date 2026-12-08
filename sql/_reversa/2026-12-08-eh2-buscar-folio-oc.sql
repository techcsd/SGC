-- Reversa de EH2: restaura buscar_folio a la versión BQ10 (solo requisiciones).
create or replace function sgc.buscar_folio(p_folio text)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc','pg_temp'
as $function$
declare v_num bigint;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('inventario') or sgc.tiene_modulo('compras')) then
    raise exception 'Requiere el módulo inventario o compras' using errcode = '42501';
  end if;
  v_num := nullif(regexp_replace(coalesce(p_folio,''), '\D', '', 'g'), '')::bigint;
  if v_num is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'tipo', 'requisicion',
      'id', s.id,
      'codigo', 'REQ-' || lpad(s.folio::text, 6, '0'),
      'estado', s.estado,
      'obra', p.nombre,
      'ruta', '/inventario/requisiciones?req=' || s.id::text
    ))
    from sgc.solicitudes_material s
    left join sgc.proyectos p on p.id = s.proyecto_id
    where s.folio = v_num
  ), '[]'::jsonb);
end;
$function$;
grant execute on function sgc.buscar_folio(text) to authenticated;
