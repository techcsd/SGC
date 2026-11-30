# Release 1.236.1
- Equipo/tester: Claude Code (sesión de la ronda EC, PROMPT-160) con instrucción de Xaviel
- Qué se probó: sobre `dev` ya fusionado (#371–#379 + agente #380), app local apuntando al backend de dev (`fzfrnrvndzrjwyvdpkgg`) con el usuario QA de Tecnología:
  - Descarga de fotos (EC1): Playwright Chromium y Firefox contra Storage simulado — descarga con nombre, sin ventanas, con `fetch` bloqueado, firma vencida (6/6).
  - Dashboard (EC2/3/4/11): ocultar/mostrar cada sección y persistencia tras recargar (respuesta del servidor), Flota en vivo con 1, 2 y 5 vehículos, retícula con Google Maps bloqueado, todos sin señal — Chromium y Firefox.
  - Cabecera animada (EC5): 22 pantallas con la variante correcta, 40 px, sin scroll horizontal ni título tapado; movimiento reducido; preferencia apagada/encendida — Chromium y Firefox.
  - `npm run build` con todos los guards, `npm test` (552 pasados), Deno edge (603 pasados, 0 fallos).
  - Edges `odoo-api` v55 y `odoo-sync` v43 desplegados a dev; las 3 migraciones nuevas están en el ledger de dev.
- Versión de origen (si se prueba una actualización): 1.234.0 (main)
- Resultado: OK, con un hallazgo corregido durante la prueba: la animación de cabecera se perdía en ~1 de 2 corridas de Firefox porque el observador dejaba de vigilar a los 4 s (#379; con el arreglo 3/3). En corridas completas seguidas hubo fallos intermitentes que cambian de prueba y navegador y ocurren en el login (`waitForURL **/dashboard`) o por estado dejado por una corrida abortada (la prueba ahora lo restaura); cada prueba pasa al correrla sola.
- Fecha: 2026-11-30
- OK: Xaviel autorizó llevar a prod si las pruebas en dev salían bien («haz release, bump, push y todo a dev, prueba tú mismo. y si todo sale bien envía a prod») 2026-11-30
- No probado: Odoo real (flujos de #372/#373/#374 solo con pruebas automáticas y revisión de diff), descarga contra el Storage real, tema oscuro real de la app, la key de Google Maps de prod, otra sesión del mismo usuario viendo lo mismo en el Dashboard, traducciones `ht` (escritas a máquina, requieren revisión humana).

- [x] Build y tests (build con guards, ng test 552, Deno 603/0)
- [x] Descarga de fotos — Playwright Chromium y Firefox (Storage simulado)
- [x] Dashboard: ocultar/mostrar, persistencia, Flota en vivo 1/2/5 — Chromium y Firefox contra dev con login
- [x] Cabecera animada: 22 pantallas — Chromium y Firefox contra dev con login
- [ ] Odoo real (conduces 372/373/374), tema oscuro real, key de Maps de prod
Probado por: Claude Code (sesión asistida, ronda EC) · 2026-11-30
