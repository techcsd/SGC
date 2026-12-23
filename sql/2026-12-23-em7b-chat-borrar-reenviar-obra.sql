-- EM7b (CSD Chat) — pedido de la app: borrar mensaje (suave), reenviar, y asignar una conversación a una obra.
-- Aditiva y retrocompatible: columnas nuevas null; las RPC de lectura ganan columnas AL FINAL (las apps viejas las ignoran).
-- Borrado SUAVE: el dato se conserva (AT11/auditoría); las RPC de lectura lo enmascaran (contenido/archivo_* en null).
-- Nota: la lectura directa de la tabla `mensajes` (Realtime) sigue devolviendo la fila; la app debe leer por RPC y tratar deleted_at.

alter table sgc.mensajes add column if not exists deleted_at timestamptz;
alter table sgc.mensajes add column if not exists reenviado_de uuid references sgc.mensajes(id) on delete set null;
alter table sgc.conversaciones add column if not exists proyecto_id uuid references sgc.proyectos(id) on delete set null;
create index if not exists idx_mensajes_reenviado_de on sgc.mensajes(reenviado_de) where reenviado_de is not null;
create index if not exists idx_conversaciones_proyecto on sgc.conversaciones(proyecto_id) where proyecto_id is not null;

-- ── Borrar: solo el remitente o un admin; idempotente.
create or replace function sgc.borrar_mensaje(p_mensaje_id uuid) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_m sgc.mensajes%rowtype;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select * into v_m from sgc.mensajes where id = p_mensaje_id;
  if not found then raise exception 'El mensaje no existe.'; end if;
  if v_m.autor_id <> auth.uid() and not sgc.is_admin() then raise exception 'Solo quien lo envió puede borrar el mensaje.'; end if;
  update sgc.mensajes set deleted_at = now() where id = p_mensaje_id and deleted_at is null;
end $$;
revoke all on function sgc.borrar_mensaje(uuid) from public, anon;
grant execute on function sgc.borrar_mensaje(uuid) to authenticated, service_role;

-- ── Reenviar: copia el mensaje a otra conversación (el usuario debe participar en ambas). Idempotente por client_msg_id.
create or replace function sgc.reenviar_mensaje(p_mensaje_id uuid, p_conversacion_id uuid, p_client_msg_id uuid) returns uuid
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_m sgc.mensajes%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select * into v_m from sgc.mensajes where id = p_mensaje_id;
  if not found then raise exception 'El mensaje no existe.'; end if;
  if v_m.deleted_at is not null then raise exception 'Ese mensaje fue eliminado.'; end if;
  if not sgc.es_participante(v_m.conversacion_id) then raise exception 'No perteneces a la conversación del mensaje.'; end if;
  if not sgc.es_participante(p_conversacion_id) then raise exception 'No perteneces a la conversación de destino.'; end if;
  -- enviar_mensaje ya da idempotencia (client id), push y last_read_at.
  v_id := sgc.enviar_mensaje(p_conversacion_id, v_m.contenido, v_m.archivo_path, v_m.archivo_nombre, v_m.archivo_mime,
                             coalesce(p_client_msg_id::text, gen_random_uuid()::text), v_m.archivo_size);
  update sgc.mensajes set tipo = coalesce(v_m.tipo, 'texto'), duracion_seg = v_m.duracion_seg, reenviado_de = p_mensaje_id
   where id = v_id;
  return v_id;
end $$;
revoke all on function sgc.reenviar_mensaje(uuid, uuid, uuid) from public, anon;
grant execute on function sgc.reenviar_mensaje(uuid, uuid, uuid) to authenticated, service_role;

-- ── Asignar obra a una conversación (participantes); null la quita.
create or replace function sgc.conversacion_asignar_obra(p_conversacion_id uuid, p_proyecto_id uuid) returns void
language plpgsql security definer set search_path = sgc, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not sgc.es_participante(p_conversacion_id) then raise exception 'No perteneces a esta conversación.'; end if;
  if p_proyecto_id is not null and not exists (select 1 from sgc.proyectos where id = p_proyecto_id) then raise exception 'La obra no existe.'; end if;
  update sgc.conversaciones set proyecto_id = p_proyecto_id where id = p_conversacion_id;
