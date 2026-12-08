# EH13 — línea base de peticiones por pantalla (08-dic-2026)

Medido con `scripts/qa/medir-carga.mjs` contra servidor local (`ng serve`, build de desarrollo) apuntando a la BD de **dev**, usuario `qa_admin`. Son TODAS las peticiones (incluye módulos JS del servidor de desarrollo), no solo las de Supabase.

| Ruta | Antes (peticiones) | Después |
|---|---|---|
| /dashboard | 122 | 119 |
| /inventario/requisiciones | 42 | 40 |
| /inventario/salidas | 56 | 50 |
| /inventario/articulos | 42 | 40 |
| /inventario/stock-odoo | 38 | 36 |
| /flota/vehiculos | 57 | 54 |
| /flota/combustible | 70 | 44 |
| /compras | 40 | 38 |
| /proyectos | 44 | 42 |
| /tecnologia/cotizaciones | 41 | 39 |
| /tecnologia/proveedores | 39 | 37 |
| /tecnologia/compras | 38 | 36 |
| /tecnologia/compras/nueva | 41 | 39 |
| /tecnologia/odoo-sync | 40 | 38 |
| /inventario/oficina | 52 | 50 |

## Qué se cambió
- `SignedUrlCache`: las firmas de la misma foto que se piden a la vez (25 tarjetas con la misma foto en Combustible) comparten UNA petición.
- `PreferenciasService.cargar()`: una sola llamada en vuelo y 15 s de caché (se pedía 3–4 veces al entrar); el login la fuerza.
- Dashboard: el efecto del interruptor de datos de prueba solo recarga si el valor cambió.

## Lo que NO se alcanzó
La meta de 15–20 por pantalla **no se cumple** (rondan 36–54, el dashboard 119). Lo que queda, medido en `/dashboard`: ~60 consultas de KPI (cada una por separado, varias `HEAD count`), y llamadas repetidas del shell (`badges_modulos_app`, `parametros_ui`, `ping_actividad`, `set_mi_plataforma`, conteos de pendientes) que se disparan 1–2 veces por pantalla. Reducir más pide consolidar los KPI del dashboard en una RPC y mover los conteos del shell a una sola RPC; es un cambio de diseño que no hice en esta ronda.
