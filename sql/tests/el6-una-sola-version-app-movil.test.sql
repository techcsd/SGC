-- EL6: las 5 funciones de la app tienen UNA versión y aceptan (por defaults) el juego de parámetros viejo; las 2 sobrecargas
-- intencionales (crear_conduce_simple, notificar_modulo) NO son ambiguas. Solo lectura. Falla con RAISE EXCEPTION 'FALLO: ...'.
do $$
declare r record; n int; v record;
begin
  for r in select * from (values
      ('chofer_registrar_compra_ferreteria', 3), ('chofer_registrar_devolucion', 9), ('crear_bitacora_app', 4),
      ('registrar_entrada_app', 4), ('registrar_salida_app', 5)
    ) t(nombre, max_requeridos)
  loop
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'sgc' and p.proname = r.nombre;
    if n <> 1 then raise exception 'FALLO: sgc.% tiene % versiones (debe ser 1)', r.nombre, n; end if;
    select p.pronargs, p.pronargdefaults into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'sgc' and p.proname = r.nombre;
    if v.pronargs - v.pronargdefaults > r.max_requeridos then
      raise exception 'FALLO: sgc.% exige % parámetros sin default (máx. esperado %)', r.nombre, v.pronargs - v.pronargdefaults, r.max_requeridos;
    end if;
  end loop;

  -- sobrecargas intencionales: la grande NO puede resolver llamadas de la chica (sin defaults que la hagan coincidir)
  for r in select * from (values ('crear_conduce_simple'), ('notificar_modulo')) t(nombre) loop
    if exists (select 1 from pg_proc a join pg_proc b on b.proname = a.proname and b.pronamespace = a.pronamespace and b.pronargs > a.pronargs
                 join pg_namespace s on s.oid = a.pronamespace
                where s.nspname = 'sgc' and a.proname = r.nombre and b.pronargs - b.pronargdefaults <= a.pronargs) then
      raise exception 'FALLO: sgc.% tiene una sobrecarga AMBIGUA', r.nombre;
    end if;
  end loop;
end $$;
