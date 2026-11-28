# EB F4 — Retirar la «cuarentena de stock» (estado y decisión pendiente)

Fecha: 28-nov-2026. Sin secretos ni hosts.

## Verificado en prod (solo lectura)
- `stock_cuarentena`: 1 fila, **saldo 0**; `stock_cuarentena_mov`: 4; 16 bodegas con `odoo_cuarentena_location_id`.
- `retiros_material`: 2, ambos `dispuesta` (descarte y reparación, 17-nov). **Ninguno en cuarentena.**

## Lo que ya se hizo (aditivo)
`sql/2026-11-28-eb-cuarentena-deprecacion.sql` (+ reversa): parámetro `inventario_cuarentena_activa`, `comment on` de deprecación en las 2 tablas y la columna, y la vista de solo lectura `v_cuarentena_auditoria`. Aplicada **solo a dev**. No cambia el flujo.

## Por qué NO se apagó el flujo todavía
1. **«Cuarentena» tiene dos significados en el código.** El del stock dañado (retiros, `odoo-retiros.ts`, `inventario_cuarentena`) y el de **incentivos** (incidencias del chofer «en cuarentena» hasta que se decide: `incentivos.ts`, `incentivo-semanal`). **El segundo no se toca**: quitar todo por texto lo rompería.
2. **El retiro de material dañado depende de la cuarentena**: `retiro_recibir` mete el material a cuarentena y la pestaña «Cuarentena» es donde se hace la disposición (descarte / devolución / reparación). Ocultar la pestaña dejaría retiros nuevos sin salida; apagar `retiro_recibir` sin reemplazo rompe el flujo.

## Decisión que necesito de Xaviel
Cómo debe ser el retiro de dañado sin cuarentena (propuesta por defecto, Regla A):
- `recibido` → el material sale de la obra y **se da de baja directo** (desecho en Odoo: obra → ubicación de desecho), sin quedar en cuarentena.
- **Devolución a proveedor**: obra → ubicación de Proveedores de Odoo (conecta con F3).
- **Reparación**: sale como devolución a proveedor/taller y vuelve por una entrada normal (no se «regresa» desde cuarentena).
Si dices «ok a la propuesta», el siguiente paso es: (1) migración de `retiro_recibir`/`retiro_disponer`, (2) `odoo-retiros.ts` con los mapas nuevos, (3) quitar la pestaña y el RPC `inventario_cuarentena`, (4) quitar la herramienta `material_en_cuarentena` del conector, (5) `inventario_cuarentena_activa=false`.

## Para Chai (cuando el saldo siga en 0 y se apruebe el cambio)
Archivar en Odoo las **16 ubicaciones «Cuarentena SGC <código>»**. La integración no tiene `unlink` en prod.

## ✅ Ejecutado en 1.233.0 (28-nov-2026, OK de Xaviel: «haz lo que falta de F4»)

Se aplicó la propuesta por defecto:
- `retiro_recibir(p_id, p_foto, p_firma, p_notas, p_disposicion, p_proveedor_id)` (migración `2026-11-28-eb-f4-retiro-sin-cuarentena`): al recibir se elige el destino y el retiro queda `dispuesta` de una vez (`sin_cuarentena = true`). **Descarte** → baja (desecho en Odoo); **devolución** → ubicación de Proveedores (exige proveedor); **reparación** → proveedor/taller (exige proveedor) y vuelve por una entrada normal. SGC ya no toca `stock_cuarentena` ni suma stock por reparación.
- `odoo-retiros.ts` publica un solo picking obra → desecho/proveedor (`SGC-RET-<id>-DISP`, idempotente; sin existencias en la obra = error explicado y sin borrador huérfano).
- Web: se quitó la pestaña «Cuarentena» y el método `cuarentena()`; el formulario de recepción pide qué se hace con el material.
- `inventario_cuarentena_activa = false`. Reversible: ponerlo en `true` y recibir SIN `p_disposicion` vuelve al camino de cuarentena (reversa en `sql/_reversa/`).

**Se dejó a propósito (sin borrar):** las tablas `stock_cuarentena`/`stock_cuarentena_mov`, el RPC `inventario_cuarentena`, `retiro_disponer` (para retiros viejos `en_cuarentena`, hoy 0) y la herramienta `material_en_cuarentena` del conector (devuelve vacío; quitarla exige reescribir `que_puedo_consultar` en un SQL aparte).
**Sigue siendo de Chai:** archivar en Odoo las 16 ubicaciones «Cuarentena SGC <código>» (la integración no tiene `unlink` en prod).
