-- Reversa EM10/EM10b. ORDEN: primero em10b (políticas y vistas), luego em10.
-- 1) Políticas restrictivas
do $$ declare t record; begin
  for t in select schemaname, tablename from pg_policies where schemaname = 'sgc' and policyname = 'em10_externo_fuera' loop
    execute format('drop policy em10_externo_fuera on sgc.%I', t.tablename);
  end loop; end $$;
-- 2) Vistas: re-aplicar sus definiciones originales desde sql/ (se envolvieron con `where not sgc.alquiler_es_externo()`).
-- 3) Módulo: máquinas alquiladas vuelven a activo, y se borran las tablas (¡pierde los reportes!)
update sgc.vehiculos set estado = 'activo' where estado = 'alquilada';
drop table if exists sgc.alquiler_combustible, sgc.alquiler_reportes_diarios, sgc.alquiler_contrato_personas, sgc.alquiler_contratos, sgc.clientes cascade;
update sgc.roles set modulos = array_remove(modulos, 'alquiler');
delete from sgc.roles where codigo = 'alquiler_externo';
