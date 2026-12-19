# Calendario (EK2, 18-dic-2026)

Espejo **de solo lectura** del Google Calendar de cada persona, más lo que el SGC ya sabe (reuniones, fechas límite, mantenimientos, vencimientos) y lo de su agente (recordatorios, entregas). **El SGC no escribe nada en Google** (alcance `calendar.readonly`).

## Piezas
| Pieza | Detalle |
|---|---|
| Tablas | `sgc.calendario_cuentas` (estado `pendiente / conectado / no_empresa / sin_permiso / error`, `sync_token`, canal de aviso, último sync) y `sgc.calendario_eventos` (título, lugar, inicio/fin, todo el día, privado, Meet, asistentes). Migración `sql/2026-12-18-ek2-calendario-espejo.sql` (reversa y prueba incluidas). |
| Privacidad | Los eventos solo los ve **su dueño** (ni el administrador). El admin ve solo el estado de conexión. Los eventos privados/confidenciales se guardan como «Ocupado», sin lugar, asistentes, organizador ni enlace. `sync_token` y `canal_*` no son legibles desde el cliente. |
| Sincronización | Edge `calendario-sync` (`x-sync-secret` para `cron/usuario/renovar`; JWT del usuario para `ahora`). Incremental con `syncToken`; si Google responde 410 se hace una sincronización completa de −30/+180 días. `singleEvents=true` para que una serie semanal caiga dentro de la ventana. |
| Al día «en todo momento» | (1) Aviso de cambios de Google (`events.watch`) → edge `calendario-webhook` (verifica el token del canal en tiempo constante y sincroniza a esa persona); (2) cron de respaldo cada 5 min; (3) botón «Sincronizar ahora». Canales renovados a diario. Google aceptó la dirección del webhook de dev sin verificar dominio; **en prod falta comprobarlo** (si lo rechaza queda el cron). |
| Quién tiene espejo | Solo cuentas `@constructorasd.com` con cuenta real de Google. El resto queda `no_empresa` (ve solo SGC + agente) o `sin_permiso` (correo de la empresa sin cuenta de Google: p. ej. usuarios QA). Prod: 39 de 53 usuarios reales tienen correo de la empresa. |
| Contrato para la app | `calendario_mi_estado()` y `calendario_mis_eventos(p_desde, p_hasta)` (juntan las capas `google`, `sgc` y `agente`; ventana máx. 200 días, 1000 filas; cada fuente aplica su propia RLS). «Sincronizar ahora» = `functions.invoke('calendario-sync', {modo:'ahora'})`. |
| Pantalla | `/calendario` (todo usuario): Día / Semana / Mes / Agenda, capas Google (azul) / SGC (naranja) / Mi agente (verde). Reuniones › «Mi calendario de Google» lee del espejo y conserva «Llevar al SGC». |
| Crons | `calendario-sync-respaldo`, `calendario-canales-renovar`, `calendario-retencion` (ver `docs/CRONS.md`). Familia `calendario` de `envios_automaticos` (dev nace apagada). |

## Decisiones y pendientes
- Eventos «transparentes» (feriados, ubicación de trabajo) se muestran; solo `private`/`confidential` pasan a «Ocupado». Las invitaciones rechazadas se omiten y los eventos cancelados se borran del espejo.
- La cuenta delegada de dev (`GOOGLE_CALENDAR_DELEGATED_USER_DEV` = `minutas@`) no existe en el Workspace: solo afecta a la edge de escritura `reuniones-calendar`, que esta ronda no usa.
- Capas `tarea` y `póliza` verificadas por SQL pero sin datos reales en las pruebas de dev.
- Dato nuevo de personas: ver `docs/DATOS-Y-TERCEROS.md` § Ronda EK (revisar política de privacidad y formularios de tienda).
