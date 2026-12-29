-- REU1 (hotfix 29-dic-2026) — La transcripción de una reunión se guarda parte por parte.
-- Motivo: el proveedor admite 30 min de audio por hora; una reunión de 49 min fallaba entera y cada reintento
-- empezaba desde la parte 1, así que nunca terminaba. Aditiva. La edge `reunion-procesar` vacía `texto` al escribir el acta.
begin;
alter table sgc.reunion_grabacion_partes add column if not exists texto text;
comment on column sgc.reunion_grabacion_partes.texto is 'REU1 — transcripción temporal de la parte (null = falta; '''' = sin voz). Se vacía cuando el acta queda escrita.';
notify pgrst, 'reload schema';
commit;
