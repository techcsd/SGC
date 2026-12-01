-- EC (30-nov-2026, reporte de Manolo Durán desde su teléfono): al abrir REQ-000191 en Por despachar salía
-- «No pudimos cargar el contenido. Revisa la conexión…». No era la conexión: requisicion_detalle solo dejaba abrir el detalle
-- a quien ve todas las requisiciones o a su dueño, y 10 choferes (Manolo, Joan, Polin, Dallin, Félix…) ven la lista Por despachar
-- (puede_crear_conduce) pero recibían 42501 'No autorizado' al abrir una. Se alinea el acceso: puede abrir el detalle quien puede
-- despachar, solo si la requisición está por_despachar o parcial. Misma firma y mismo retorno; solo cambia la autorización.
-- ADITIVO (create or replace). Aplicar primero en dev (--env dev).
CREATE OR REPLACE FUNCTION sgc.requisicion_detalle(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_estado text;
  v_owner uuid;
  v jsonb;
begin
  select solicitante_id, estado into v_owner, v_estado from sgc.solicitudes_material where id = p_id;
  if v_owner is null then return null; end if;
  -- EC (30-nov): quien puede despachar (misma regla que requisiciones_por_despachar: puede_crear_conduce) abre el detalle de
  -- una requisición que YA está por despachar o parcial; antes los choferes veían la lista pero el detalle les daba 'No autorizado'.
  if not (sgc.puede_ver_todas_requisiciones() or v_owner = auth.uid()
          or (v_estado in ('por_despachar', 'parcial') and sgc.puede_crear_conduce())) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', s.id, 'estado', s.estado, 'urgencia', s.urgencia, 'notas', s.notas,
    'created_at', s.created_at, 'updated_at', s.updated_at, 'atendido_en', s.atendido_en,
    'proyecto_id', s.proyecto_id, 'proyecto_nombre', p.nombre,
    -- BO8 — fecha en que se necesita el material (nullable).
    'fecha_necesidad', s.fecha_necesidad,
    'solicitante_id', s.solicitante_id, 'solicitante_nombre', u.nombre,
    'atendido_por_nombre', ua.nombre,
    'salida_id', s.salida_id, 'solicitud_compra_id', s.solicitud_compra_id,
    -- BC4 — código citable + contexto etiquetado.
    'folio', s.folio,
    'solicitante_rol', (
      select coalesce(r.nombre, r.codigo)
      from sgc.usuarios_roles ur
      join sgc.roles r on r.id = ur.rol_id
      where ur.usuario_id = s.solicitante_id
      order by r.id
      limit 1
    ),
    -- BB10 — versión (sube en cada edición del autor).
    'version', coalesce(s.version, 1),
    -- BA6 — cierre / cancelación (motivo + quién + cuándo).
    'cancelada_motivo', s.cancelada_motivo,
    'cerrada_en', s.cerrada_en,
    'cerrada_por_nombre', uc.nombre,
    -- BF6 — motivo del rechazo (columna propia; para corregir y reenviar).
    'motivo_rechazo', s.motivo_rechazo,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'descripcion', coalesce(nullif(i.descripcion, ''), a.nombre),
        'cantidad', i.cantidad, 'unidad', i.unidad, 'talla', i.talla,
        'articulo_id', i.articulo_id, 'codigo', a.codigo
      ) order by coalesce(nullif(i.descripcion, ''), a.nombre))
      from sgc.solicitud_material_items i
      left join sgc.articulos a on a.id = i.articulo_id
      where i.solicitud_id = s.id
    ), '[]'::jsonb)
  ) into v
  from sgc.solicitudes_material s
  left join sgc.proyectos p on p.id = s.proyecto_id
  left join sgc.usuarios  u on u.id = s.solicitante_id
  left join sgc.usuarios  ua on ua.id = s.atendido_por
  left join sgc.usuarios  uc on uc.id = s.cerrada_por
  where s.id = p_id;

  return v;
end;
$function$;
grant execute on function sgc.requisicion_detalle(uuid) to authenticated;
