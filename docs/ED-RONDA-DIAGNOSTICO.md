# Ronda ED (01-dic-2026) — diagnóstico y estado (lead)

## ED7/ED8 — pantallas lentas (medición solo-lectura, prod)
- `pg_stat_statements` (prod): el mayor consumo total es Realtime (`SELECT wal->>…`, 15,4 M llamadas, ~130 000 s acumulados, media 8,5 ms). Le siguen crons: `detectar_huecos_tracking` (33 k llamadas, media 134 ms, máx 10 s), `odoo_sync_disparar` (21 k, máx 9,7 s) y `pg_timezone_names` (media 905 ms).
- Las RPC de arranque del shell (`mis_preferencias`, `mis_firmas_pendientes`, `mis_rutas_hoy`, conteos de conduces/entregas, `mis_notif_operativas`) tienen media 40-120 ms pero **máximos de 3-8 s**: picos por contención en la base (mismas ventanas), no consultas lentas por sí mismas.
- `proveedores_transporte_listado` ejecuta en ~48 ms (plan con índices). La lentitud percibida NO está en la consulta: hay picos de la BD y espera de conexión. Aplicado: tope de 12 s + `app-error-state` con «Reintentar» (`conTope`, `proveedores-transporte`).
- Advisors de rendimiento (prod): 395 FK sin índice (INFO), 186 políticas permisivas múltiples (WARN), 8 `auth_rls_initplan` (WARN: `sgc.empresa`, `sgc.modulo_orden`, `web.leads`×2, `web.job_applications`×2, `web.site_settings`, `sgc.reportes_usuario_adjuntos`), 3 índices duplicados (quitados en dev: `2026-12-01-ed-indices-duplicados.sql`).
- NO medido (requiere navegador con sesión): cascada de red por pantalla y tamaño de JS inicial; no se declara «mejorado» sin esas cifras. Pendiente recomendado: (1) revisar por qué el cron de tracking/odoo-sync coincide con los picos; (2) agrupar las RPC de arranque del shell en una sola; (3) medir Realtime por tabla publicada.

## ED11 — Transferencias pendientes
Causa: la migración `2026-10-30-de4-transferencias.sql` está aplicada en dev pero **NO en prod** (la función `transferencias_pendientes_flota` no existe allí). Solución: aplicar esa migración a prod con la liberación (regla 18). UI corregida: el error ya no se pinta como «No hay transferencias».

## ED16 — barrido «error + vacío»
Heurística detecta ~105 plantillas con `@if (error())` suelto y estado vacío aparte (muchas ya excluyen el error por otra vía). Corregidas: Transferencias, Nómina, Proveedores de transporte, Artículos/Categorías. Candidatos: ver `scripts` del barrido en el informe de la ronda.

## ED10 — combustible
Falsa alarma confirmada: última echada registrada en prod 30-nov; última importada 14-sep (198 importadas; 19 registros en 30 días).
