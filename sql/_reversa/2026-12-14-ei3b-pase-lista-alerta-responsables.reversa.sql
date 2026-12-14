-- Reversa de 2026-12-14-ei3b: vuelve a avisar solo al registrador.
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
  if p.registrado_por is not null and p.registrado_por is distinct from auth.uid() then
    insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta)
    values (p.registrado_por, 'alerta', 'Pase de lista: no coincide con la foto',
            p.nombre || coalesce(' ' || p.apellido, '') || ': quien presentó el carnet no coincide con la foto del registro.',
            '/proyectos/personal/' || p.id);
  end if;
end $function$;
