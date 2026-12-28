-- EN0 (28-dic-2026) — respuesta «Lo estamos revisando» en RP-00068, 00069 y 00071 (autorizado por Xaviel el 28-dic).
-- Solo rellena si no hay respuesta. Reversa: update ... set respuesta_admin = null where codigo in (...) and respuesta_admin = 'Lo estamos revisando'.
update sgc.reportes_usuario
   set estado = 'en_progreso', respuesta_admin = 'Lo estamos revisando', updated_at = now()
 where codigo in ('RP-00068', 'RP-00069', 'RP-00071')
   and estado <> 'resuelto'
   and respuesta_admin is null;
