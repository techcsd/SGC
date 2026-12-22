-- EL5: las 8 funciones tienen UNA sola versión y cada una acepta (por defaults) el juego de parámetros VIEJO.
-- Solo lectura (pg_proc). Falla con RAISE EXCEPTION 'FALLO: ...'.
do $$
declare r record; n int; v record;
begin
  for r in select * from (values
      ('inventario_almacen', 1), ('crear_retiro_material', 7), ('registrar_devolucion_obra', 8),
      ('registrar_entrada_inventario', 8), ('registrar_version', 2), ('reunion_nota_guardar', 2),
      ('sugerir_vehiculo_tarjeta', 1), ('validar_km_vehiculo', 3)
    ) t(nombre, requeridos_minimos)
  loop
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'sgc' and p.proname = r.nombre;
    if n <> 1 then raise exception 'FALLO: sgc.% tiene % versiones (debe ser 1)', r.nombre, n; end if;
    select p.pronargs, p.pronargdefaults into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'sgc' and p.proname = r.nombre;
    -- los parámetros SIN default deben ser a lo sumo los que la firma vieja ya exigía
    if v.pronargs - v.pronargdefaults > r.requeridos_minimos then
      raise exception 'FALLO: sgc.% exige % parámetros sin default (la firma vieja exigía %): quien llame con lo viejo no resolvería',
        r.nombre, v.pronargs - v.pronargdefaults, r.requeridos_minimos;
    end if;
    if not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                    where s.nspname = 'sgc' and p.proname = r.nombre and has_function_privilege('authenticated', p.oid, 'EXECUTE')) then
      raise exception 'FALLO: authenticated no puede ejecutar sgc.%', r.nombre;
    end if;
  end loop;
end $$;
