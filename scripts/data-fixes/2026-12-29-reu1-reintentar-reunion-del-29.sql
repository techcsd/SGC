-- REU1: vuelve a poner en cola la grabación de «Sobre oficina de agentes» (29-dic, 49 min), que falló por el tope de
-- audio por hora. El audio sigue en el bucket (10 de 10 partes). El cron la toma en menos de 15 min y la termina en
-- una o dos horas. Requiere REU1 (columna + edge) ya en el entorno. En dev no toca nada (ese id solo existe en prod).
update sgc.reunion_grabaciones
   set estado = 'procesando', error = null, updated_at = now() - interval '1 hour'
 where id = '7727ce19-7e06-4440-9045-44352727bd53' and estado = 'error' and audio_borrado_at is null;
