-- EO8 — glosario para que el dictado escriba bien los nombres propios (Claude, no «Cloud»). Aditiva.
begin;
create table if not exists sgc.reunion_glosario (
  termino text primary key check (btrim(termino) <> '' and length(termino) <= 60),
  activo  boolean not null default true
);
alter table sgc.reunion_glosario enable row level security;
drop policy if exists reunion_glosario_sel on sgc.reunion_glosario;
create policy reunion_glosario_sel on sgc.reunion_glosario for select to authenticated using (true);
drop policy if exists reunion_glosario_tec on sgc.reunion_glosario;
create policy reunion_glosario_tec on sgc.reunion_glosario for all to authenticated
  using ((select sgc.es_tecnologia())) with check ((select sgc.es_tecnologia()));
grant select, insert, update, delete on sgc.reunion_glosario to authenticated;
grant all on sgc.reunion_glosario to service_role;
insert into sgc.reunion_glosario (termino) values
  ('Claude'),('Claude Enterprise'),('Claude Code'),('Odoo'),('SGC'),('CSD App'),('Compa'),('Constructora SD'),('Scheker'),('Domínguez')
on conflict do nothing;
-- EO8-b — «palabras que debe escribir bien», solo para esa reunión.
alter table sgc.reuniones add column if not exists terminos_extra text[] not null default '{}';
notify pgrst, 'reload schema';
commit;
