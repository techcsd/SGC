-- EM19 (N25): el resumen de un reporte por voz se reintenta hasta 3 veces antes de quedar en «fallo».
alter table sgc.reportes_usuario add column if not exists voz_intentos int not null default 0;
comment on column sgc.reportes_usuario.voz_intentos is 'Intentos fallidos del resumen automático de la nota de voz (tope 3).';
notify pgrst, 'reload schema';
