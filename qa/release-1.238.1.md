# Release 1.238.1
- Equipo/tester: Claude Code (sesión de hotfixes del 30-nov) con instrucción de Xaviel
- Qué cambia: ver `release-notes.json` web.1.238.1. (1) Resumir para ronda: el tipo de imagen sale de los bytes (un PNG guardado como `.jpg` tumbaba el resumen). (2) `requisicion_avance` devuelve el artículo que se DESPACHA (`sql/2026-11-30-ec-requisicion-avance-articulo-despacho.sql`, ya aplicada en dev y prod). (3) El «Stock» del modal de aprobación ya no puede mostrar el de otro almacén (respuestas de `loadStock` fuera de orden).
- Qué se probó:
  - Edge `resumir-reporte` en dev (v25) con un PNG subido como `.jpg`: 200 y resumen; en prod (v24) con la sesión de Xaviel sobre los reportes reales: 7 de 8 resumían y «Anular» (la foto PNG-como-jpg) fallaba con 400; tras el despliegue «Anular» resume (200).
  - Migración en dev con un renglón reemplazado temporal (revertido): el avance devuelve el artículo de reemplazo y su `articulo_id`; en prod, REQ-000191 ahora muestra «ARNES WADFOW CUERPO COMPLETO».
  - `deno test` de resumidor (5 pasan). Build con todos los guards.
- Qué NO se probó: el arreglo de `loadStock` en el navegador (el navegador bloqueó pulsar «Aprobar» en una requisición real de prod; es una carrera por orden de respuestas, no se reprodujo en vivo); «Crear conduce desde esta requisición» con un renglón reemplazado de punta a punta.
- Versión de origen (si se prueba una actualización): 1.238.0
- Resultado: OK con las salvedades de arriba
- Fecha: 2026-11-30
- OK: Xaviel pidió resolver hoy los reportes de «Comentarios y reportes» y los dos hotfixes («lets apply two hotfixes… all needs to be Resuelto today») 2026-11-30
- [x] Build y tests
- [x] Resumir para ronda en prod con el reporte que fallaba
- [x] Avance de despacho de REQ-000191 en prod
- [ ] Stock del modal de aprobación en el navegador tras elegir almacén (verificar con Raykler)
Probado por: Claude Code (sesión asistida) · 2026-11-30
