-- EM7 (CSD Chat) — pedido de la app: `listar_conversaciones()` devuelve además `ultimo_autor_id` (autor del último mensaje)
-- para pintar el doble check solo cuando el último mensaje es MÍO. Columna aditiva al final; las apps viejas la ignoran.
-- El cuerpo es el VIGENTE en prod (verificado igual en dev, md5 e12ebed0…). El tipo de retorno cambia → drop + create (una sola versión, DN13).
drop function if exists sgc.listar_conversaciones();
create function sgc.listar_conversaciones()
returns table(id uuid, tipo text, nombre text, ultimo_mensaje text, ultimo_at timestamp with time zone, no_leidos integer, otro_usuario_id uuid, ultimo_autor_id uuid)
language sql stable security definer set search_path = sgc, pg_temp as $$
  with mis as (
    select cp.conversacion_id, cp.last_read_at
    from sgc.conversacion_participantes cp
    where cp.usuario_id = auth.uid()
  )
  select
    c.id,
    c.tipo,
    case when c.tipo = 'grupo' then c.nombre
         else (select u.nombre from sgc.conversacion_participantes cp2
               join sgc.usuarios u on u.id = cp2.usuario_id
               where cp2.conversacion_id = c.id and cp2.usuario_id <> auth.uid() limit 1)
    end as nombre,
    (select m.contenido from sgc.mensajes m where m.conversacion_id = c.id
       order by m.created_at desc limit 1) as ultimo_mensaje,
    (select m.created_at from sgc.mensajes m where m.conversacion_id = c.id
       order by m.created_at desc limit 1) as ultimo_at,
    (select count(*)::int from sgc.mensajes m
       where m.conversacion_id = c.id and m.autor_id <> auth.uid()
         and m.created_at > mis.last_read_at) as no_leidos,
    case when c.tipo <> 'grupo' then
      (select cp2.usuario_id from sgc.conversacion_participantes cp2
       where cp2.conversacion_id = c.id and cp2.usuario_id <> auth.uid() limit 1)
    end as otro_usuario_id,
    (select m.autor_id from sgc.mensajes m where m.conversacion_id = c.id
       order by m.created_at desc limit 1) as ultimo_autor_id
  from mis join sgc.conversaciones c on c.id = mis.conversacion_id
  order by ultimo_at desc nulls last;
$$;
revoke all on function sgc.listar_conversaciones() from public, anon;
grant execute on function sgc.listar_conversaciones() to authenticated, service_role;
