# Release 1.244.2

- Equipo/tester: Claude, por encargo de Xaviel (prueba SQL en dev como admin real + navegador real con Playwright contra dev)
- Qué se probó: `sgc.dashboard_resumen()` contra las consultas sueltas que reemplaza (25 piezas presentes y conteos iguales, con y sin «datos de prueba»); `/dashboard` cargando contra dev (108 → 86 peticiones medidas con `scripts/qa/medir-carga.mjs`); typecheck, build y tests unitarios.
- Versión de origen: 1.244.1
- Resultado: OK en lo probado; falta ojo humano comparando los números del Dashboard con los de antes en un rol que no sea admin
- Probado por: Claude (por encargo de Xaviel) · 2026-12-09
- Fecha: 2026-12-09

## Casillas

- [x] **Dashboard (admin)**: abre y muestra los mismos indicadores; la prueba SQL confirma que cada total coincide con la consulta directa (artículos, stock, órdenes, empleados, proyectos, vehículos, mantenimientos, solicitudes, entregas, avisos de flota, bitácoras, ausencias, movimientos de 7 días).
- [ ] **Dashboard con otro rol** (inventario, flota, chofer): los números deben ser los de siempre. La función corre con los permisos de quien entra (no con permisos de sistema), pero no se probó con un usuario real de esos roles.
- [x] **Si falla**: si la función no existe o falta una pieza, el Dashboard usa las consultas de siempre (camino de respaldo).
