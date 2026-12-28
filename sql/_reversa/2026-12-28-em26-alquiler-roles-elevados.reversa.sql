update sgc.roles set modulos = array_remove(modulos, 'alquiler')
 where codigo in ('gerente_proyectos', 'gerente_produccion', 'subadmin');
