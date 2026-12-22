# Crons de SGC (pg_cron) — inventario

Todos los `cron.schedule` viven en migraciones (`sql/`) — regla 11 del checklist de
migraciones. **Hora RD = UTC−4, sin horario de verano**, así que la conversión es
estable todo el año (p. ej. `0 12 * * *` = **8:00 AM RD**). `cron.schedule` hace
**upsert por `jobname`**: si dos migraciones registran el mismo nombre, gana la
última que corrió (no se duplica la fila).

Fuente de verdad: `select jobid, jobname, schedule, command, active from cron.job`.
Última verificación contra prod: **09/09/2026** (27 jobs activos, todos en la tabla).

> **BN5a (09/09/2026):** hasta esta fecha, `sgc-incentivo-diario` y
> `outbox-atascados-diario` corrían en prod pero estaban registrados **a mano**
> (uno sin `cron.schedule` en su migración BK4, el otro comentado en BG2). La
> migración `sql/2026-09-09-bn5a-crons-huerfanos.sql` los declara con el mismo
> jobname/schedule/command verificado, para que existan también en el repo.

| jobname | schedule (UTC) | RD | qué hace |
|---|---|---|---|
| weather-sync-obras | `0 */3 * * *` | cada 3 h | clima de las obras |
| chequeo-semanal-almacenes | `0 6 * * 1` | lun 2:00 AM | chequeo de almacenes |
| sgc-aplicar-vencimientos | `0 6 * * *` | 2:00 AM | aplica vencimientos |
| sgc-check-domains | `0 */2 * * *` | cada 2 h | dominios |
| sgc-check-subscriptions | `0 */12 * * *` | cada 12 h | suscripciones |
| sgc-cronograma-avisos | `15 6 * * *` | 2:15 AM | avisos de cronograma |
| sgc-fuel-prices | `0 6 * * 6` | sáb 2:00 AM | precios de combustible |
| sgc-huecos-tracking | `*/5 * * * *` | cada 5 min | huecos de tracking |
| sgc-placas-pp-sweep | `15 6 * * *` | 2:15 AM | barrido de placas/PP |
| sgc-obra-avisos | `20 6 * * *` | 2:20 AM | avisos de obra |
| sgc-obra-avance | `30 6 * * *` | 2:30 AM | avance de obra |
| sgc-purgar-posiciones | `30 4 * * *` | 12:30 AM | purga posiciones GPS (retención) |
| sgc-consolidar-recorridos | `50 3 * * *` | 11:50 PM | consolida recorridos del día |
| sgc-transcribe-audio | `*/10 * * * *` | cada 10 min | transcribe notas de voz |
| sgc-reset-almuerzos | `*/5 * * * *` | cada 5 min | reset de almuerzos |
| sgc-recordar-estados-chofer | `5 * * * *` | cada hora :05 | recuerda estado del chofer |
| sgc-recordar-firma-despachante | `0 */2 * * *` | cada 2 h | recuerda firma del despachante |
| sgc-rutas-estancadas | `0 */2 * * *` | cada 2 h | rutas estancadas |
| sgc-recordatorio-solicitudes-movimiento | `0 12 * * *` | **8:00 AM** | recordatorio de solicitudes de movimiento |
| outbox-atascados-diario | `0 12 * * *` | **8:00 AM** | outbox atascados (BG2) |
| **sgc-preaviso-reporte-semanal-sabado** | `0 22 * * 6` | sáb 6:00 PM | pre-aviso reporte semanal (sin alarma) |
| **sgc-recordatorio-reporte-semanal-dia** | `*/30 13-23 * * 0` | dom 9:00 AM–7:30 PM c/30 min | insistencia dominical CON alarma (ver nota) |
| **sgc-recordatorio-reporte-semanal-noche** | `0 0 * * 1` | dom 8:00 PM | cierre dominical con alarma |
| sgc-reporte-semanal-dia | `10 6 * * *` | 2:10 AM | sweep de avisos del reporte semanal |
| sgc-incentivo-semanal-lunes | `0 14 * * 1` | lun 10:00 AM | informe de incentivo semanal |
| sgc-resumen-operaciones-lunes | `0 11 * * 1` | lun 7:00 AM | resumen semanal de operaciones |
| sgc-incentivo-diario | `0 12 * * *` | **8:00 AM** | informe DIARIO de actividad de choferes (BK4, informativo) |

## Nota BK5 — `sgc-recordatorio-reporte-semanal-dia` NO es un cron duplicado

