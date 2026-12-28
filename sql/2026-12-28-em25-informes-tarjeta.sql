-- EM13: el informe del agente viaja además como tarjeta. Aditivo: el texto del mensaje no cambia (app y CSD Chat).
alter table sgc.mensajes add column if not exists contenido_informe jsonb;
alter table sgc.agente_informes_personales add column if not exists tarjeta jsonb;
