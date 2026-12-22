-- EM3 (N3): código legible RP-00001 para cada reporte de Soporte (comentarios/sugerencias/errores).
-- Aditiva e idempotente. Los existentes se numeran por created_at, id; nunca se reutiliza un número.
-- Probar: sql/tests/em3-reportes-codigo.test.sql · Reversa: sql/_reversa/2026-12-22-em3-reportes-codigo.reversa.sql

create sequence if not exists sgc.reportes_usuario_codigo_seq;

alter table sgc.reportes_usuario add column if not exists codigo text;

-- Numerar los que aún no tienen código (continúa después del mayor ya asignado).
with base as (
  select coalesce(max(nullif(regexp_replace(codigo, '\D', '', 'g'), '')::int), 0) as mx
  from sgc.reportes_usuario where codigo is not null
), orden as (
  select r.id, (select mx from base) + row_number() over (order by r.created_at, r.id) as n
  from sgc.reportes_usuario r where r.codigo is null
)
update sgc.reportes_usuario r
   set codigo = 'RP-' || lpad(o.n::text, 5, '0')
  from orden o where o.id = r.id;

select setval('sgc.reportes_usuario_codigo_seq',
  greatest(1, coalesce((select max(regexp_replace(codigo, '\D', '', 'g')::int) from sgc.reportes_usuario), 0)),
  (select count(*) > 0 from sgc.reportes_usuario));

alter table sgc.reportes_usuario
  alter column codigo set default ('RP-' || lpad(nextval('sgc.reportes_usuario_codigo_seq')::text, 5, '0'));
alter table sgc.reportes_usuario alter column codigo set not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'sgc.reportes_usuario'::regclass and conname = 'reportes_usuario_codigo_key') then
    alter table sgc.reportes_usuario add constraint reportes_usuario_codigo_key unique (codigo);
  end if;
end $$;

grant usage, select on sequence sgc.reportes_usuario_codigo_seq to authenticated, service_role;

-- Acepta «RP-00061», «rp-61», «61», «00061». SECURITY INVOKER: solo devuelve lo que la RLS deja ver.
create or replace function sgc.reporte_por_codigo(p text)
returns uuid
language sql
stable
set search_path = sgc, public
as $$
  select r.id
    from sgc.reportes_usuario r
   where nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') is not null
     and r.codigo = 'RP-' || lpad(regexp_replace(p, '\D', '', 'g'), 5, '0')
   limit 1
$$;
revoke all on function sgc.reporte_por_codigo(text) from public, anon;
grant execute on function sgc.reporte_por_codigo(text) to authenticated, service_role;
