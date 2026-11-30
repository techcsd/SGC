-- 2026-11-29 — Interruptor central A/B por dominio: SGC (tablas) u Odoo directo.
-- Cada dominio de datos (proveedores, órdenes de compra, solicitar compra) elige su fuente aquí.
-- El front resuelve la ruta según esta fila (router): ninguna pantalla existente se modifica y
-- volver a SGC es un UPDATE. ADITIVA y APAGADA: todas las filas nacen con fuente = 'sgc'.
--   Escribir: solo admin o Tecnología (RPC). Leer: todo usuario autenticado (el router lo necesita).
--   Pasar a 'odoo' exige una instancia de Odoo habilitada (sgc.odoo_instancias.habilitada).

begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table if not exists sgc.odoo_fuente_dominio (
  dominio text primary key check (dominio in ('proveedores', 'ordenes_compra', 'solicitar_compra')),
  fuente text not null default 'sgc' check (fuente in ('sgc', 'odoo')),
  actualizada_por uuid,
  actualizada_en timestamptz not null default now()
);

insert into sgc.odoo_fuente_dominio (dominio) values ('proveedores'), ('ordenes_compra'), ('solicitar_compra')
on conflict (dominio) do nothing;

alter table sgc.odoo_fuente_dominio enable row level security;
drop policy if exists odoo_fuente_dominio_sel on sgc.odoo_fuente_dominio;
create policy odoo_fuente_dominio_sel on sgc.odoo_fuente_dominio for select to authenticated using (true);
grant select on sgc.odoo_fuente_dominio to authenticated;
grant all on sgc.odoo_fuente_dominio to service_role;

create or replace function sgc.odoo_fuente_dominio_set(p_dominio text, p_fuente text)
returns void
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp'
as $fn$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'Solo un administrador o Tecnología puede cambiar la fuente de datos.' using errcode = '42501';
  end if;
  if p_fuente not in ('sgc', 'odoo') then
    raise exception 'La fuente debe ser sgc u odoo.' using errcode = '22023';
  end if;
  if p_fuente = 'odoo' and not exists (select 1 from sgc.odoo_instancias where habilitada) then
    raise exception 'No hay una instancia de Odoo habilitada: no se puede usar Odoo como fuente.' using errcode = '55000';
  end if;
  update sgc.odoo_fuente_dominio
     set fuente = p_fuente, actualizada_por = auth.uid(), actualizada_en = now()
   where dominio = p_dominio;
  if not found then
    raise exception 'Dominio desconocido: %.', p_dominio using errcode = '22023';
  end if;
end
$fn$;

revoke all on function sgc.odoo_fuente_dominio_set(text, text) from public, anon;
grant execute on function sgc.odoo_fuente_dominio_set(text, text) to authenticated, service_role;

commit;
