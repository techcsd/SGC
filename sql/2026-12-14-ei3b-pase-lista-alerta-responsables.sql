-- EI3b — «No es la persona de la foto»: el aviso llega a quien registró a la persona Y a los responsables de su obra
-- (antes solo al registrador). Sin duplicados y sin avisar a quien lo reporta. Reversa en sql/_reversa/.
begin;
create or replace function sgc.personal_obra_pase_lista_no_coincide(p_personal_id uuid, p_proyecto_id uuid, p_nota text default null)
returns void
language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare p sgc.personal_obra%rowtype;
begin
  if not sgc.puede_ver_personal_obra(p_proyecto_id) then
    raise exception 'No tienes acceso al personal de esta obra.' using errcode = '42501';
  end if;
  select * into p from sgc.personal_obra where id = p_personal_id and eliminado_at is null;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  insert into sgc.personal_obra_pase_lista_eventos (personal_id, proyecto_id, tipo, nota, creado_por)
  values (p.id, p_proyecto_id, 'no_coincide', nullif(left(btrim(coalesce(p_nota, '')), 500), ''), auth.uid());
  insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta)
  select d.uid, 'alerta', 'Pase de lista: no coincide con la foto',
         p.nombre || coalesce(' ' || p.apellido, '') || ': quien presentó el carnet no coincide con la foto del registro.',
         '/proyectos/personal/' || p.id
    from (
      select p.registrado_por as uid
      union select pr.responsable_id from sgc.proyectos pr where pr.id = p.proyecto_id
      union select r.usuario_id from sgc.proyecto_responsables r where r.proyecto_id = p.proyecto_id and r.activo
    ) d
   where d.uid is not null and d.uid is distinct from auth.uid();
end $function$;
revoke all on function sgc.personal_obra_pase_lista_no_coincide(uuid, uuid, text) from public, anon;
grant execute on function sgc.personal_obra_pase_lista_no_coincide(uuid, uuid, text) to authenticated, service_role;
commit;
