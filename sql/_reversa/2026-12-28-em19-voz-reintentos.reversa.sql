alter table sgc.reportes_usuario drop column if exists voz_intentos;
notify pgrst, 'reload schema';
