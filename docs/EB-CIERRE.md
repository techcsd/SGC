# Ronda EB (PROMPT-158) — Cierre (29-nov-2026)

Tabla final de reportes (R-xx) y errores (E-xx), y estado por nota. Fuente: conector SGC (`listar_reportes_soporte`, `errores_recientes`) leído el 29-nov. Sin secretos ni hosts.

## 1. Estado por nota

| Nota | Estado | Evidencia |
|---|---|---|
| 1 Proveedores de tecnología | Módulo existe; falta el **dato** (proveedor de puertas/cerraduras) | `docs/EB-F7-NOTAS.md` |
| 2 Cédulas del personal de obra | Funciona (smoke sintético) | `docs/EB-F7-NOTAS.md` |
| 3 Agentes de código | Operan; aviso push al bloquearse (`2026-11-29-eb-agente-ingeniero-aviso-bloqueado.sql`, dev+prod); reversión automática sin probar en una promoción real | HANDOFF |
| 4 Logo de Empresa | Corregido (≥ 1.225.1); si falla en su equipo, Ctrl+F5 | `docs/EB-F7-NOTAS.md` |
| 5 Oficina 3D | En prod desde 1.227.0; 60 fps en portátil real sin medir | HANDOFF |
| 6 Unidades (error de transporte) | Corregido (Odoo 19, handler común de edges) | 1.226.0 |
| 7 Reportes de Raykler y otros | Ver §2 | — |
| 8 Sincronización con Odoo | Cola en 0 `error`; 12 `pendiente` por diseño (solicitud_compra sin política) | `docs/EB-BACKLOG.md` |
| 9 Conciliación con Odoo | Corrida y verificada; `odoo-conciliar` sincroniza el árbol de ubicaciones | HANDOFF |
| 10 Descarga de foto del vehículo | Corregido (lightbox descarga como blob) | 1.226.0 |
| Respuesta Odoo/ubicaciones | Selectores en conduce, entrada, requisición y conteo (1.228–1.231); RPCs de la app con ubicación; hoy ningún almacén tiene subdivisiones en Odoo | PARIDAD.md, HANDOFF |
| Respuesta cuarentena | Apagada (`inventario_cuarentena_activa=false`), sin `DROP`; 16 ubicaciones «Cuarentena SGC» siguen activas en Odoo | `docs/EB-F4-CUARENTENA.md` |

## 2. Reportes de usuarios (R-xx)

| Reporte | Estado | Evidencia / siguiente paso |
|---|---|---|
| Imprimir conduce | resuelto | botón «Imprimir», 1.226.0 |
| Correos de solicitudes | resuelto | cuota restablecida, 438 correos sin fallo en 24 h; avisos quedan en espera; los del 25–27 nov no se pueden reenviar |
| BORRADOR (mantenimiento desde factura) | resuelto | pestaña Claude › Borradores |
| Ajustar stock | resuelto | 7 conteos aplicados y sincronizados |
| Errores en inventario (ARNES, EB8) | **en_progreso** | corregido en 1.226.0; se cierra al confirmar el caso del ARNES con Raykler |
| Mejora en integración (origen/destino, ubicaciones) | **en_progreso** | selectores listos; faltan subdivisiones en Odoo para verlos; decisión: obra = almacén de la obra |
| Anular (EB12) | **en_progreso** | cancelar envío al eliminar conduce no publicado (1.226.0); Tecnología y Raykler eligen cuáles anular |
| Módulo factura (EB14) | **en_progreso** | funcionalidad nueva, sin planificar (backlog) |
| No sale combustible (EB15) | **en_progreso** | no reproducible; falta pantalla y hora |
| Confirmar conduce desde la app | **en_progreso** | csd-app (botón por QR) |
| Error al reconectarse a Odoo | **en_progreso** | conector de Odoo en el Claude Desktop de Raykler; reconectar desde Configuración › Conectores |
| Vigía: GPS timeout | **en_progreso** | csd-app (timeout adaptativo, PROMPT-141) |
| Resto (8 anteriores) | resuelto | notas en cada reporte |

Ninguno queda sin estado. Los 8 `en_progreso` dependen de datos, decisiones o csd-app.

## 3. Errores (E-xx, `errores_recientes`)

Disposición propuesta; **no se cambió ningún estado en prod desde esta ronda** (los cambios de estado de errores los hace el panel de Errores con evidencia del fix).

| Firma | Origen | Estado actual | Disposición |
|---|---|---|---|
| timeout (GPS) / watcher nativo / registrar_posiciones rechazó el lote / GeolocationPositionError / Could not obtain location / watch no arrancó | app | en_revision / abierto | csd-app (PROMPT-141); no se toca en web |
| sw_update (instalación falló / auto-reparando), chunk perdido (`text/html` MIME, Importing a module script) | app | en_revision / abierto | csd-app + `vercel.json` ya corregido; pasar a solucionado cuando el contador deje de crecer |
| realtime `postgres_changes` tras `subscribe()` | app | en_revision | csd-app (removeChannel con await) |
| KeyPath tipo_op en outbox | app | abierto | corregido en app 2.71.6 → marcar solucionado (el reporte del Vigía ya está resuelto) |
| IndexedDB / Transaction aborted / Script error / pantalla de rescate / signIn timeout | app | abierto | csd-app; sin acción web |
| combustible: fecha pasada / km menor / solo asignado | app | regla_negocio / abierto / solucionado | regla de negocio; `km menor` a regla_negocio |
| combustible: sobrecarga ambigua `registrar_combustible_app` | app | abierto (reabierto 11-nov) | infra ya resuelta (una sola sobrecarga); verificar sin reincidencia y cerrar |
| conduce_entregado / conduce_estado_op | app | regla_negocio | sin cambio |
| localStorage denegado | web | regla_negocio | sin cambio (modo privado) |
| NetworkError al hacer fetch (web, 10 veces, última 13-nov) | web | abierto | sin reincidencia en 16 días; dejar en observación |
| conduce_simple sin existencia | app | abierto | regla de negocio (stock insuficiente, ago-2026); sin acción |
| Resto (solucionados con versión) | web/app | solucionado | sin cambio |

## 4. Quedó listo pero sin ejecutar / depende de otros

- Dato de Xaviel: proveedor de puertas/cerraduras (EB1).
- Odoo (lo hace quien lo administra): crear subdivisiones de almacén si se quieren los selectores; archivar las 16 «Cuarentena SGC».
- Decisión de Tecnología y Raykler: qué conduces anular (EB12).
- Información de Corianny (combustible) y de ARNES.
- csd-app: pruebas en teléfono (APK de prod, push real del aviso del agente, GPS en segundo plano, iOS), botón «Confirmar conduce», reporte del Vigía por GPS.
- Funcionalidad nueva sin planificar: subir facturas en Compras (EB14).

## 5. Riesgos

- Reversión automática de `agente-promocion.yml`: validada solo en la próxima promoción autónoma real.
- `agentes_pausa_total` permanece en prod por diseño.
- Publicación real a Odoo desde una sub-ubicación: probada solo con ubicaciones de prueba en dev.
- Oficina 3D: 60 fps sin medir en portátil real.
