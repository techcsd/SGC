# EH13 — peticiones por pantalla (08-dic-2026)

Medido con `scripts/qa/medir-carga.mjs` contra servidor local (`ng serve`, build de desarrollo) apuntando a la BD de **dev**, usuario `qa_admin`. Cuenta TODAS las peticiones (incluye módulos JS del servidor de desarrollo, que en producción van empaquetados), no solo las de Supabase.

| Ruta | Línea base | Después |
|---|---|---|
| /dashboard | 122 | 108 |
| /inventario/requisiciones | 42 | 28 |
| /inventario/salidas | 56 | 38 |
| /inventario/articulos | 42 | 28 |
| /inventario/stock-odoo | 38 | 25 |
| /flota/vehiculos | 57 | 42 |
| /flota/combustible | 70 | 32 |
| /compras | 40 | 26 |
| /proyectos | 44 | 30 |
| /tecnologia/cotizaciones | 41 | 27 |
| /tecnologia/proveedores | 39 | 25 |
| /tecnologia/compras | 38 | 24 |
| /tecnologia/compras/nueva | 41 | 27 |
| /tecnologia/odoo-sync | 40 | 26 |
| /inventario/oficina | 52 | 38 |

## Qué se cambió
- **`sgc.shell_contadores()`** (migraciones `eh13` + `eh13b`): los contadores del menú (≈13 llamadas separadas) llegan en UNA, con la RLS del usuario. Si una pieza falla o la RPC no existe, el cliente la pide aparte como antes. Los números del menú no cambiaron (comprobado en dev).
- `SignedUrlCache`: las firmas de una misma foto pedidas a la vez comparten UNA petición (Combustible: 25 → 1).
- `PreferenciasService.cargar()` y `ThemeService.syncFromServer()`: una sola llamada en vuelo y 15 s de margen (se pedían 3–4 veces al entrar).
- Dashboard: el efecto del interruptor de datos de prueba solo recarga si el valor cambió.

## Lo que queda
- Pantallas normales: 24–42 en desarrollo (la meta de 15–20 no se alcanza medida así; una parte son módulos JS sueltos del servidor de desarrollo, que el build de producción empaqueta. Hay que medir contra un build de producción para comparar con la meta).
- `/dashboard` sigue en 108: ≈65 consultas de KPI distintas. Bajarlo de verdad pide una RPC única de KPI del dashboard (cambio de diseño, no hecho).

## EH13c (09-dic) — RPC única del Dashboard
`sgc.dashboard_resumen()` (security invoker) devuelve los 23 datos del Dashboard en una llamada; el cliente cae a las consultas de siempre si falla. /dashboard: 108 → 86 peticiones (dev, mismo método). Lo que queda son módulos JS del servidor de desarrollo y otras cargas (ranking, conduces atascados, contadores del menú).
