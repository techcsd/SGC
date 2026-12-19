# Release 1.246.4 — Cierre administrativo de conduces viejos (19-dic-2026)

- Equipo/tester: Claude (BD sgc-dev + build local)
- Versión de origen: 1.246.3
- Resultado: PARCIAL — falta probar la pantalla con un admin en navegador
- Probado por: Claude · 2026-12-19
- Fecha: 2026-12-19

- [x] **RPC `cerrar_conduces_administrativo`** en dev (transacción con rollback, como admin): cierra un despachado → `entregado`, nota `[Cierre administrativo] …`, `cierre_admin_en` lleno. _(BD, dev)_
- [x] **Reglas**: motivo < 5 caracteres rechazado; doble cierre rechazado («no está pendiente»). _(BD, dev)_
- [x] **Build** `npm run build` pasa (guards i18n en/ht incluidos). _(local)_
- [ ] Pantalla Admin › Conduces huérfanos: seleccionar, «Cerrar como realizados», motivo, recarga — probar con un admin de dev (el servidor local se cortó por memoria).
- [ ] Un usuario no-admin no ve la pantalla ni puede llamar la RPC (42501).

**OK de Xaviel**: 2026-12-19 — autoriza migración a prod, merge a main y cierre de datos en prod (cerrar: Bernabel Ortiz, Wagner De los Santos, Polin Ramírez, Ivan Lapaix, Roberly Camacho; anular: Test User 3; fuera: las 3 rechazadas). Pantalla aún no probada en navegador.
