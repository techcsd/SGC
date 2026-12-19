# EK F0.4 — Calendario espejo de Google: hallazgos (dev, 18-dic-2026)

Sondeo con script desechable (no commiteado), cuenta de servicio de dev, scope `calendar.readonly`. No se imprimieron valores de secretos ni contenido de eventos (solo conteos).

## 1. Token y sincronización incremental
- `GOOGLE_CALENDAR_DELEGATED_USER` de dev = `minutas@constructorasd.com`: **ese correo NO existe en el Workspace** (`invalid_grant: Invalid email or User ID`). No afecta a EK2 (cada persona es su propio `sub`), pero `reuniones-calendar` (escritura) depende de ese usuario: revisar antes de usarlo en dev.
- `tecnologia@`, `fscheker@`, `rcabrera@` (@constructorasd.com): token OK, `events.list` sobre `primary` OK.
- Lista completa sin ventana: 16 / 167 / 74 eventos (1 página). Con `timeMin` también devuelve `nextSyncToken`, y ese token funciona en la incremental **sin** `timeMin` (con `syncToken` + `timeMin` Google responde 400: no se pueden mezclar).
- `singleEvents=true` + `timeMin/timeMax` (-30/+180 d) + `showDeleted=true`: devuelve `nextSyncToken` y la incremental con los mismos `singleEvents/showDeleted` responde 200 (0 cambios). Decisión: **singleEvents=true** (una serie semanal queda como ocurrencias reales; con false quedaría anclada a su primer día).
- Incremental sin cambios: 200, `items: 0`, nuevo token.
- Token inválido: **410 `fullSyncRequired`**. Plan implementado: limpiar `sync_token`, completa -30/+180 d, y barrer los eventos de la ventana que Google ya no devuelve.

## 2. Delegación de dominio para otras personas
- Cubre a todas las personas **reales con cuenta en el Workspace** (probadas 3, todas OK).
- Las cuentas `qa_*@constructorasd.com` de dev (5, `es_prueba=false`) **no existen en Workspace** → `invalid_grant` → quedan `sin_permiso` (clasificado así a propósito; el cron no las reintenta). Ojo: si en prod hay usuarios con correo @constructorasd.com sin cuenta Google real, caerán igual en `sin_permiso` (visible para el admin en el estado de la cuenta).
- Conteo dev: 8 con correo @constructorasd.com (3 reales con Google + 5 `qa_*`). Prod (ya conocido, no repetido): 39/53.

## 3. Push (`events.watch`)
- Edge mínima `calendario-webhook` desplegada en dev (verify_jwt=false, responde 200).
- **Google ACEPTA** `https://fzfrnrvndzrjwyvdpkgg.supabase.co/functions/v1/calendario-webhook` **sin verificación de dominio** (200). Expiración por defecto: **168 h (7 días)** si no se manda `ttl`. `channels.stop` → 204.
- Por eso se implementó el canal push completo, con el cron de 5 min como respaldo y renovación diaria de canales con < 36 h. Si Google rechazara el canal, se difiere 6 h (marcador en `canal_expira`) y queda solo el respaldo.
- ⚠ Prod: el dominio del webhook es `jeeqhgccqefbqilntcpu.supabase.co`; probar `events.watch` allí al promover (es lo único no verificado en prod).

## 4. Verificado de punta a punta en dev
cron (8 cuentas: 3 conectadas, 5 sin_permiso) · incremental · webhook (token malo 403, canal desconocido 200, `sync` 200, `exists` dispara sync) · 410 → completa · renovación de canal (nuevo canal, viejo detenido) · privados guardados como «Ocupado» sin fuga de lugar/enlace/organizador/asistentes · `calendario_mi_estado()` y `calendario_mis_eventos()` como usuario real (capas google/sgc/agente). Canales de prueba detenidos y limpiados al final.
