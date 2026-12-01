-- ED10 (decisión de Xaviel, 01-dic-2026): las fotos/documentos de reportes solo las lee su autor y el admin.
-- Antes csd_reportes_bucket_select (y _update) dejaban a CUALQUIER autenticado leer/modificar todo el bucket `reportes`.
-- Queda: «reportes: select propio» (owner = uid, ya existía) + admin. Las edges usan service_role (no se afectan).
drop policy if exists csd_reportes_bucket_select on storage.objects;
drop policy if exists csd_reportes_bucket_update on storage.objects;

drop policy if exists reportes_select_admin on storage.objects;
create policy reportes_select_admin on storage.objects for select to authenticated
  using (bucket_id = 'reportes' and sgc.is_admin());

drop policy if exists reportes_update_propio_o_admin on storage.objects;
create policy reportes_update_propio_o_admin on storage.objects for update to authenticated
  using (bucket_id = 'reportes' and (owner = auth.uid() or sgc.is_admin()))
  with check (bucket_id = 'reportes' and (owner = auth.uid() or sgc.is_admin()));
