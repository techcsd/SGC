# Formularios de tienda — qué agregar por la ronda EK (agentes personales, calendario, CSD Chat) y EJ (reuniones, pólizas)

Respuestas listas para pegar. Las llena quien tiene acceso a Google Play Console y App Store Connect. Inventario completo en `docs/DATOS-Y-TERCEROS.md` (§ Ronda EK y § Ronda EJ). Política de Privacidad ya actualizada (versión 2026-12-21, §2, §3, §5, §6).

**Google Play › Seguridad de datos (CSD App y CSD Chat)**
| Tipo de dato | ¿Se recoge? | ¿Se comparte? | Finalidad | Notas |
|---|---|---|---|---|
| Actividad en la app (resumen de lo entregado: parte diario, informes, tareas, documentos) | Sí | No | Funcionalidad de la app | El agente de otra persona solo lo ve si ya tiene permiso sobre ese registro |
| Mensajes / contenido del usuario (recordatorios, preguntas entre agentes, conversación «Mi agente») | Sí | **Sí → Anthropic (Claude)**, solo con consentimiento de IA, para entender y responder | Funcionalidad de la app | Sin consentimiento: reglas fijas, sin IA |
| Calendario (eventos de Google de la cuenta de la empresa) | Sí, **solo lectura** | No | Funcionalidad de la app | Solo cuentas @constructorasd.com; eventos privados como «Ocupado»; la app no escribe en Google |
| Audio (reuniones presenciales grabadas con aviso) | Sí | **Sí → Groq/OpenAI** (transcripción) y Anthropic (resumen) | Funcionalidad de la app | Audio crudo: 90 días |
| Información personal (fecha de nacimiento del personal de obra, documentos legales) | Sí | **Sí → aseguradora** (paquete que descarga RRHH, fuera de la app) | Operación de la empresa | Solo RRHH/Legal/administrador |
- Cifrado en tránsito: sí. Eliminación a petición: sí (flujo existente de eliminar cuenta). Sin publicidad ni analítica. CSD Chat reusa el mismo backend y **no recoge datos nuevos**; necesita su propia ficha y su propia declaración con estas mismas respuestas.

**App Store › Privacidad de la app**
- Datos vinculados a la identidad: *Contenido del usuario* (recordatorios, mensajes, audio de reuniones), *Información de contacto/Calendario* (solo lectura), *Identificadores* (token de notificaciones). Uso: *Funcionalidad de la app*. Sin seguimiento (tracking) entre apps.
- Terceros que reciben datos: Anthropic (IA, con consentimiento), Groq/OpenAI (transcripción), Google (Calendar API de solo lectura, FCM).

**Pendiente de quien tiene las consolas:** crear la ficha de CSD Chat (paquete `com.constructorasd.csdchat`), subir la declaración y apuntar la URL de privacidad a `/politicas/privacidad`.
