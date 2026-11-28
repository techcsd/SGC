-- Reversa de 2026-11-28-eb-f4-retiro-sin-cuarentena.sql (script de rollback: se registra, NO se ejecuta sin OK).
-- Reactiva el camino de cuarentena: con el parametro en 'true' y SIN p_disposicion, retiro_recibir vuelve a mandar a cuarentena.
-- La funcion nueva se deja (es compatible); los retiros ya recibidos sin cuarentena quedan 'dispuesta' (no se tocan).
begin;
update sgc.parametros set valor = 'true' where clave = 'inventario_cuarentena_activa';
commit;
