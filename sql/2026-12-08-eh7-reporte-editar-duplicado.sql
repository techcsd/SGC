-- EH7a — el autor edita su reporte mientras esté abierto y nadie lo haya tomado; el admin lo marca como duplicado de otro.
-- Aditiva. Reversa: sql/_reversa/2026-12-08-eh7-reporte-editar-duplicado.sql.
alter table sgc.reportes_usuario add column if not exists duplicado_de uuid references sgc.reportes_usuario(id) on delete set null;
alter table sgc.reportes_usuario add column if not exists editado_en timestamptz;

create or replace function sgc.reporte_usuario_editar(p_id uuid, p_asunto text, p_descripcion text)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare r sgc.reportes_usuario%rowtype;
begin
  select * into r from sgc.reportes_usuario where id = p_id;
  if not found then raise exception 'No se encontró el reporte.' using errcode = 'P0002'; end if;
  if r.usuario_id <> auth.uid() then raise exception 'Solo quien envió el reporte puede editarlo.' using errcode = '42501'; end if;
  if r.estado <> 'abierto' or r.asignado_a is not null then
    raise exception 'El reporte ya fue tomado por el equipo y no se puede editar.' using errcode = '22023';
  end if;
  if btrim(coalesce(p_asunto,'')) = '' or btrim(coalesce(p_descripcion,'')) = '' then
    raise exception 'El asunto y la descripción no pueden estar vacíos.' using errcode = '22023';
  end if;
  update sgc.reportes_usuario set asunto = btrim(p_asunto), descripcion = btrim(p_descripcion), editado_en = now(), updated_at = now() where id = p_id;
end $$;
revoke all on function sgc.reporte_usuario_editar(uuid, text, text) from public, anon;
grant execute on function sgc.reporte_usuario_editar(uuid, text, text) to authenticated;

create or replace function sgc.reporte_usuario_marcar_duplicado(p_id uuid, p_original uuid)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if p_id = p_original then raise exception 'Un reporte no puede ser duplicado de sí mismo.' using errcode = '22023'; end if;
  if not exists (select 1 from sgc.reportes_usuario where id = p_original) then raise exception 'No existe el reporte original.' using errcode = 'P0002'; end if;
  update sgc.reportes_usuario
     set duplicado_de = p_original, estado = 'descartado', resuelto_en = coalesce(resuelto_en, now()), updated_at = now(),
         respuesta_admin = coalesce(nullif(respuesta_admin,''), 'Duplicado de otro reporte ya registrado; se atiende allí.')
   where id = p_id;
end $$;
revoke all on function sgc.reporte_usuario_marcar_duplicado(uuid, uuid) from public, anon;
grant execute on function sgc.reporte_usuario_marcar_duplicado(uuid, uuid) to authenticated;
