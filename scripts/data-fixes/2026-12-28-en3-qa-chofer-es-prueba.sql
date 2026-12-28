-- EN3 (EN-H3) — data-fix nombrado: la cuenta de QA «QA chofer_transportista» no estaba marcada como de prueba
-- y salía en «Mi equipo». Reversa: scripts/data-fixes/2026-12-28-en3-qa-chofer-es-prueba.reversa.sql
update sgc.usuarios set es_prueba = true
 where id = '504af5da-0939-495e-a39b-6b722e22bfd1' and email = 'qa_chofer_transportista@constructorasd.com';
