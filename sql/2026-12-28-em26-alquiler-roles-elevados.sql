-- Alquiler de maquinaria para más roles elevados (pedido de Xaviel, 28-dic-2026).
-- Con el módulo, sgc.alquiler_gestor() da acceso completo: contratos, registrar, aprobar y estado de cuenta.
update sgc.roles set modulos = array_append(modulos, 'alquiler')
 where codigo in ('gerente_proyectos', 'gerente_produccion', 'subadmin') and not ('alquiler' = any(modulos));