El apunte BK5 lo reportó como "registrado dos veces con horarios en conflicto que
dispara 22 veces cada domingo". Verificado contra prod: **hay una sola fila**
(jobid 12, `*/30 13-23 * * 0`). `cron.schedule` hace upsert por nombre, así que
la migración `al6` (que lo cambió de `0 12,15,18,21 * * 0` a `*/30 13-23 * * 0`)
simplemente reemplazó a la de `af7-af8`/`ak10` — no quedaron dos.

Y las 22 corridas dominicales **son intencionales** (AL6, "Insistencia DOMINGO
cada 30 min de 09:00 a 19:30 RD con ALARMA"): `recordatorio_reporte_semanal(true)`
sólo alarma a los choferes que **aún no enviaron** la inspección
(`... and not coalesce(c.tiene_reporte, false)`, `al6:41`), y va menguando a
medida que la completan. No es spam ni bug → **no se toca**.

Follow-up abierto (§F BK5): si se quiere que los horarios de **informes y
recordatorios** (política de negocio) sean administrables, mover *sólo esos* a una
tabla de horarios; el resto se queda en migraciones.

---

## Crons nuevos (BR / BO8 — 15/09/2026)

- **`sgc-vehiculos-sin-echada`** — `0 11 * * *` (07:00 RD). `select sgc.avisar_vehiculos_sin_echada()`.
  Vehículos con actividad (uso v2 o ruta) en `dias_actividad_echada` (7) días y **sin echada** en
  `dias_sin_echada_aviso` (10) días → aviso `vehiculo_sin_echada` al módulo Flota. Dedup por
  `avisos_flota.dedup_key` (`sin_echada:<veh>:<IYYY-IW>`, una vez por vehículo/semana). BO §E-4: avisa
  ANTES de que el siguiente choque, en vez de esperar. Declarado en `sql/2026-09-15-br1-combustible-acepta-y-avisa.sql`.
- **`sgc-requisiciones-vencidas`** — `15 11 * * *` (07:15 RD). `select sgc.requisiciones_vencidas_avisar()`.
  Requisiciones con `fecha_necesidad < hoy`, aún abiertas (`pendiente|aprobada|por_despachar|parcial`) y
  sin aviso previo (`aviso_vencida_at is null`) → aviso `requisicion_vencida` al solicitante y al módulo
  Inventario, una sola vez. Declarado en `sql/2026-09-15-br-bo8-requisiciones-vencidas.sql`.

## Crons nuevos (ronda DB — 05/11/2026) — WhatsApp: memoria de grupos

Declarados en `sql/2026-11-05-db2-whatsapp-grupos.sql` §13. Los 4 llaman a la
misma edge (`wa-extract`, `sgc.edge_url('wa-extract')`), distinguiendo tarea por
el body — mismo criterio `net.http_post` + `x-sync-secret`/`infra_sync_secret`
que el resto de esta tabla. Runbook: `docs/WHATSAPP-GRUPOS.md`.

| jobname | schedule (UTC) | RD | qué hace |
|---|---|---|---|
| sgc-wa-extraccion | `*/4 * * * *` | cada 4 min | extrae hallazgos de mensajes de grupo pendientes (`wa-extract`, tarea por defecto) |
| sgc-wa-revisar-latido | `*/5 * * * *` | cada 5 min | dead-man del listener externo (`wa-extract`, `tarea:"revisar_latido"`) — no gasta IA |
| sgc-wa-seguimiento | `0 11 * * 1-6` | 7:00 AM L–S | escalera de recordatorios de hallazgos (`wa-seguimiento`) — DL4; gate `envio_automatico_activo('wa_recordatorios')`, sembrada **apagada** |
| sgc-wa-recap-diario | `0 22 * * 1-6` | 6:00 PM L–S | recap diario por grupo con PDF por correo (`wa-recap`, `tarea:"dia"`) — DL5; gate `wa_recap_diario`, sembrada **apagada** |
| sgc-wa-recap-semanal | `30 22 * * 6` | sábado 6:30 PM | recap semanal por grupo con PDF por correo (`wa-recap`, `tarea:"semana"`) — DL5; gate `wa_recap_semanal`, sembrada **apagada** |

> **DL5 (10-nov-2026) — resuelto el problema de huso horario de la ronda DB:**
> `sgc-wa-resumenes-diarios`/`sgc-wa-resumenes-semanales` (ventana fija en UTC,
> corría de madrugada en hora RD) se **retiraron** (`cron.unschedule`,
> `sql/2026-11-10-dl5-wa-recap.sql`) y se reemplazan por los 3 crons de arriba.
> `wa-extract` sigue respondiendo `{"tarea":"resumenes_dia"|"resumenes_semana"}`
> con `{ok:true, deprecado:true}` un ciclo (no se borró el código, por si algo
> externo lo sigue llamando) — se puede quitar ese código en la próxima ronda.

Más dos crons de retención, mismo archivo: `sgc-wa-purgar-mensajes-grupo`
(`20 8 * * *` → 4:20 AM RD, borra mensajes+media >180 días) y
`sgc-wa-purgar-eventos` (`25 8 * * *` → 4:25 AM RD, borra eventos >60 días).

## Crons de la ronda EL (21-dic-2026) — reportes por voz

| jobname | schedule (UTC) | RD | qué hace |
|---|---|---|---|
| reporte-voz-servidor | `*/5 * * * *` | cada 5 min | `reporte-desde-voz` modo `servidor`: transcribe, resume y llena **solo lo vacío** de los reportes de voz que llegaron sin transcribir (app sin señal). Lote de 5; respeta el tope diario de costo. |
| reporte-voz-purga | `30 8 * * *` | 4:30 AM | `reporte-desde-voz` modo `purga`: borra (Storage API) el audio de reportes resueltos/descartados hace más de 90 días; la transcripción se queda. |

Ambos usan `x-sync-secret` (vault `infra_sync_secret`) y `sgc.edge_base_url()` — sin ref ni secret hardcodeados.

## Crons de la ronda EK (18-dic-2026) — agentes personales y calendario

| jobname | schedule (UTC) | RD | qué hace |
|---|---|---|---|
| agente-personal-motor | `*/5 * * * *` | cada 5 min | llama a la edge `agente-personal` `{modo:'motor'}`: recordatorios vencidos, entregables por vencer/atrasados, preguntas entre agentes, reportes que tocan, aviso previo de eventos. Gate `envio_automatico_activo('agentes_personales')` (dev nace apagada). |
| agente-personal-conciliar | `*/15 * * * *` | cada 15 min | `sgc.agente_entregas_reconciliar()`: re-barre las tablas de origen por si un trigger detector falló y marca atrasadas. Sin gate (solo mantiene datos). |
| agente-personal-generar | `10 8 * * *` | 4:10 AM | `sgc.agente_entregas_generar(hoy, hoy+7)` + retención (hechos y entregas 180 días; preguntas y recordatorios cerrados 90; informes 180). |
| calendario-sync-respaldo | `*/5 * * * *` | cada 5 min | `calendario-sync` `{modo:'cron'}`: sincronización incremental del espejo de Google (respaldo del aviso de cambios). Gate `envio_automatico_activo('calendario')`. |
| calendario-canales-renovar | `20 7 * * *` | 3:20 AM | `calendario-sync` `{modo:'renovar'}`: renueva los canales `events.watch` que vencen en < 36 h. |
| calendario-retencion | `40 8 * * *` | 4:40 AM | purga eventos con más de 90 días de pasado. |

## BU1 — Crons por entorno (regla: ningún cron escribe ref ni secret)

Desde BU1, ningún `cron.job.command` ni función lleva el ref del proyecto ni un secreto literal:
- La URL base de las edges sale de `sgc.config_entorno.edge_base_url` (distinta por entorno) vía **`sgc.edge_url(slug)`**.
- El secreto de sincronización lo lee **`sgc.sync_secret()`** del Vault local (`infra_sync_secret`).
- Los 29 jobs se re-declaran en `sql/2026-09-18-bu1-crons-por-entorno.sql` (upsert por jobname) usando `edge_url()`.
- **Post-paso obligatorio tras aplicar en un entorno:** `node scripts/set-config-entorno.mjs --env <dev|prod>`.
- `dev-fix-crons.mjs --env dev` = red de seguridad si algún cron quedara con el ref de prod escrito.

`diff-esquema.mjs` compara `cron.job.command` normalizando el ref; da 0 cuando prod y dev corren la misma migración.

## `alquiler-avisos` (EM10d, 22-dic-2026)
`0 22 * * *` (22:00 UTC = 6:00 p. m. hora RD) → `select sgc.alquiler_avisos()`. Avisa a quien opera una máquina alquilada que **falta el reporte de hoy** (no domingos) y a la gestión de alquiler de los contratos con **días «por revisar» de más de 48 h** (uno por contrato). Tipo de aviso `alquiler`; ruta `/alquiler?id=<contrato>`.
