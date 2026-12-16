-- Prueba EJ4: sin aviso a los presentes NO se puede grabar; con aviso crea reunión presencial al vuelo + grabación; las partes se cuentan.
-- Corre en DEV dentro de una transacción (rollback).
begin;
do $$
declare v_u uuid; r jsonb; n int;
begin
  select ur.usuario_id into v_u from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.reunion_grabacion_crear(null, 'Sin aviso', null, '{}', false);
    raise exception 'FALLO: grabó sin el aviso de consentimiento';
  exception when sqlstate '22023' then null; end;
  r := sgc.reunion_grabacion_crear(null, 'Reunión de prueba EJ4', null, '{}', true);
  perform sgc.reunion_grabacion_parte((r->>'grabacion_id')::uuid, 0, (r->>'grabacion_id') || '/0.m4a', 300);
  perform sgc.reunion_grabacion_parte((r->>'grabacion_id')::uuid, 1, (r->>'grabacion_id') || '/1.m4a', 120);
  perform sgc.reunion_grabacion_parte((r->>'grabacion_id')::uuid, 1, (r->>'grabacion_id') || '/1.m4a', 130); -- reintento: no duplica
  perform sgc.reunion_grabacion_finalizar((r->>'grabacion_id')::uuid, 2, 430, '[{"s":60,"t":"acuerdo"}]'::jsonb);
  reset role;
  select partes_subidas into n from sgc.reunion_grabaciones where id = (r->>'grabacion_id')::uuid;
  if n <> 2 then raise exception 'FALLO: partes_subidas debía ser 2 y es %', n; end if;
  if (select modalidad from sgc.reuniones where id = (r->>'reunion_id')::uuid) <> 'presencial' then raise exception 'FALLO: la reunión al vuelo debía ser presencial'; end if;
end $$;
rollback;
