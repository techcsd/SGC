-- 2026-12-22 data-fix (prod): asignar a Papo (cédula 40234369830, chofer_transportista) como OPERADOR del contrato ALQ-00004
-- (Manitou MT-X1840 «TELEHANDER ROJO», estado alquilada). Pedido de Xaviel: Papo operaba la máquina pero no estaba en alquiler_contrato_personas,
-- por eso la app decía «No tienes máquinas asignadas». Idempotente.
insert into sgc.alquiler_contrato_personas (contrato_id, usuario_id, papel, externo, activo)
select c.id, u.id, 'operador', false, true
  from sgc.alquiler_contratos c, sgc.usuarios u
 where c.codigo = 'ALQ-00004' and u.cedula = '40234369830'
on conflict (contrato_id, usuario_id, papel) do update set activo = true;
