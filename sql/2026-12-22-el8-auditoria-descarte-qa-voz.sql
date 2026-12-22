-- EL8 (22-dic-2026) — corrección de datos: completar el autor del descarte del reporte "QA prueba voz sin IA".
--
-- El 21-dic-2026 21:25 UTC se descartó el reporte 2c7ba477-68b3-4d72-be19-9835b224b2ed (prueba de la función de voz
-- de la sesión de csd-app) con un UPDATE directo en prod, porque el conector SGC estaba caído. Ese UPDATE (hecho
-- por Claude con permiso de Xaviel) SÍ quedó en sgc.auditoria (id 98333: estado abierto→descartado, respuesta_admin,
-- resuelto_en), pero sin actor_id ni origen, porque no pasó por cambiar_estado_reporte.
-- Aquí solo se COMPLETAN esos dos campos vacíos, igual que las demás acciones de Claude de ese día
-- (actor = Xaviel, origen = 'claude'). No se toca ningún otro campo de la fila ni ningún otro registro.
--
-- Idempotente y con guarda: si la fila no existe (dev) o ya tiene actor/origen, no hace nada.

do $$
declare
  v_actor uuid;
  v_n int;
begin
  -- Mismo actor que las otras acciones 'claude' del 21-dic sobre reportes_usuario (cambiar_estado_reporte vía conector).
  select actor_id into v_actor
    from sgc.auditoria
   where tabla = 'reportes_usuario' and origen = 'claude' and actor_id is not null
   order by id desc limit 1;

  if v_actor is null then
    raise notice 'EL8: no hay actor de referencia (¿dev?); sin cambios.';
    return;
  end if;

  update sgc.auditoria
     set actor_id = v_actor,
         origen   = 'claude'
   where tabla = 'reportes_usuario'
     and registro_id = '2c7ba477-68b3-4d72-be19-9835b224b2ed'
     and accion = 'UPDATE'
     and actor_id is null
     and origen is null;
  get diagnostics v_n = row_count;
  raise notice 'EL8: % fila(s) de auditoría completadas.', v_n;
end $$;