end $$;
revoke all on function sgc.conversacion_asignar_obra(uuid, uuid) from public, anon;
grant execute on function sgc.conversacion_asignar_obra(uuid, uuid) to authenticated, service_role;

-- ── listar_mensajes: + deleted_at, reenviado_de; si está borrado, cuerpo/archivos/duración en null.
drop function if exists sgc.listar_mensajes(uuid, timestamptz, integer);
create function sgc.listar_mensajes(p_conversacion_id uuid, p_before timestamptz default null, p_limit integer default 30)
returns table(id uuid, autor_id uuid, autor_nombre text, contenido text, tipo text, archivo_path text, archivo_nombre text, archivo_mime text,
              archivo_size bigint, duracion_seg integer, created_at timestamptz, deleted_at timestamptz, reenviado_de uuid)
language sql stable security definer set search_path = sgc, pg_temp as $$
  select m.id, m.autor_id, u.nombre::text,
         case when m.deleted_at is null then m.contenido end, coalesce(m.tipo, 'texto'),
         case when m.deleted_at is null then m.archivo_path end, case when m.deleted_at is null then m.archivo_nombre end,
         case when m.deleted_at is null then m.archivo_mime end, case when m.deleted_at is null then m.archivo_size end,
         case when m.deleted_at is null then m.duracion_seg end, m.created_at, m.deleted_at, m.reenviado_de
  from sgc.mensajes m
  join sgc.usuarios u on u.id = m.autor_id
  where m.conversacion_id = p_conversacion_id
    and sgc.es_participante(p_conversacion_id)
    and (p_before is null or m.created_at < p_before)
  order by m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function sgc.listar_mensajes(uuid, timestamptz, integer) from public, anon;
grant execute on function sgc.listar_mensajes(uuid, timestamptz, integer) to authenticated, service_role;

-- ── listar_conversaciones: + ultimo_deleted_at (borrado del último mensaje), proyecto_id, proyecto_nombre.
drop function if exists sgc.listar_conversaciones();
create function sgc.listar_conversaciones()
returns table(id uuid, tipo text, nombre text, ultimo_mensaje text, ultimo_at timestamptz, no_leidos integer, otro_usuario_id uuid,
              ultimo_autor_id uuid, ultimo_deleted_at timestamptz, proyecto_id uuid, proyecto_nombre text)
language sql stable security definer set search_path = sgc, pg_temp as $$
  with mis as (
    select cp.conversacion_id, cp.last_read_at from sgc.conversacion_participantes cp where cp.usuario_id = auth.uid()
  )
  select
    c.id, c.tipo,
    case when c.tipo = 'grupo' then c.nombre
         else (select u.nombre from sgc.conversacion_participantes cp2 join sgc.usuarios u on u.id = cp2.usuario_id
               where cp2.conversacion_id = c.id and cp2.usuario_id <> auth.uid() limit 1) end as nombre,
    (select case when m.deleted_at is null then m.contenido end from sgc.mensajes m where m.conversacion_id = c.id
       order by m.created_at desc limit 1) as ultimo_mensaje,
    (select m.created_at from sgc.mensajes m where m.conversacion_id = c.id order by m.created_at desc limit 1) as ultimo_at,
    (select count(*)::int from sgc.mensajes m
       where m.conversacion_id = c.id and m.autor_id <> auth.uid() and m.deleted_at is null and m.created_at > mis.last_read_at) as no_leidos,
    case when c.tipo <> 'grupo' then
      (select cp2.usuario_id from sgc.conversacion_participantes cp2 where cp2.conversacion_id = c.id and cp2.usuario_id <> auth.uid() limit 1)
    end as otro_usuario_id,
    (select m.autor_id from sgc.mensajes m where m.conversacion_id = c.id order by m.created_at desc limit 1) as ultimo_autor_id,
    (select m.deleted_at from sgc.mensajes m where m.conversacion_id = c.id order by m.created_at desc limit 1) as ultimo_deleted_at,
    c.proyecto_id,
    (select p.nombre from sgc.proyectos p where p.id = c.proyecto_id) as proyecto_nombre
  from mis join sgc.conversaciones c on c.id = mis.conversacion_id
  order by ultimo_at desc nulls last;
$$;
revoke all on function sgc.listar_conversaciones() from public, anon;
grant execute on function sgc.listar_conversaciones() to authenticated, service_role;
