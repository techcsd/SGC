# Release 1.250.0 — Carnets 8 por hoja, aviso al resolver, reintentos de voz (28-dic-2026)

- Equipo/tester: Claude, contra dev
- Versión de origen: 1.249.3
- Resultado: OK en lo marcado; lo sin marcar no se probó
- Probado por: Claude · 2026-12-28
- Fecha: 2026-12-28

OK: Xaviel autorizó el 2026-12-28 la salida a producción («i give u my ok and my --yes, continue working»).

## Verificado
- [x] `ng test`: 839 pruebas; Deno `reporte-voz`: 6.
- [x] SQL en dev: em19, em20, em21 y ed-agentes-tareas.
- [x] Hoja de 8 a doble cara: PDF con 11 carnets (Edge headless), 4 páginas, reversos en espejo.
- [x] App local contra dev: barra de impresión en lote con 53 personas y opción de 8 por hoja; `/soporte?id=` abre el reporte; id inexistente avisa; sin errores de página.

## Sin probar (humano)
- [ ] Botón Imprimir desde la lista (dev no tenía personas con carnet).
- [ ] Imprimir en la Epson al 100 % (borde largo) y medir 85.6 × 54 mm.
- [ ] «Generar carnets que faltan».
- [ ] App móvil: el aviso con `/soporte?id=`.
- [ ] Texto en Kreyòl.
