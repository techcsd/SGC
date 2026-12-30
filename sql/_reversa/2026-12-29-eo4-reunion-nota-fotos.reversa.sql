-- Reversa EO4. reunion_detalle: re-aplicar la definición de sql/2026-10-16-cp8c-reunion-notas-foto.sql.
drop trigger if exists reunion_nota_foto_legacy on sgc.reunion_notas;
drop function if exists sgc.tg_reunion_nota_foto_legacy();
drop function if exists sgc.reunion_nota_foto_agregar(uuid, text);
drop function if exists sgc.reunion_nota_foto_quitar(uuid);
drop table if exists sgc.reunion_nota_fotos;
