-- 2026-12-21 — EK3: plataforma 'movil_chat' (CSD Chat, APK propio) en sgc.app_versiones. Propuesta original del hijo: csd-app/sql-para-sgc/2026-12-18-ek3-app-versiones-producto.sql
-- Aditiva: amplía el CHECK de plataforma y la lista cerrada de las DOS sobrecargas de registrar_version (misma firma, mismo cuerpo).
-- trg_app_version_push solo notifica plataforma='movil' → un release de chat NO dispara el push de actualización de CSD App (verificado).
-- Sin tablas/funciones/secuencias nuevas → sin grants nuevos. Reversa: sql/_reversa/2026-12-21-ek3-app-versiones-movil-chat.reversa.sql
begin;

alter table sgc.app_versiones drop constraint if exists app_versiones_plataforma_chk;
alter table sgc.app_versiones add constraint app_versiones_plataforma_chk
  check (plataforma = any (array['web'::text, 'movil'::text, 'movil_chat'::text]));

do $$
declare f record; nueva text; n int := 0;
begin
  for f in
    select p.oid, pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'sgc' and p.proname = 'registrar_version'
  loop
    nueva := replace(f.def, $a$p_plataforma not in ('web', 'movil')$a$, $b$p_plataforma not in ('web', 'movil', 'movil_chat')$b$);
    if nueva <> f.def then execute nueva; n := n + 1; end if;
  end loop;
  raise notice 'registrar_version: % sobrecarga(s) ampliada(s) a movil_chat', n;
end $$;

notify pgrst, 'reload schema';
commit;
