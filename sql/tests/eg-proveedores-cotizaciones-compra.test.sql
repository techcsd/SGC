-- Pruebas EG1/EG2/EG3/EG5/EG6 (corren en DEV dentro de una transaccion que SIEMPRE termina en rollback).
-- Uso: node scripts/... (mismo runner que ef3/ef4) -f sql/tests/eg-proveedores-cotizaciones-compra.test.sql
-- Cualquier fallo levanta excepcion 'FALLO: ...'.
begin;
do $t$
declare
  v_admin uuid;
  v_otro uuid;
  v_prov uuid;
  v_cot uuid;
  v_cot2 uuid;
  v_compra uuid;
  v_n int;
  v_txt text;
begin
  select u.id into v_admin from sgc.usuarios u
   where exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where ur.usuario_id = u.id and r.codigo = 'admin') and u.activo limit 1;
  select u.id into v_otro from sgc.usuarios u
   where u.activo and not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where ur.usuario_id = u.id and r.codigo = 'admin')
     and not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where ur.usuario_id = u.id and 'tecnologia' = any(r.modulos))
   limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- EG6) alta de proveedor con teléfono, ubicación por ids y contacto principal en una transacción
  v_prov := sgc.tec_proveedor_crear(
    jsonb_build_object('nombre', 'ZZ Proveedor EG', 'telefono', '809-555-0100', 'municipio_id', (select id from sgc.municipios order by id limit 1)),
    'Juan Pérez', '809-555-0101');
  select ciudad into v_txt from sgc.tec_proveedores where id = v_prov;
  if v_txt is null or position(',' in v_txt) = 0 then raise exception 'FALLO EG1: ciudad no se derivó de los ids (%)', v_txt; end if;
  select count(*) into v_n from sgc.tec_proveedor_contactos where proveedor_id = v_prov and principal;
  if v_n <> 1 then raise exception 'FALLO EG6: falta el contacto principal'; end if;
  -- el buscador devuelve el teléfono del contacto principal
  select contacto_telefono into v_txt from sgc.buscar_tec_proveedores('ZZ Proveedor EG') limit 1;
  if v_txt <> '809-555-0101' then raise exception 'FALLO EG6: buscador sin teléfono (%)', v_txt; end if;

  -- EG3) cotización con proveedor en texto se empareja sola; con id explícito también
  v_cot := sgc.cotizacion_crear('ZZ cot 1', 'zz proveedor eg srl', '2026-10-20', 'DOP', 100000, 18000, 118000,
    null, null, '{"articulos":[]}'::jsonb, null, null, null, 'Texto leído', 'COT-9', '15 días', 'Pago 50%');
  if (select proveedor_id from sgc.tec_cotizaciones where id = v_cot) is distinct from v_prov then
    raise exception 'FALLO EG3: no se emparejó por nombre normalizado'; end if;
  if (select detalle_texto from sgc.tec_cotizaciones where id = v_cot) <> 'Texto leído' then
    raise exception 'FALLO EG2: detalle_texto no se guardó'; end if;
  -- actualizar sin pasar los campos nuevos conserva el texto leído y el vínculo (compat. con la app vieja)
  perform sgc.cotizacion_actualizar(v_cot, 'ZZ cot 1b', 'zz proveedor eg srl', '2026-10-20', 'DOP', 100000, 18000, 118000, null);
  if (select detalle_texto from sgc.tec_cotizaciones where id = v_cot) <> 'Texto leído'
     or (select proveedor_id from sgc.tec_cotizaciones where id = v_cot) is distinct from v_prov then
    raise exception 'FALLO EG2/EG3: cotizacion_actualizar pisó datos que no recibió'; end if;
  -- proveedor sin coincidencia queda sin vincular (no inventa)
  v_cot2 := sgc.cotizacion_crear('ZZ cot 2', 'Proveedor Inexistente XYZ');
  if (select proveedor_id from sgc.tec_cotizaciones where id = v_cot2) is not null then
    raise exception 'FALLO EG3: vinculó un proveedor que no existe'; end if;

  -- EG5) compra ya hecha: equipos solo para renglones de equipo, sin evento de Odoo, estado comprada
  v_compra := sgc.compra_tec_registrar_realizada(v_cot, null, '2026-10-20',
    '[{"descripcion":"AP U6","cantidad":3,"unidad":"ud","precio_unitario":20000,"es_equipo":true,"tipo":"router"},
      {"descripcion":"Instalación","cantidad":1,"precio_unitario":40000,"es_equipo":false}]'::jsonb);
  if (select estado from sgc.solicitudes_compra where id = v_compra) <> 'comprada'
     or not (select registro_posterior from sgc.solicitudes_compra where id = v_compra) then
    raise exception 'FALLO EG5: estado/marca incorrectos'; end if;
  select count(*) into v_n from sgc.tec_equipos where origen_solicitud_compra_id = v_compra;
  if v_n <> 3 then raise exception 'FALLO EG5: se esperaban 3 equipos (los servicios no crean equipo), hay %', v_n; end if;
  if (select estado from sgc.tec_cotizaciones where id = v_cot) <> 'usada' then raise exception 'FALLO EG5: la cotización no quedó usada'; end if;
  -- idempotencia
  begin
    perform sgc.compra_tec_registrar_realizada(v_cot, null, null, '[{"descripcion":"X","cantidad":1}]'::jsonb);
    raise exception 'FALLO EG5: permitió registrar la misma cotización dos veces';
  exception when unique_violation then null; end;

  -- permisos: sin tecnología → 42501
  perform set_config('request.jwt.claims', json_build_object('sub', v_otro, 'role', 'authenticated')::text, true);
  begin
    perform sgc.compra_tec_registrar_realizada(v_cot2, null, null, '[{"descripcion":"X","cantidad":1}]'::jsonb);
    raise exception 'FALLO EG5: un usuario sin Tecnología pudo registrar una compra';
  exception when sqlstate '42501' then null; end;
end
$t$;
rollback;
