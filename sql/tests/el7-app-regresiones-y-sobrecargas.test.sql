-- EL6: las 7 funciones que llama la APP tienen UNA sola versión y siguen aceptando el juego de parámetros VIEJO.
-- Solo lectura (pg_proc). Falla con RAISE si algo no cuadra. Correr después de aplicar 2026-12-21-el6-…sql.
do $$
declare
  r record; n int; req int; src text;
begin
  for r in
    select * from (values
      ('chofer_registrar_compra_ferreteria', 3, 11),
      ('chofer_registrar_devolucion',        9, 13),
      ('crear_bitacora_app',                 4, 41),
      ('crear_conduce_simple',               8, 15),
      ('notificar_modulo',                   5,  7),
      ('registrar_entrada_app',              4,  8),
      ('registrar_salida_app',               5,  9)
    ) v(nombre, requeridos_viejos, total_nuevo)
  loop
    select count(*) into n from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre;
    if n <> 1 then raise exception 'EL6 test: % tiene % versiones (debe ser 1)', r.nombre, n; end if;

    select pronargs - pronargdefaults into req
      from pg_proc where pronamespace = 'sgc'::regnamespace and proname = r.nombre and pronargs = r.total_nuevo;
    if req is null then raise exception 'EL6 test: % no tiene la versión de % argumentos', r.nombre, r.total_nuevo; end if;
    if req > r.requeridos_viejos then
      raise exception 'EL6 test: % exige % args; el juego viejo traía % → una llamada vieja ya no resolvería', r.nombre, req, r.requeridos_viejos;
    end if;
  end loop;

  -- Regresiones recuperadas
  select prosrc into src from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'crear_bitacora_app';
  if src !~ 'es_aproximada' then raise exception 'EL6 test: crear_bitacora_app no guarda es_aproximada (AW1)'; end if;
  select prosrc into src from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'registrar_salida_app';
  if src !~ 'unidad_capturada' or src !~ 'factor_aplicado' then raise exception 'EL6 test: registrar_salida_app no guarda la traza BM5'; end if;

  -- La de 15 args ya no delega en una de 14 que no existe
  select prosrc into src from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'crear_conduce_simple';
  if src ~ 'sgc\.crear_conduce_simple\s*\(' then raise exception 'EL6 test: crear_conduce_simple se llama a sí misma'; end if;

  -- crear_conduce_devolucion_suplidor la llama con 14 posicionales: debe seguir existiendo y resolver (14 requeridos+defaults ≤ 15)
  if not exists (select 1 from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'crear_conduce_devolucion_suplidor') then
    raise exception 'EL6 test: falta crear_conduce_devolucion_suplidor';
  end if;
end $$;
