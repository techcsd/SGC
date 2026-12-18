# Release 1.246.1 — Cierre de la ronda EJ (18-dic-2026): reuniones con IA completas y PDF de documentos legales

- Equipo/tester: Claude (automáticas + navegador local contra sgc-dev como qa_admin)
- Versión de origen: 1.246.0
- Resultado: automáticas y manuales OK; quedan solo casillas físicas
- Probado por: Claude · 2026-12-18
- Fecha: 2026-12-18

## Casillas automáticas / en navegador (hechas)

- [x] **EK2 Pregúntale** En la reunión «Reunión · 17 dic» (dev) la pestaña «Pregúntale» responde con lo que dice la transcripción y cita el minuto [00:00]. _(navegador, edge reunion-preguntar)_
- [x] **EK1 buscar_en_reuniones** La RPC `reunion_buscar_compa('reggaet')` como qa_admin devuelve la reunión y el fragmento del acta. _(navegador + sql/tests/ek1)_
- [x] **EK1 Crons** `reintentar` y `purgar_audio` responden 200 en dev (0 grabaciones atoradas / 0 vencidas). _(net._http_response)_
- [x] **EK3 PDF** Papolo › Documentos legales › «Ver / guardar PDF» arma la página con el contenido real del contrato (nombre, nacionalidad, documento, domicilio) y abre el diálogo de imprimir. _(navegador)_
- [x] Build, guardianes de prebuild y 744 specs en verde.

## Pendiente (físico)

- [ ] Reunión hablada real (10 min con el teléfono) y aprobar el acta.
- [ ] Probar `buscar_en_reuniones` desde Claude Desktop tras reconectar el conector.
- [ ] Subir las skills a Claude de verdad; imprimir y escanear una etiqueta 2×1.
- [ ] Sonia (Legal) aprueba las 4 plantillas antes de usarlas con trabajadores reales.
