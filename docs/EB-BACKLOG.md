# EB — Backlog (ronda 28-nov-2026)

- **EB14 · Subir facturas en Compras** (reporte de Corianny, 24-nov, «Módulo factura»): funcionalidad nueva (adjuntar factura a OC/compra y leerla). No bloquea nada. Pendiente de planificar.
- **F3 · Selector de ubicación (1.228.0 conduce, 1.229.0 entrada y requisición):** hecho en conduce (`salidas_inventario.ubicacion_origen_id`), entrada sin OC (`entradas_inventario.ubicacion_destino_id`, la recepción de OC la decide Odoo) y requisición (fija la ubicación del conduce que genera). Cada columna tiene trigger que valida bodega/activa y `odoo-sync` publica desde/hacia esa ubicación; el selector solo aparece si el almacén tiene más de una. **Pendiente — CONTEO:** no se hizo a propósito: `conteo_fisico_aplicar` ajusta el stock local del ALMACÉN COMPLETO con el teórico del almacén, así que contar una sola sub-ubicación movería el stock local de todo el almacén aunque Odoo quede bien. Requiere teórico por ubicación (`stock_por_ubicacion`) en abrir/guardar/detalle/aplicar y se debe hacer cuando Chai cree subdivisiones reales para poder probarlo. También pendiente: validación de existencias en vivo por ubicación (`odoo-api` mira el almacén completo). Hoy ninguna de las 16 bodegas tiene hijas, así que todo se comporta como antes.
- **F3 · Devolución al proveedor → ubicación «Proveedores» de Odoo:** pendiente de la misma ronda del selector.
- **F4 · Retiro de material dañado sin cuarentena:** propuesta en `docs/EB-F4-CUARENTENA.md` (esperando OK de Xaviel; `inventario_cuarentena_activa` sigue en `true`).
- **F7 · EB1** proveedores de puertas/cerraduras: falta el dato (nombre y teléfono) de Xaviel. **EB2/EB4:** sin humo en navegador en esta ronda.
- **EB10 · Reenvío de los correos que no salieron (886 intentos con `resend:cuota_mensual`):** no se reenvían solos (los avisos viejos no guardaron el cuerpo); decidir con Xaviel cuáles vale la pena reenviar tras renovar la cuota.
- **Reintento de los 2 conduces atascados** (`64f501b7`, `cb015bc1`): script `scripts/data-fixes/2026-11-27-eb-reintentar-salidas.mjs` listo; falta ejecutarlo en prod (primero `--solo <id>`).

## Para Chai (Odoo real; no hay `create` desde SGC)
1. Crear la ubicación de cada obra (lista en Tecnología › Homologación con Odoo › «Obras y su ubicación en Odoo»).
2. Subdividir los almacenes si corresponde; SGC las detecta solo (Conciliar).
3. Archivar las 16 ubicaciones «Cuarentena SGC <código>» cuando se apruebe el cierre de la cuarentena.
