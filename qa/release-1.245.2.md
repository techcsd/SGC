# Release 1.245.2 — Estado de Compa y revisión Kreyòl (14-dic-2026)

- Equipo/tester: Claude (pruebas automáticas) + Xaviel (probó en vivo el vínculo de Compa con el código de 8 letras). Xaviel pidió que Claude hiciera el release por su cuenta; las casillas manuales NO se recorrieron pantalla por pantalla.
- Qué se probó ya (por Claude): build completo con todos los guardianes, 696 pruebas unitarias, verify-i18n (0 fallos), pruebas de la edge y del listener (92).
- Versión de origen: 1.245.1
- Resultado: pruebas automáticas OK; Compa quedó conectado el 14-dic 19:20 UTC
- Probado por: Claude (automático) · Xaviel (vínculo de Compa en vivo) · 2026-12-14
- Fecha: 2026-12-14

## Casillas

- [x] **Compa-vínculo** Tecnología › Compa en WhatsApp › Estado: con el equipo esperando, el código de 8 letras llegó a SGC y el teléfono lo aceptó; el equipo quedó «conectado». _(probado en vivo por Xaviel el 14-dic)_
- [ ] **Compa-estado** Abrir la pestaña Estado mientras el equipo está desconectado y reiniciarlo: al pasar a «esperando» aparece el QR/código sin recargar la página.
- [ ] **Kreyòl** Cambiar el idioma a Kreyòl y abrir Pase de lista, Personal vetado, el carnet y Revisar en Odoo: textos coherentes («Kat», «Sedil», «achive»).
