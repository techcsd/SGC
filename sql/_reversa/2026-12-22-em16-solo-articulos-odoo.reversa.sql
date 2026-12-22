drop function if exists sgc.articulos_usados_sin_odoo(integer);
drop function if exists sgc.solo_articulos_odoo();
delete from sgc.config_entorno where clave='solo_articulos_odoo';
