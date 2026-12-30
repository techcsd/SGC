-- EO4 — las 3 fotos de la reunión del 29-dic que se pisaron entre sí siguen en el bucket `reuniones`.
-- Las vuelve a colgar de la nota que las subió. Requiere la migración eo4. SOLO con OK de Xaviel en prod.
insert into sgc.reunion_nota_fotos (nota_id, path, orden, created_by, created_at)
select n.id, o.name, row_number() over (order by o.created_at), n.usuario_id, o.created_at
  from sgc.reunion_notas n
  join storage.objects o on o.bucket_id = 'reuniones' and o.name like 'nota/' || n.reunion_id::text || '/%'
 where n.reunion_id = '293ff0b3-76e5-4dcc-a870-a9d56a40f1e2' and o.owner_id = n.usuario_id::text
on conflict (nota_id, path) do nothing;
