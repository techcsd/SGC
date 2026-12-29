-- EN0 (29-dic-2026) — RP-00068, 00069 y 00071 a «resuelto» con su nota (autorizado por Xaviel el 29-dic; fix en prod 1.251.4).
-- Reversa: update sgc.reportes_usuario set estado='en_progreso', resuelto_en=null, respuesta_admin='Lo estamos revisando' where codigo in (...).
update sgc.reportes_usuario r
   set estado = 'resuelto', respuesta_admin = n.nota, resuelto_en = now(), updated_at = now()
  from (values
    ('RP-00068', 'El Fuso estaba bien guardado; la pantalla no se refrescaba. Ya se actualiza al guardar y pide el kilometraje.'),
    ('RP-00069', 'En Mi equipo toca a la persona y ves qué tiene atrasado.'),
    ('RP-00071', 'El aviso ahora sale según el intervalo (mínimo 100 km) y puedes anotar el próximo kilometraje.')
  ) as n(codigo, nota)
 where r.codigo = n.codigo and r.estado <> 'resuelto';
