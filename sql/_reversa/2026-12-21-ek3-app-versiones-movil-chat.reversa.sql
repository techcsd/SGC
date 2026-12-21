-- Reversa de 2026-12-21-ek3-app-versiones-movil-chat.sql (solo si no hay filas movil_chat; si las hay, bórralas antes).
begin;
delete from sgc.app_versiones where plataforma = 'movil_chat';
alter table sgc.app_versiones drop constraint app_versiones_plataforma_chk;
alter table sgc.app_versiones add constraint app_versiones_plataforma_chk check (plataforma = any (array['web'::text, 'movil'::text]));
do $$
declare f record; nueva text;
begin
  for f in select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname='sgc' and p.proname='registrar_version' loop
    nueva := replace(f.def, $a$p_plataforma not in ('web', 'movil', 'movil_chat')$a$, $b$p_plataforma not in ('web', 'movil')$b$);
    if nueva <> f.def then execute nueva; end if;
  end loop;
end $$;
commit;
