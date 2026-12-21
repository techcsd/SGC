-- Reversa de EL3.4 (las columnas y los cierres ya hechos son inocuos y quedan).
drop function if exists sgc.conduces_cerrar_en_su_momento(uuid[], date, text);
drop function if exists sgc._cerrar_conduce_en_su_momento(uuid, text, date);
