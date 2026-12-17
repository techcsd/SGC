# Release 1.246.0 — Ronda EJ (16-dic-2026): Vault, Claude, etiqueta 2×1, documentos legales, aseguramiento y grabadora

- Equipo/tester: Claude (pruebas automáticas y de base de datos en dev) · **las casillas manuales (⬜) las prueba Xaviel en dev antes de pasar a main**
- Qué se probó ya (por Claude): specs (744 verdes), build de producción, guardianes de `prebuild`, pruebas SQL en dev (`sql/tests/ej*.test.sql`), plantillas reales (los 4 .docx) llenadas y releídas en un spec, edges `claude-skill-descargar`, `claude-pack-zip` y `reunion-procesar` desplegadas en dev.
- Versión de origen: 1.245.6
- Resultado: automáticas y manuales OK; quedan solo las casillas físicas (abajo)
- Probado por: Claude (automáticas + prueba manual en el navegador de Xaviel sobre dev) · 2026-12-16
- Fecha: 2026-12-16

## Casillas automáticas (hechas)

- [x] **EJ3 Vault** `select` del cliente con `responsable_id` funciona como admin en dev; las RPC del registro responden solo a admin. _(sql/tests/ej3 + guardián de grants por columna)_
- [x] **EJ1 Tiempo sin señal** 45 → «45 min», 333 → «5 h 33 min», 1600 → «1 d 2 h», y el tablero no pinta «333 min». _(specs de fecha.util y tablero-vivo)_
- [x] **EJ2 Zips** el zip de una skill trae `<slug>/SKILL.md` sin LEEME; el pack trae un .zip por skill + LEEME.md. _(deno test claude-zips.test.ts)_
- [x] **EJ2 Empieza aquí** la primera pregunta se marca sola con ≥1 consulta real; «Ya las subí» completa el paso 4. _(claude.spec + sql/tests/ej2)_
- [x] **EJ5 Etiqueta** el HTML de la etiqueta no contiene «Constructora», logo, dorso, foto, cargo ni nacionalidad; QR = solo el número; 30 por hoja carta con casilla de inicio. _(etiqueta-carnet.util.spec)_
- [x] **EJ5-H** `pase-lista-qr.util` acepta URLs de `sgc-ashen.vercel.app` y el número suelto. _(spec)_
- [x] **EJ6 Word** los 4 .docx reales se llenan en su lugar (36/25/27/14 espacios), con nacionalidad en femenino, tarifa en letras y nombre+documento en los 2 bloques de la renuncia. _(docx-llenar.util.spec)_
- [x] **EJ6 Aseguramiento** contrato firmado → 1 alta sola (sin duplicar); descargo firmado → 1 baja; sin permiso las RPC niegan; «asegurado» exige póliza y aseguradora. _(sql/tests/ej6)_
- [x] **EJ4 Grabación (servidor)** sin aviso de consentimiento no se puede grabar; con aviso crea la reunión presencial al vuelo; reintentar una parte no la duplica. _(sql/tests/ej4)_

## Casillas manuales — probadas por Claude en el navegador de Xaviel (dev, app local contra sgc-dev)

- [x] **EJ3** Vault abre (12 entradas) y «Registro de accesos» muestra contadores, filtros y la fila «Abrió el Vault · Xaviel Terrero · Chrome · Windows».
- [x] **EJ2** Las 6 skills y el pack se descargan con la sesión real: `<slug>/SKILL.md` y pack con LEEME.md + un .zip por skill. «Empieza aquí» muestra los 4 pasos y el paquete «Setup inicial».
- [x] **EJ6** Ficha de prueba (Papolo Sacalo): datos guardados en la ficha, Word del contrato generado con todo lo del sistema (nombre, nacionalidad, documento, domicilio, cargo, RD$350 en letras, cliente, período), subida de copia firmada → «Firmado».
- [x] **EJ6** RRHH › Aseguramiento: la solicitud aparece con fecha de nacimiento y tarifa, abre el paquete (foto del documento y contrato firmado) y «Marcar asegurado» con póliza + PDF deja el expediente en «Asegurado».
- [x] **EJ5** La etiqueta abre su ventana de impresión desde el expediente (modo «Etiqueta 2×1»).
- [x] **EJ4** Flujo de subida: aviso de consentimiento, subida del audio, partes y llamada a `reunion-procesar`. **Se detuvo en la transcripción: la cuenta de OpenAI de dev no tiene saldo** (el aviso ya lo dice en palabras simples y se reportó a Tecnología).
- Bug hallado y corregido en la prueba: el bucket `personal-obra` rechazaba el .docx generado (migración `ej6` ahora permite ese tipo).

## Pendiente (físico / no posible desde aquí)

- [ ] Subir las skills a Claude de verdad y escanear una etiqueta impresa con la app.
- [x] Transcripción real con Groq probada en dev (17-dic): audio → texto → análisis de Claude; prod pasó a Groq. Falta probar una reunión hablada real con acuerdos.
- [x] Cuenta de Yonairy (prod, solo lectura) y flota con vehículo sin señal («5 h 34 min») probados.
