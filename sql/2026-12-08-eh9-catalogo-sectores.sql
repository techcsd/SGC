-- EH9 — catálogo de sectores: Santo Domingo Oeste/Este/Norte, Los Alcarrizos, Boca Chica, La Romana y más sectores del
-- Distrito Nacional estaban en 0 → el select «Sector» salía vacío. Solo sectores conocidos; el resto se agrega con «+ Sector».
-- Aditiva e idempotente (on conflict do nothing). Reversa: sql/_reversa/2026-12-08-eh9-catalogo-sectores.sql.
-- El catálogo se sembró con ids explícitos: se alinea la secuencia para que el insert no choque.
select setval('sgc.sectores_id_seq', (select max(id) from sgc.sectores));

insert into sgc.sectores (municipio_id, nombre)
select m.id, v.sector
from (values
  ('Distrito Nacional','Naco'),('Distrito Nacional','Piantini'),('Distrito Nacional','Evaristo Morales'),('Distrito Nacional','Bella Vista'),
  ('Distrito Nacional','Gazcue'),('Distrito Nacional','Ensanche Naco'),('Distrito Nacional','Ensanche La Fe'),('Distrito Nacional','Los Cacicazgos'),
  ('Distrito Nacional','Mirador Sur'),('Distrito Nacional','Zona Colonial'),('Distrito Nacional','Ciudad Nueva'),('Distrito Nacional','Villa Consuelo'),
  ('Distrito Nacional','Los Prados'),('Distrito Nacional','Serrallés'),('Distrito Nacional','Ensanche Quisqueya'),('Distrito Nacional','Arroyo Hondo'),
  ('Santo Domingo Oeste','Herrera'),('Santo Domingo Oeste','Manoguayabo'),('Santo Domingo Oeste','Bayona'),('Santo Domingo Oeste','Palavé'),
  ('Santo Domingo Oeste','Engombe'),('Santo Domingo Oeste','Altos de Arroyo Hondo'),('Santo Domingo Oeste','Pantoja'),('Santo Domingo Oeste','Hato Nuevo'),
  ('Santo Domingo Este','Los Mina'),('Santo Domingo Este','Ensanche Ozama'),('Santo Domingo Este','Alma Rosa'),('Santo Domingo Este','San Isidro'),
  ('Santo Domingo Este','Villa Duarte'),('Santo Domingo Este','Invivienda'),('Santo Domingo Este','Mendoza'),('Santo Domingo Este','Charles de Gaulle'),
  ('Santo Domingo Norte','Villa Mella'),('Santo Domingo Norte','Sabana Perdida'),('Santo Domingo Norte','Guaricano'),('Santo Domingo Norte','Barrio Lindo'),
  ('Los Alcarrizos','Pueblo Nuevo'),('Los Alcarrizos','Altagracia'),('Los Alcarrizos','Ciudad Modelo'),
  ('Boca Chica','Andrés'),('Boca Chica','Playa Boca Chica'),('Boca Chica','Juan Dolio'),
  ('La Romana','Villa Hermosa'),('La Romana','Casa de Campo'),('La Romana','Centro de la Ciudad'),('La Romana','Buena Vista')
) as v(municipio, sector)
join sgc.municipios m on m.nombre = v.municipio
on conflict (municipio_id, nombre) do nothing;
