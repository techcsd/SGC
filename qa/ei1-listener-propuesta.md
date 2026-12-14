# EI1 · Fase L — cambios al listener (`csd-wa-listener`)

Rama local: `feature/ei-vincular-desde-sgc` (repo `C:\Users\xavie\Desktop\X Dev\dev\csd-wa-listener`), **sin commit ni push, sin desplegar**. Xaviel actualiza la laptop (ver PLAN).

## Hecho (typecheck limpio, 87/87 pruebas `vitest`)
1. `src/core/types.ts`: `AdapterState.qr?: string`.
2. `src/adapter/whatsapp-web-adapter.ts`: el evento `qr` de whatsapp-web.js pasa el texto del QR al estado `esperando_qr`.
3. `src/main.ts`: al recibir `esperando_qr` + `qr`, envía al SGC `evento` con `codigo='codigo_vinculacion'`, `host` y `detalle {qr, vence_en_s: 60}` (cada vez que WhatsApp rota el QR). **Nunca se escribe en logs.** El SGC lo guarda solo en `sgc.wa_vinculacion` (1 fila por equipo, vence a los 60 s, visible solo para admin/Tecnología) — ver `sql/2026-12-14-ei11-alertas-listener.sql` y `wa-ingest`.
4. `src/core/heartbeat.ts` + `main.ts`: el latido lleva `desde` (cuándo entró en el estado actual) → «desde hace N días» en la pestaña Estado.

## No hecho (queda para el siguiente turno de la laptop)
- **Código de 8 letras (emparejamiento por teléfono):** whatsapp-web.js lo ofrece con `requestPairingCode(telefono)`, pero requiere decidir el número y cambia el flujo de arranque; por ahora solo QR. El SGC ya tiene el campo `codigo` listo.
- **Seguir en `esperando_qr` tras un `LOGOUT`:** hoy `ReconnectManager` se detiene (disciplina anti-baneo, DB-L5). Reiniciar el cliente tras un LOGOUT para obtener un QR nuevo es una decisión de riesgo (WhatsApp ya cerró la sesión dos veces seguidas el 9 y 10-nov); no lo cambié sin tu OK. Mientras tanto, si el proceso está vivo y en `esperando_qr` (como ahora en prod), el QR sí llega al SGC.
- **`npm run doctor`:** avisar si la laptop tiene suspensión activa o falta la tarea programada (`scripts/doctor.ts` + `install-windows.ps1`).

## Pasos físicos de Xaviel (no los puede hacer código)
1. En la laptop: `git pull` de esta rama, `npm run build`, reiniciar la tarea programada.
2. Entrar al SGC › Tecnología › Compa en WhatsApp › Estado, y escanear el QR desde el teléfono del número 829-619-1631 (WhatsApp › Dispositivos vinculados › Vincular).
3. Una máquina que no se duerma (laptop dedicada, enchufada, `scripts\install-windows.ps1`).
4. Riesgo: si WhatsApp vuelve a cerrar la sesión por LOGOUT, es el cliente no oficial siendo rechazado; solo la API oficial lo evita.
