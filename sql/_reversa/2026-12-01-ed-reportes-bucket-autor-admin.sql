-- Reversa: restaura las policies abiertas originales del bucket `reportes`.
drop policy if exists reportes_select_admin on storage.objects;
drop policy if exists reportes_update_propio_o_admin on storage.objects;
create policy csd_reportes_bucket_select on storage.objects for select to authenticated using (bucket_id = 'reportes');
create policy csd_reportes_bucket_update on storage.objects for update to authenticated
  using (bucket_id = 'reportes') with check (bucket_id = 'reportes');
