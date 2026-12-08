-- EH9 — Santo Domingo Oeste y La Romana ya tienen sectores.
do $$ begin
  assert (select count(*) from sgc.sectores s join sgc.municipios m on m.id=s.municipio_id where m.nombre='Santo Domingo Oeste' and s.activo) > 0, 'SDO sin sectores';
  assert (select count(*) from sgc.sectores s join sgc.municipios m on m.id=s.municipio_id where m.nombre='La Romana' and s.activo) > 0, 'La Romana sin sectores';
end $$;
