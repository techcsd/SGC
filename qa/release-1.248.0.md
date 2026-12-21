# Release 1.248.0 — Ronda EL: reportes por voz, cierre de conduces, etiquetas en lote (21-dic-2026)

- Equipo/tester: Claude (build local + dev)
- Versión de origen: 1.247.4
- Resultado: PARCIAL — faltan las pruebas manuales en el navegador y con impresora (casillas abajo)
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] **Build** `npm run build` pasa (guards, i18n 100 % en/ht). _(local)_
- [x] **Pruebas SQL en dev**: `el3-conduces-cerrar-en-su-momento`, `el4-transferencia-vehiculo`, `el2-reportes-voz` pasan. _(dev)_
- [x] **Edges en dev**: `reporte-desde-voz` (modos servidor/purga) y `agente-vigia` responden 200; tests Deno de `agentes-reglas` y `reporte-voz` pasan. _(dev)_
- [ ] Reporte por voz web CON consentimiento de IA: grabar 20 s, se llena el formulario, se corrige y se envía; en Admin › Comentarios y Reportes sale «Voz», el resumen arriba y el reproductor a 1×/1,5×/2×.
- [ ] Reporte por voz web SIN consentimiento de IA: se envía el audio sin transcribir y el detalle dice «Sin transcripción (sin consentimiento de IA)».
- [ ] Reporte por voz desde la app sin señal: llega luego y el cron lo llena (requiere la app; ver HANDOFF).
- [ ] Inventario › Pendientes de cierre: cerrar 2 conduces de prueba «en su momento» (con fecha y motivo); no cambia el stock; desaparecen de la lista.
- [ ] Requisición pendiente: «Vincular conduce suelto…» dentro de Aprobar; el avance lo cuenta y al confirmar no se despacha de nuevo.
- [ ] Aceptar una transferencia de conduce sin vehículo: sale «Elige el vehículo…» (o usa el asignado al chofer).
- [ ] Personal de obra: «Imprimir etiquetas…», elegir todas las de una obra, copias 2, formato 2×1: **imprimir 3 etiquetas reales en la impresora 2×1** (Xaviel).
- [ ] Hoja de 30 con copias y «empezar en la casilla»; carnets de varias personas (4 por hoja carta).
