# EB — Backlog (ronda 28-nov-2026, actualizado 29-nov)

## Hecho (en prod: web 1.234.0, app 2.74.2)
- **F0/F1/F2/F6/F8:** cerrados (ver HANDOFF). Oficina 3D en 1.227.0.
- **F3 · Selector de ubicación — COMPLETO:** conduce (`salidas_inventario.ubicacion_origen_id`, 1.228.0), entrada sin OC (`entradas_inventario.ubicacion_destino_id`; la recepción de OC la decide Odoo), requisición (fija la ubicación del conduce que genera, 1.229.0), existencias en vivo por ubicación y devolución a proveedor hacia «Proveedores» de Odoo (1.230.0), y conteo por ubicación (`conteos_inventario.ubicacion_id`, teórico en `stock_por_ubicacion`, aplicar ajusta solo la diferencia de esa ubicación, 1.231.0). Cada columna tiene trigger que valida misma bodega + activa y `odoo-sync` publica desde/hacia esa ubicación. El selector solo aparece si el almacén tiene más de una ubicación activa.
- **F3 · Paridad app:** las RPC `registrar_salida_app` / `registrar_entrada_app` aceptan la ubicación (migración `2026-11-28-eb-f3-ubicacion-rpcs-app.sql`, dev y prod) y csd-app 2.74.2 ya las manda (probado por csd-app en dev, incluida la ubicación ajena rechazada con 23514).
- **F4 · Retiro de material dañado sin cuarentena:** 1.233.0 (`docs/EB-F4-CUARENTENA.md`), `inventario_cuarentena_activa=false`.
- **F7 · Notas 1–4:** verificadas (`docs/EB-F7-NOTAS.md`); EB2 y EB4 funcionan, EB3 está en F8.
- **Cola Odoo:** los 2 conduces atascados (`64f501b7`, `cb015bc1`) reintentados y verificados en Odoo; 24 eventos históricos cancelados; TIES 80 CM completado; categoría «Odoo» archivada. Cola en prod: 0 `error`; 12 `pendiente` (solicitud_compra sin política de publicación, por diseño).
- **Agente Ingeniero:** aviso `agente_ingeniero_bloqueado` al pasar una tarea a `necesita_humano` (`2026-11-29-eb-agente-ingeniero-aviso-bloqueado.sql`, dev y prod). La promoción de PR de agentes es automática en SGC y csd-app; APK/AAB/tiendas siguen en zona roja.
- **Soporte:** 4 reportes cerrados con evidencia (imprimir conduce, BORRADOR, correos, ajustar stock).

## Pendiente
- **EB1 (dato de Xaviel):** nombre y teléfono del proveedor de puertas/cerraduras; el módulo ya funciona.
- **EB14 · Subir facturas en Compras** (reporte de Corianny, «Módulo factura»): funcionalidad nueva (adjuntar factura a OC/compra y leerla). Sin planificar.
- **EB10 · Correos del 25–27 nov (886 intentos con `resend:cuota_mensual`):** NO se pueden reenviar (los avisos viejos no guardaron el cuerpo). La cuota ya se restableció y los nuevos quedan en espera si vuelve a pasar.
- **ARNES y combustible:** esperan información (pantalla y hora; reintento de Raykler).
- **Anular conduces:** Tecnología y Raykler deciden cuáles.
- **csd-app (PROMPT-141):** botón «Confirmar conduce» por QR, reporte del Vigía por GPS, y pruebas en teléfono sin hacer (entrada, guard de agentes sin rol de tecnología, modo avión, push, GPS en segundo plano, iOS, actualización in-app desde 2.73.4).
- **Odoo (solo lectura para SGC):** ningún almacén tiene subdivisiones, por eso los selectores no salen en prod y la publicación real desde una sub-ubicación sigue sin probarse (F3 solo probado con ubicaciones de prueba en dev, BD y navegador). Las 16 «Cuarentena SGC <código>» siguen ACTIVAS en Odoo.
- **Se verifica solo con el tiempo:** la reversión automática de `agente-promocion.yml` (próxima promoción autónoma real) y los 60 fps de la Oficina 3D (portátil real).
- **Diferido a propósito:** la herramienta `material_en_cuarentena` del conector (devuelve vacío; quitarla exige reescribir `que_puedo_consultar`).
- **Menor:** `odoo-conciliar` ignora el error de `odoo_stock_proyectar`; la llamada posicional corta a `registrar_salida_app` es ambigua entre sobrecargas (la app usa nombres, no afecta).

## Hechos que corrigen versiones anteriores de este documento
- Las ubicaciones de OBRA ya existen: cada una de las 14 obras reales tiene su almacén vinculado en Odoo y el conduce va ahí; `pendiente_ubicacion_obra` no se emite ni tiene sentido. `TIES 80 CM` ya está homologado y sincronizado.
- Lo único de Odoo que falta crear son las SUBDIVISIONES de los almacenes (si se quieren usar los selectores) y archivar las 16 «Cuarentena SGC».
