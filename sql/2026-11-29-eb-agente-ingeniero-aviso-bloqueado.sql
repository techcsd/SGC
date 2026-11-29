-- 2026-11-29 -- EB: aviso (in-app + push) cuando una tarea del Agente Ingeniero pasa a «necesita_humano».
-- csd-app ya abre Tecnologia > Agentes con cualquier notificacion cuyo tipo empiece por agente_ingeniero (solo lectura).
-- Aditiva: tipo nuevo en notif_tipo + trigger AFTER UPDATE OF estado (solo en la TRANSICION; las filas que ya estan en necesita_humano no avisan).
-- Destinatarios: los de sgc.notificar_modulo('tecnologia') (roles no operativos con modulo tecnologia/admin) que no hayan silenciado el tipo.
-- Reversa: sql/_reversa/2026-11-29-eb-agente-ingeniero-aviso-bloqueado.reversa.sql
begin;
set local lock_timeout = '3s';

insert into sgc.notif_tipo (tipo, etiqueta, descripcion, es_operativa, canales, activo, orden)
values ('agente_ingeniero_bloqueado', 'Agente Ingeniero: necesita a una persona', 'Una tarea del Agente Ingeniero se detuvo y espera una decision humana', false, '{in_app,push}', true, 90)
on conflict (tipo) do nothing;

create or replace function sgc.agente_ingeniero_avisar_bloqueo()
returns trigger language plpgsql security definer set search_path = sgc, pg_temp as $fn$
begin
  if new.estado = 'necesita_humano' and old.estado is distinct from 'necesita_humano' then
    perform sgc.notificar_modulo(
      'tecnologia', 'agente_ingeniero_bloqueado',
      'El agente necesita a una persona',
      left(coalesce(new.titulo, 'Tarea del agente') || coalesce(' — ' || nullif(new.motivo, ''), ''), 240),
      '/tecnologia/agentes', new.id, 'agente_ingeniero_tarea');
  end if;
  return new;
end $fn$;

drop trigger if exists agente_ingeniero_aviso_bloqueo on sgc.agente_ingeniero_tareas;
create trigger agente_ingeniero_aviso_bloqueo after update of estado on sgc.agente_ingeniero_tareas
  for each row execute function sgc.agente_ingeniero_avisar_bloqueo();

commit;
