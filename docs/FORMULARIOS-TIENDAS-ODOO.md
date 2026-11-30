# Formularios de tienda — qué agregar por la integración con Odoo (#205)

Los llena una persona con acceso a Google Play Console y App Store Connect. Lo que cambia respecto a lo ya declarado:

**Google Play › Seguridad de datos**
- Datos compartidos con terceros: *Nombre* (de la persona que despacha o recibe un movimiento) → se comparte con el sistema contable de la empresa (Odoo) para el historial del movimiento.
- Finalidad: *Funcionalidad de la app* y *Administración de la cuenta/operación de la empresa*. No es publicidad ni análisis.
- Cifrado en tránsito: sí. El usuario puede pedir eliminación: sí (flujo existente de eliminar cuenta).
- Archivos: el PDF firmado del conduce (incluye firmas) se adjunta al movimiento en Odoo.

**App Store › Privacidad de la app**
- Tipos de datos vinculados a la identidad: *Nombre*, y *Contenido del usuario* (PDF firmado con firmas). Uso: *Funcionalidad de la app*. Sin seguimiento (tracking) entre apps.

Política de Privacidad: ya actualizada (§5). Inventario completo en `docs/DATOS-Y-TERCEROS.md`.

## Notas de implementación (21-nov-2026)

- El resumen en inglés de la Política de Privacidad ya menciona Odoo, con el mismo alcance que el §5 (nombre en el historial, sin correo ni cédula, y PDF firmado adjunto).
- El frontmatter se deja en `estado: borrador` y `version: 2026-10-30`. En este repo `privacidad.md` y `terminos.md` siguen en borrador hasta la revisión legal (solo `soporte.md` está `vigente`). No se sube la versión: el cambio es el resumen para revisores de tienda; el §5 en español ya mencionaba Odoo, y subirla pediría una nueva aceptación si legal lo pasa a vigente.
- Sigue pendiente el checklist de arriba, que lo llena quien tiene acceso a las consolas de las tiendas.

## Complemento (ronda EC, 30-nov-2026, #205) — qué dato, para qué, con quién, retención

*(El texto de arriba ya existía; este bloque agrega lo que pedían las consolas y la medición de cédulas. El llenado de las consolas sigue siendo de quien tiene acceso.)*

| Pregunta de la consola | Respuesta |
|---|---|
| ¿Qué dato? | **Nombre** de la persona que despacha o recibe un movimiento (texto plano en el historial del movimiento en Odoo, con «vía SGC»). **No** se envían correo, teléfono ni cédula. Además el **PDF firmado del conduce** (firmas y fotos de evidencia) cuando se enciende la expansión (ADR 19). |
| ¿Para qué? | Funcionalidad de la app y operación de la empresa: trazabilidad del movimiento de inventario en el sistema contable. No es publicidad, analítica ni seguimiento entre apps. |
| ¿Con quién se comparte? | Con el ERP de la propia empresa (**Odoo**, administrado por el proveedor de la empresa). No se vende ni se cede a terceros ajenos al servicio. |
| ¿Cifrado en tránsito? | Sí (HTTPS). |
| ¿Retención? | La del historial del movimiento en Odoo (la empresa lo conserva como registro contable). En SGC, mientras la cuenta esté activa; al eliminar la cuenta se sigue el flujo existente (`politicas/eliminar-cuenta`). Un movimiento ya registrado en el ERP de la empresa no se borra con la cuenta de la persona (registro contable). |
| ¿Puede el usuario pedir eliminación? | Sí, por el flujo existente de eliminar cuenta; el historial contable de la empresa se conserva anonimizable por el administrador de Odoo. |

### Cobertura de cédulas de empleados (consulta de solo lectura, prod, 30-nov-2026 — solo conteos)
El autor del chatter se resuelve por correo de usuario interno de Odoo → empleado por cédula → empleado por `work_email` → cuenta técnica.
- Usuarios activos (sin cuentas de prueba): **53**; con correo: **53**; con cédula en `usuarios`: **13 (≈ 25 %)**; con cédula vía `empleados` enlazado: **0**.
- Lectura: la resolución depende sobre todo del **correo**; la cédula cubre apenas una cuarta parte. Quien no coincide por correo ni por cédula cae a la **cuenta técnica** (el historial muestra «vía SGC» sin nombre de persona). No es un riesgo de privacidad, sí una pérdida de trazabilidad.
- Acción: completar cédulas en RRHH (y el enlace `empleados.usuario_id`) o verificar que el correo SGC coincida con el login de Odoo. Ninguna cédula se copió a este repo.
