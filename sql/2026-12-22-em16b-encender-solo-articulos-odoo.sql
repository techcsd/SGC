-- EM16b (N16): enciende «solo artículos de Odoo» en los selectores.
-- Revisión previa en prod (22-dic-2026, solo SELECT): 919 artículos activos, 0 sin producto de Odoo; 0 usados en 90 días sin vínculo.
-- Reversa: update sgc.config_entorno set valor = 'off' where clave = 'solo_articulos_odoo';
update sgc.config_entorno set valor = 'on' where clave = 'solo_articulos_odoo';
