-- EM9: Admin › Usuarios filtra «Calendario: no conectado». Solo el estado (nunca eventos ni tokens) y solo para admin.
create or replace function sgc.calendario_estados_admin()
returns table (usuario_id uuid, estado text)
language plpgsql stable security definer set search_path = sgc, pg_temp as $$
begin
  if not sgc.is_admin() then raise exception 'Solo un administrador puede ver esto.' using errcode = '42501'; end if;
  return query select c.usuario_id, c.estado from sgc.calendario_cuentas c;
end $$;
revoke all on function sgc.calendario_estados_admin() from public, anon;
grant execute on function sgc.calendario_estados_admin() to authenticated, service_role;
