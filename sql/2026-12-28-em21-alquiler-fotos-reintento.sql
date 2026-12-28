-- EM21: la app sube las fotos de alquiler con upsert:true; sin política UPDATE, el reintento de la misma ruta falla
-- («new row violates row-level security policy»). Misma condición que leer y subir (em10).
drop policy if exists "alquiler: actualizar" on storage.objects;
create policy "alquiler: actualizar" on storage.objects for update to authenticated
  using (bucket_id = 'alquiler' and (sgc.alquiler_gestor()
         or sgc.alquiler_en_contrato(sgc.alquiler_uuid_seguro(split_part(name, '/', 1)))))
  with check (bucket_id = 'alquiler' and (sgc.alquiler_gestor()
         or sgc.alquiler_en_contrato(sgc.alquiler_uuid_seguro(split_part(name, '/', 1)))));
