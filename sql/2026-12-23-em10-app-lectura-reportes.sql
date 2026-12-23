-- EM10 (app) — alquiler_mis_reportes: historial por día con todos los campos del reporte (corregir día, confirmación del supervisor). Lectura, mismo criterio de acceso que alquiler_mis_contratos. Pedida por la sesión csd-app; aplicada por SGC con ledger.
--
-- Por qué: la persona EXTERNA (rol alquiler_externo) no puede leer las tablas (política restrictiva em10_externo_fuera) y
-- `alquiler_mis_contratos()` devuelve por día solo {id, fecha, estado, horas, nota_revision, talonario_foto_path}. Con eso la app
-- ya puede listar el historial, mostrar «Devuelto + nota» y «Falta foto». Lo que NO alcanza:
--   1) CORREGIR un día: el formulario necesita hora_inicio/hora_fin/almuerzo/horómetros/qué hizo/talonario/galones/motivo del
--      reporte vigente para precargarlos (hoy la app parte del horómetro propuesto y el operador reescribe).
--   2) SUPERVISOR del cliente: la app necesita saber si el día ya está confirmado (`confirmado_en`) para no ofrecer
--      «Confirmo lo reportado» dos veces.
-- La app llama `alquiler_mis_reportes` y, si la función no existe (PGRST202) o falla, DEGRADA al resumen de alquiler_mis_contratos
-- (probado: no se rompe nada si este SQL aún no está aplicado).
--
-- Aditiva, retrocompatible, solo lectura. No toca tablas ni políticas. Mismo criterio de acceso que alquiler_mis_contratos
-- (gestor o persona activa del contrato) → no abre nada que el rol externo no vea ya por esa RPC.
-- RLS / grants: función nueva → GRANT EXECUTE explícito (la lectura de tablas sigue cerrada para el externo).
-- Prueba sugerida: añadir a sql/tests/em10-alquiler-maquinaria.test.sql — como externo de contrato A, pedir contrato B → 0 filas.

create or replace function sgc.alquiler_mis_reportes(p_contrato uuid, p_dias integer default 14)
returns jsonb language sql stable security definer set search_path = sgc, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'fecha', r.fecha, 'estado', r.estado, 'horas', r.horas_horometro,
    'nota_revision', r.nota_revision, 'talonario_foto_path', r.talonario_foto_path,
    'hora_inicio', r.hora_inicio, 'hora_fin', r.hora_fin, 'almuerzo_min', r.almuerzo_min,
    'horometro_inicio', r.horometro_inicio, 'horometro_fin', r.horometro_fin,
    'que_hizo', r.que_hizo, 'talonario_numero', r.talonario_numero, 'galones', r.galones,
    'motivo_exceso', r.motivo_exceso, 'confirmado_en', r.confirmado_en
  ) order by r.fecha desc), '[]'::jsonb)
  from (
    select * from sgc.alquiler_reportes_diarios x
     where x.contrato_id = p_contrato
       and (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(p_contrato))
     order by x.fecha desc
     limit greatest(1, least(coalesce(p_dias, 14), 62))
  ) r
$$;

revoke all on function sgc.alquiler_mis_reportes(uuid, integer) from public, anon;
grant execute on function sgc.alquiler_mis_reportes(uuid, integer) to authenticated, service_role;
