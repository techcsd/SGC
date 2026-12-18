# QA — release 1.247.0 (ronda EK: agentes personales, calendario, CSD Chat)

Registro de prueba humana (lo exige `release-check`). **Marca cada casilla tú, en dev.sgcconstructorasd.com**, con dos usuarios QA de roles distintos (p. ej. Ingeniero de Campo y Gerente de Proyectos). En dev la familia `agentes_personales` nace **apagada**: enciéndela en Tecnología › Envíos automáticos para probar y vuelve a apagarla.

## Agentes personales
- [x] `/mi-agente` abre para cualquier usuario; muestra contadores, «Lo que te toca entregar», recordatorios, preguntas, reportes, memoria y ajustes.
- [ ] Crear un recordatorio con hora (texto y repetición diaria): llega a su hora a la campana, al push y al chat «Mi agente», con Hecho / En 1 hora / Mañana.
- [ ] Escribir «recuérdame mañana a las 8 llamar al proveedor» al chat «Mi agente» y a Compa (texto y voz): crea el recordatorio correcto (no una «memoria»).
- [ ] Subir una bitácora (parte diario) como Ingeniero de Campo: «Bitácora diaria» pasa sola a *entregado* (sin tocar nada).
- [ ] Dejar una entrega vencer: avisa a la persona una sola vez, en un solo mensaje agrupado, y a quien la espera.
- [ ] Pregunta entre dos usuarios QA: A le pregunta a B por la bitácora de hoy → responde solo si A puede ver esa obra; si no, «No tengo permiso para decirte eso.»; sin datos, le pregunta a B e insiste (máx. 3).
- [ ] Horas de silencio: un recordatorio a las 8 p. m. no suena hasta las 6:30 a. m.; algo que vence en menos de 1 h sí.
- [ ] Reportes: resumen de la mañana / del día / Mi semana (PDF) / Mi equipo (jefe) llegan a «Mi agente».
- [ ] El administrador **no** ve los recordatorios ni la conversación de otra persona.
- [ ] Admin › Agentes por rol: agregar/editar/desactivar un entregable, confirmar una «Propuesta», cambiar el tope; el rol «Ingeniero de Campo» muestra su costo del mes.

## Calendario
- [ ] `/calendario` muestra tu Google (usuario con cuenta real), SGC y Mi agente; capas se filtran; privados salen como «Ocupado».
- [ ] Cambiar un evento en Google se refleja en menos de 1 minuto (o con «Sincronizar ahora»).
- [ ] Usuario con correo que no es de la empresa: aviso claro, ve SGC + agente.
- [ ] Reuniones › «Mi calendario de Google» carga rápido y «Llevar al SGC» sigue funcionando.

## Chat y CSD Chat
- [ ] Conversación «Mi agente» fija arriba de `/mensajes`; no aparece en «Nuevo chat»; mensajes del agente se ven distintos y cuentan como no leídos.
- [ ] «Abrir CSD Chat» abre `chat-dev.sgcconstructorasd.com` (cuando esté desplegada la PWA — repo csd-app, PROMPT-175) y `/instalar` muestra «Instalar CSD Chat».
- [ ] Aviso de mensaje: con CSD Chat instalado llega a CSD Chat y **no** a CSD App; sin CSD Chat llega a CSD App (prueba real con push; en dev el push solo sale a tokens de la lista permitida).

## Compa y conector Claude
- [ ] Compa: «recuérdame…» → recordatorio; «recuerda que prefiero…» → memoria; «¿qué tengo pendiente por entregar?», «¿qué tengo hoy?», «¿quién de mi equipo no ha entregado?», «pregúntale a <nombre> si ya mandó la requisición».
- [ ] Conector de Claude Desktop: las mismas herramientas (`crear_recordatorio`, `mis_entregables`, `mi_agenda`…), con los permisos de la persona.

## Verificado por Claude en dev (18-dic-2026, usuario QA tecnología, navegador) — NO sustituye la firma humana
- `/mi-agente`, `/calendario` y `/mensajes` abren con el deploy de `dev` (PR #482); `/calendario` muestra el aviso claro «correo sin permiso» para un usuario sin cuenta Google.
- Recordatorio creado desde `/mi-agente` (con hora): llegó a su hora (cron de 5 min) a la campana y al chat «Mi agente», con «Respóndeme hecho / en 1 hora / mañana»; la pantalla ofrece Fèt / +1 h / Mañana.
- Chat «Mi agente»: «recuérdame mañana a las 8 …» crea el recordatorio correcto («Listo. Te lo recuerdo mañana a las 8:00 a. m.»).
- `/admin/agentes-rol` responde 403 a un usuario no admin (correcto). **Sin probar:** panel admin con un admin real, push real, voz, Compa, conector, dos usuarios QA (preguntas/permisos), horas de silencio en pantalla, CSD Chat instalado, usuario con correo externo.
- Datos de prueba borrados y familias vueltas a apagar en dev.

## Hechos por pruebas automáticas (no requieren casilla)
SQL: `ek1-agentes-personales.test.sql`, `ek2-calendario-espejo.test.sql`. Deno: reglas del motor, informes, herramientas, calendario, push por producto, CORS. Evals de Compa en dev: 26/27 (ver HANDOFF).

Probado por: Claude Code (verificación parcial en dev, solo lo listado arriba; envío a prod por instrucción expresa de Xaviel) · 2026-12-18
