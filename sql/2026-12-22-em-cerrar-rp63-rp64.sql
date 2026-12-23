-- Cierra RP-00063 (6f6f45a8, «Ir al pendiente») y RP-00064 (22cf22ba, «Cambiar artículo» con despacho parcial).
-- Verificado en prod el 22-dic-2026: bundle web 1.249.x trae «Ir al pendiente» y agente_entregables.ruta está sembrada;
-- sgc.reemplazar_articulo_renglon_requisicion conserva lo despachado y ya no bloquea (em11b).
-- En dev estos ids no existen: el update no toca filas. Equivale a sgc.cambiar_estado_reporte(..., 'resuelto', nota).
update sgc.reportes_usuario
   set estado = 'resuelto', resuelto_en = now(), updated_at = now(),
       respuesta_admin = 'Listo en la 1.249: cada pendiente de «Mi agente» ahora tiene el botón «Ir al pendiente» que te lleva directo a la pantalla donde se resuelve.'
 where id = '6f6f45a8-0a92-42a0-bec2-8b75206d2a66' and estado = 'abierto';
update sgc.reportes_usuario
   set estado = 'resuelto', resuelto_en = now(), updated_at = now(),
       respuesta_admin = 'Corregido en la 1.249: «Cambiar artículo» ya no se bloquea cuando el renglón tiene algo despachado; lo despachado se conserva y el cambio aplica a lo que falta. Si vuelve a fallar, escribe de nuevo con el mensaje que sale.'
 where id = '22cf22ba-429b-4c9d-9471-5f81d9eb7d5b' and estado = 'abierto';
