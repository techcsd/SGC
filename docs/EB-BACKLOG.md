# EB — Backlog (ronda 28-nov-2026)

- **EB14 · Subir facturas en Compras** (reporte de Corianny, 24-nov, «Módulo factura»): funcionalidad nueva (adjuntar factura a OC/compra y leerla). No bloquea nada. Pendiente de planificar.
- **F3 · Selector de ubicación (1.228.0, solo CONDUCE/salida):** hecho en conduce: columna `salidas_inventario.ubicacion_origen_id` (con trigger que valida bodega/activa), `odoo-sync` publica el paso A desde esa ubicación y el selector solo aparece si el almacén tiene más de una. Sigue pendiente en **entrada, conteo y requisición** y la validación de existencias en vivo por ubicación (`odoo-api` valida contra el almacén completo). Hoy ninguna de las 16 bodegas tiene hijas en Odoo, así que todo se comporta igual que antes hasta que Chai cree las subdivisiones.
- **F3 · Devolución al proveedor → ubicación «Proveedores» de Odoo:** pendiente de la misma ronda del selector.
- **F4 · Retiro de material dañado sin cuarentena:** propuesta en `docs/EB-F4-CUARENTENA.md` (esperando OK de Xaviel; `inventario_cuarentena_activa` sigue en `true`).
- **F7 · EB1** proveedores de puertas/cerraduras: falta el dato (nombre y teléfono) de Xaviel. **EB2/EB4:** sin humo en navegador en esta ronda.
- **EB10 · Reenvío de los correos que no salieron (886 intentos con `resend:cuota_mensual`):** no se reenvían solos (los avisos viejos no guardaron el cuerpo); decidir con Xaviel cuáles vale la pena reenviar tras renovar la cuota.
- **Reintento de los 2 conduces atascados** (`64f501b7`, `cb015bc1`): script `scripts/data-fixes/2026-11-27-eb-reintentar-salidas.mjs` listo; falta ejecutarlo en prod (primero `--solo <id>`).

## Para Chai (Odoo real; no hay `create` desde SGC)
1. Crear la ubicación de cada obra (lista en Tecnología › Homologación con Odoo › «Obras y su ubicación en Odoo»).
2. Subdividir los almacenes si corresponde; SGC las detecta solo (Conciliar).
3. Archivar las 16 ubicaciones «Cuarentena SGC <código>» cuando se apruebe el cierre de la cuarentena.
