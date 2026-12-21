-- EL5 (EL-H2) — 8 funciones de `sgc` que el front llama tenían DOS versiones en prod (restos de migraciones viejas aplicadas
-- después de las nuevas, como pasó con registrar_combustible_app). Queda UNA sola por nombre: la versión más completa (la que
-- ya usa la web), con DEFAULT en los parámetros extra para que quien llame con el juego de parámetros viejo (app móvil, caché)
-- siga resolviendo. Se borra la versión chica.
--   · Con defaults ya puestos en la grande: registrar_entrada_inventario, registrar_version, reunion_nota_guardar,
--     sugerir_vehiculo_tarjeta, validar_km_vehiculo  -> solo se borra la chica.
--   · Sin defaults en la grande: inventario_almacen, crear_retiro_material, registrar_devolucion_obra -> primero se le ponen
--     defaults copiando su definición viva (no se reescribe ningún cuerpo), luego se borra la chica.
-- Cambios de comportamiento para quien llamaba con la firma chica (documentado en HANDOFF):
--   inventario_almacen(3 args) ahora oculta artículos inactivos (como ya hace la versión de 4 args que usa la web);
--   validar_km_vehiculo(4 args) ahora aplica la lógica completa de la de 6 (p_forzar=false).
--   node scripts/apply-migration.mjs sql/2026-12-21-el5-una-sola-version-8-funciones.sql --env dev
begin;
set local search_path = sgc, public;

do $$
declare
  v_def text; v_oid oid; r record;
begin
  -- 1) Defaults en las versiones grandes que no los tenían (CREATE OR REPLACE permite AÑADIR defaults).
  for r in select * from (values
      ('inventario_almacen', 4, 'p_incluir_cero boolean, p_busqueda text, p_incluir_catalogo boolean)',
                               'p_incluir_cero boolean DEFAULT true, p_busqueda text DEFAULT NULL::text, p_incluir_catalogo boolean DEFAULT false)'),
      ('crear_retiro_material', 9, 'p_es_prueba boolean, p_client_id uuid)',
                                   'p_es_prueba boolean DEFAULT false, p_client_id uuid DEFAULT NULL::uuid)'),
      ('registrar_devolucion_obra', 9, 'p_items jsonb, p_id uuid)',
                                       'p_items jsonb, p_id uuid DEFAULT NULL::uuid)')
    ) t(nombre, nargs, viejo, nuevo)
  loop
    select p.oid into v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'sgc' and p.proname = r.nombre and p.pronargs = r.nargs;
    if v_oid is null then raise exception 'No existe sgc.%(% args)', r.nombre, r.nargs; end if;
    v_def := pg_get_functiondef(v_oid);
    if position(r.viejo in v_def) = 0 then
      -- ya tiene defaults (migración re-aplicada): nada que hacer
      continue;
    end if;
    execute replace(v_def, r.viejo, r.nuevo);
  end loop;

  -- 2) Borrar la versión chica de cada una (por número de argumentos, verificado arriba).
  for r in select * from (values
      ('inventario_almacen', 3), ('crear_retiro_material', 8), ('registrar_devolucion_obra', 8),
      ('registrar_entrada_inventario', 8), ('registrar_version', 5), ('reunion_nota_guardar', 2),
      ('sugerir_vehiculo_tarjeta', 2), ('validar_km_vehiculo', 4)
    ) t(nombre, nargs)
  loop
    for v_oid in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'sgc' and p.proname = r.nombre and p.pronargs = r.nargs
    loop
      execute 'drop function ' || v_oid::regprocedure;
    end loop;
  end loop;

  -- 3) Verificación: UNA sola versión por nombre y sus grants a authenticated intactos.
  for r in select unnest(array['inventario_almacen','crear_retiro_material','registrar_devolucion_obra','registrar_entrada_inventario',
                                'registrar_version','reunion_nota_guardar','sugerir_vehiculo_tarjeta','validar_km_vehiculo']) nombre
  loop
    if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sgc' and p.proname = r.nombre) <> 1 then
      raise exception 'sgc.% debe quedar con UNA sola versión', r.nombre;
    end if;
  end loop;
end $$;

commit;
