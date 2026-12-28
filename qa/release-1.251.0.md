# Release 1.251.0 — Pendientes de PROMPT-178 (28-dic-2026)

- Equipo/tester: Claude, contra dev
- Versión de origen: 1.250.0
- Resultado: OK en lo marcado; lo sin marcar no se probó
- Probado por: Claude · 2026-12-28
- Fecha: 2026-12-28

OK: Xaviel autorizó el 2026-12-28 construirlo y publicarlo («sure, do it, and push all to prod»).

## Verificado
- [x] `npm test`: 846 pruebas; Deno (funciones, sin chequeo de tipos): 749. Evals de Compa: 51.
- [x] SQL em23, em24 y em25 en dev; prueba de em23 con reversión.
- [x] Funciones `mcp`, `assistant`, `agente-personal` y `claude-borrador` desplegadas en dev; responden y rechazan sin sesión.
- [x] App local contra dev: tarjeta del agente (detalle y botón «Ir»), filtro de calendario, filtros de conduces, Alquiler y Requisiciones cargan; sin errores de página.

## Sin probar (humano)
- [ ] Un informe generado por el agente de verdad (se probó con una tarjeta insertada a mano).
- [ ] Las tres correcciones pedidas desde Claude y la confirmación dentro del chat.
- [ ] Aviso SGC/Odoo con una requisición real.
- [ ] Botón «Confirmo» e impresión del estado de cuenta (dev no tiene contratos).
- [ ] App móvil y CSD Chat mostrando el texto del informe.
- [ ] Texto en Kreyòl.
