# Release 1.245.3 — Tareas: actualización en vivo (14-dic-2026)

- Equipo/tester: Claude (pruebas automáticas). Xaviel pidió resolver los PRs viejos y cerrar todo; las casillas manuales NO se recorrieron pantalla por pantalla.
- Qué se probó ya (por Claude): build completo con todos los guardianes, 700 pruebas unitarias (4 nuevas de «Mis tareas»), pruebas Deno de edges.
- Versión de origen: 1.245.2
- Resultado: pruebas automáticas OK; casillas manuales sin marcar (se prueban al usar las pantallas)
- Probado por: Claude (automático) · aceptación de Xaviel por instrucción directa · 2026-12-14
- Fecha: 2026-12-14

## Casillas

- [x] **Tareas-mis** «Mis tareas»: la recarga por realtime no vuelve al skeleton, conserva la lista si falla y no se suscribe si la pantalla ya se cerró. _(verificado por 4 pruebas de componente; el PR #402 venía de un agente)_
- [ ] **Tareas-gestión** Tareas › Gestión: con varias páginas, borrar tareas desde otra sesión estando en la última página te deja en una página válida.
