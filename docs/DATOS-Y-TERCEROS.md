# DATOS Y TERCEROS — inventario vivo (CI13)

> **Fuente única** del tratamiento de datos de la **CSD App** y la **web SGC**. La usan:
> la Política de Privacidad (`src/assets/politicas/privacidad.md`), la hoja de consentimiento de IA (CI10),
> los formularios de "Seguridad de datos" (Google Play) y "Privacidad de la app" (App Store), y `docs/TIENDAS-DATOS.md` (hijo).
>
> **Regla (CLAUDE.md, ambos repos):** toda función que recoja un **dato nuevo** o use un **tercero nuevo**
> actualiza este documento **y avisa que la política y los formularios de tienda deben revisarse**.
>
> Última revisión: **05-nov-2026** (ronda DB — WhatsApp: memoria de grupos, segundo canal de
> WhatsApp además del 1:1 de la ronda DC; ver §1/§2/§3 abajo y **🔴 flag al final de este
> documento**). Revisión anterior: **30-oct-2026** (ronda DC — WhatsApp Cloud API; decisión de
> autorización documentada en §1). Primera revisión: **07-oct-2026** (CI13). Verificado contra
> el código (edges en `supabase/functions/*`, servicios en `src/` y en `../dev2/csd-app/src/`).
> Responsable del documento: Tecnología (tecnologia@constructorasd.com).

## 🔴 Ronda EL (21-dic-2026) — reportes de Soporte por nota de voz: la política y los formularios de tienda deben REVISARSE

Dato nuevo: la persona puede **enviar un reporte de Soporte grabando su voz** (web; la app móvil lo hereda con el contrato del HANDOFF). Cualquier empleado puede grabar, así que es **voz de empleados** (dato personal, Ley 172-13).

| Dato | Dónde vive | Para qué | Tercero | Conservación |
|---|---|---|---|---|
| **Audio de la nota de voz** del reporte | bucket privado `reportes` (`<usuario>/<reporte>/voz-<uuid>.<ext>`); ruta en `reportes_usuario.voz_audio_path`. Lo lee solo su autor y la administración (política del bucket). | Que Tecnología escuche el reporte | — | **90 días tras resolver/descartar el reporte**; lo borra la edge `reporte-desde-voz` (modo `purga`, cron diario) por la **Storage API**, nunca por SQL. |
| **Transcripción** y **resumen** de la nota | `reportes_usuario.voz_transcripcion`, `voz_resumen` (JSON: tipo, asunto, pantalla, pasos, viñetas) | Llenar el reporte y leerlo sin escuchar | **Groq** (voz → texto, `transcribe-now` / `reporte-desde-voz`, `STT_PROVIDER`; OpenAI de respaldo) y **Anthropic (Claude Haiku)** (texto → reporte, `reporte-desde-voz`) | Se queda con el reporte (como su descripción). |

- **Consentimiento de IA (CI10):** verificado en el servidor (`transcribe-now` y `reporte-desde-voz` devuelven 403 `sin_consentimiento_ia`; el modo servidor consulta el consentimiento de QUIEN grabó). Sin consentimiento el audio se guarda y se envía **sin transcribir** (`voz_estado='sin_consentimiento'`) y la grabadora avisa: «Tu voz se convierte en texto con un servicio externo».
- **Tope de costo:** `REPORTE_VOZ_TOPE_DIA_USD` (default 2 USD/día) sobre `uso_ia` (`funcion='reporte_desde_voz'`).
- **Acción para Xaviel:** revisar la Política de Privacidad (§ audio de reportes + retención de 90 días) y los formularios de «Seguridad de datos» (Google Play) / «Privacidad de la app» (App Store) antes de la próxima publicación de la app móvil.

## Hotfix 1.252.1 (30-dic-2026) — el audio de reuniones se puede escuchar, descargar y reenviar

Quien ve la reunión puede descargar el audio, compartirlo desde su dispositivo (puede salir a apps de terceros que la persona elija) o enviarlo por Mensajes (copia en el bucket `sgc-mensajes`, que **no** entra en el plazo de 90 días). Revisar la política de privacidad. El borrado a 90 días del original sí corre (cron `sgc-reunion-purgar-audio`, verificado el 30-dic).

## 🔴 Ronda EO (29-dic-2026) — ingreso de empleados y metadatos de Google Drive: la política y los formularios de tienda deben REVISARSE

| Dato nuevo | Dónde vive | Para qué | Tercero que lo procesa | Retención |
|---|---|---|---|---|
| **Checklist de ingreso** del empleado (qué entregó, cuentas y equipo, herramientas vistas, quién marcó y cuándo) | `rrhh_ingresos`, `rrhh_ingreso_items` | dar seguimiento al alta; lo ve RRHH y el propio empleado | — | mientras exista el empleado |
| **Documentos nuevos del empleado:** foto 2×2 y certificado de no antecedentes penales (dato sensible) | `empleado_documentos`, bucket privado `sgc-rrhh` | expediente de ingreso | Supabase (ya listado) | con el expediente |
| **Metadatos de carpetas de Google Drive** (id y nombre) de compañeros del mismo rol | **no se guardan**; solo los nombres que RRHH elige quedan en la tarea a Tecnología | sugerir a qué carpetas dar acceso al empleado nuevo | **Google Drive API** (cuenta de servicio con delegación de dominio, **solo lectura**; no lee contenido ni comparte nada) | — |

**Acción:** revisar la Política de Privacidad (certificado de antecedentes, lectura de nombres de carpetas de Drive) antes de activar la función en producción.

## 🔴 Ronda EO (29-dic-2026) — reuniones: grabación web, glosario y voces: la política y los formularios de tienda deben REVISARSE

| Dato / cambio | Dónde vive | Tercero que lo procesa |
|---|---|---|
| **Audio de reunión grabado desde la web** («Grabar aquí»), mismos plazos que el de la app (90 días) | bucket `reuniones-audio`; mientras sube, en el navegador (IndexedDB) | Groq (transcripción), Anthropic (acta) |
| **Vocabulario para el dictado:** nombres de participantes y usuarios activos, obras y glosario (`reunion_glosario`) viajan ahora como `prompt` | no se guarda aparte | **Groq** (dato nuevo que recibe: nombres) |
| **Quién es quién** en una reunión (etiqueta de voz → persona) | `reunion_hablantes` | — |
| **Separar voces** — adaptador APAGADO; solo se activa con `STT_DIARIZE_PROVIDER=assemblyai` + `ASSEMBLYAI_API_KEY` | — | **AssemblyAI** (`api.assemblyai.com`), tercero NUEVO: recibiría el audio. No activar sin actualizar política y formularios |
| **Versiones anteriores del acta** | `reunion_actas_versiones` | — |

## 🔴 Ronda EK (18-dic-2026) — agentes personales, calendario de Google y CSD Chat: la política y los formularios de tienda deben REVISARSE

| Dato nuevo | Dónde vive | Para qué | Tercero que lo procesa | Retención |
|---|---|---|---|---|
| **Libro de hechos de actividad** (quién entregó qué y cuándo: parte diario, informe semanal, requisición, tarea completada, documento firmado, combustible, checklist; solo un resumen corto y el id del registro de origen) | `agente_hechos` | que el agente de una persona sepa qué pasó y pueda contestarle a otro agente **solo con lo que quien pregunta ya puede ver** | — (los resúmenes que redacta la IA solo se arman para quien dio el consentimiento de IA; ver abajo) | **180 días** |
| **Entregas** (persona × entregable × periodo: pendiente / entregado / atrasado, evidencia) | `agente_entregas`, `agente_entregables` | recordar lo que toca entregar y avisar a quien lo espera | — | **180 días** |
| **Recordatorios personales** (texto libre, hora, repetición) | `agente_recordatorios` | recordar; **el texto lo ve solo su dueño** (ni el administrador) | **Anthropic (Claude)** solo cuando la persona escribe «recuérdame…» en lenguaje natural y dio el consentimiento de IA; el texto de esa frase viaja al proveedor. Sin consentimiento se interpreta con reglas fijas, sin IA. | cerrados: **90 días** |
| **Preguntas y respuestas entre agentes** (de quién, para quién, pregunta, respuesta, si respondió el agente o la persona) | `agente_solicitudes` | coordinar sin perseguirse por chat; queda auditado | — | cerradas: **90 días** |
| **Informes personales** (resumen de la mañana / del día / semana / equipo, con PDF semanal) | `agente_informes_personales`, bucket del PDF | tener todo presente | — (correo solo si la persona lo activa: **Resend**, ya listado) | **180 días** |
| **Conversación «Mi agente»** (mensajes de la persona con su agente) | `conversaciones.tipo='agente'`, `mensajes.remitente_agente` | pedirle cosas a su agente | **Anthropic (Claude)** para entender y responder, con consentimiento de IA | con el chat; **el administrador no la lee** (RLS) |
| **Calendario de Google de cada persona** (título, lugar, hora, asistentes, enlace de Meet; los eventos privados se guardan solo como «Ocupado») — **espejo de solo lectura** | `calendario_cuentas`, `calendario_eventos` | ver Google + SGC en un solo calendario y que el agente recuerde cada evento | **Google Calendar API** (cuenta de servicio con delegación de dominio, alcance `calendar.readonly`; **el SGC no escribe nada en Google**). Solo cuentas `@constructorasd.com`; nadie conecta cuentas personales. | eventos con más de **90 días** de pasado se purgan; **solo su dueño los ve** (ni el administrador) |
| **Aviso corto por WhatsApp** a quien no entra al SGC hace 3 días («Tienes N cosas pendientes en el SGC»), **sin ningún contenido** | `agente-personal` → WhatsApp (canal ya existente) | llegar a quien no abre el sistema | Meta/WhatsApp (ya listado) | no se guarda más que la traza de envío |
| **Producto de cada dispositivo** (`csd_app` / `csd_chat` / `sgc_web`) | `device_tokens.producto`, `push_suscripciones_web.producto` | mandar el aviso de mensajes a CSD Chat o a CSD App, no a las dos | — (FCM / Web Push, ya listados) | con el dispositivo |

**CSD Chat** (PWA en `chat.sgcconstructorasd.com` y app Android aparte) reusa el mismo backend, la misma cuenta y los mismos datos del chat: **no recoge datos nuevos**. Una ficha nueva en Google Play necesitará su propia declaración de «Seguridad de datos» (paso de Xaviel) y un proyecto/app de Firebase para el paquete nuevo.

**Acción:** revisar la Política de Privacidad (actividad de las personas leída por su agente, calendario de Google, respuestas entre agentes), la hoja de consentimiento de IA (el agente usa Claude para entender «recuérdame…» y redactar reportes) y los formularios «Seguridad de datos» / «Privacidad de la app» antes de publicar la app con Mi agente / CSD Chat. Límites que la política debe reflejar: el agente **solo recuerda, avisa, pregunta y reporta**; lo que crea registros es borrador que la persona confirma; nunca toca inventario, conduces, dinero ni aprueba/borra; los datos de RRHH sensibles (documentos de personal firmados) solo los ven su dueño, RRHH, Legal y el administrador.

## 🔴 Ronda EJ (16-dic-2026) — datos nuevos: la política y los formularios de tienda deben REVISARSE

| Dato nuevo | Dónde vive | Para qué | Tercero que lo procesa | Retención |
|---|---|---|---|---|
| **Audio de reuniones presenciales** (grabado a otras personas) | bucket privado `reuniones-audio`, tablas `reunion_grabaciones` / `reunion_grabacion_partes` | transcribir y armar el acta | **Proveedor de transcripción** configurado en `STT_PROVIDER` (**desde el 17-dic-2026: Groq `whisper-large-v3-turbo`**, `STT_PROVIDER=groq` en dev y prod; OpenAI queda como alternativa) y **Anthropic (Claude)** para resumir. Ya estaban en §2; ahora reciben audio/transcripción de reuniones. | **Audio crudo: 90 días** (vista `sgc.reunion_audio_por_borrar`; el borrado debe hacerse por la Storage API, NO por SQL). Transcripción y acta se quedan. |
| **Aviso de consentimiento de grabación** (hora) | `reunion_grabaciones.aviso_consentimiento_at` | prueba de que se avisó a los presentes (Ley 172-13) | — | con la grabación |
| **Fecha de nacimiento** del personal de obra | `personal_obra.fecha_nacimiento` | póliza de seguro | — | con la ficha |
| **Solicitudes de aseguramiento** (póliza, aseguradora, vence, PDF) | `personal_aseguramiento_solicitudes`, bucket `aseguramiento-docs` | alta/baja de pólizas | **La aseguradora** recibe, fuera del SGC, el «paquete» (cédula, contrato firmado, datos) que descarga RRHH; queda registro de quién lo bajó (`aseguramiento_registrar_descarga`). | mientras dure la relación laboral |
| **Documentos legales firmados** (contrato por obra, descargos, renuncia) | `personal_documentos`, bucket `personal-obra` | expediente legal | — | con la ficha |

Hallazgo de la ronda: ningún dato nuevo se envía por WhatsApp (se retiró ese circuito para pólizas). **Acción:** revisar la Política de Privacidad, la hoja de consentimiento de IA (audio de terceros) y «Seguridad de datos» / «Privacidad de la app» antes de publicar la versión de la app con grabadora.

## 0. Dónde viven los datos (regiones y responsables)

| Pieza | Proveedor | Región real (verificada) | Qué guarda |
|---|---|---|---|
| Base de datos + Storage + Auth (**prod** `csd-core` / `jeeqhgccqefbqilntcpu`) | Supabase (AWS) | **us-east-1 — EE. UU. (Norte de Virginia)** | Todo el dato de negocio y los archivos |
| Base de datos de **pruebas** (`sgc-dev` / `fzfrnrvndzrjwyvdpkgg`) | Supabase (AWS) | **us-east-1 — EE. UU.** | Datos sembrados de prueba (no reales) |
| Hosting de la web SGC | Vercel | **EE. UU. (despliegues `iad1`, CDN global)** | Sitio estático; sin dato personal en reposo (solo logs de petición del CDN) |

**Transferencia internacional:** la empresa opera en **República Dominicana**; los datos se procesan en servidores en **EE. UU.** (Supabase/AWS, Vercel) y, cuando aplica, en los proveedores de la tabla §2. Esto se declara en la política (Ley 172-13, transferencias a proveedores fuera del país).

## 1. Datos que se recogen → dónde viven → para qué

| Dato | Dónde se guarda (tabla / bucket) | Finalidad | ¿Vinculado al usuario? |
|---|---|---|---|
| Nombre, correo, teléfono, **cédula**, cargo, rol | `sgc.usuarios`, `sgc.conductores`, `sgc.personal_obra` | Cuenta, identificación y operación | Sí |
| Contraseña / PIN (hash) | Supabase Auth · `sgc.usuarios` (PIN hash) | Inicio de sesión | Sí |
| **Ubicación precisa** (también en 2.º plano, choferes que comparten) | `sgc.chofer_posiciones`, `sgc.chofer_ultima_posicion`, `sgc.recorridos_diarios` | Seguimiento de flota y registro de rutas | Sí |
| Estado del chofer (disponible/en ruta/…/inactivo) | `sgc.chofer_estado`, `sgc.chofer_estado_historial` | Jornada; **controla el encendido del GPS** (CI5) | Sí |
| Fotos (cámara/galería), firmas, PDFs | Buckets `sgc-bitacora`, `sgc-documentos`, `sgc-rrhh`, `sgc-avatars`, `vehiculos`, `conductores`, `mantenimiento_adjuntos`, etc. | Evidencias de obra, inventario, flota, RRHH | Sí |
| **Audio** (notas de voz) | Bucket de audio · `sgc.audio_notas` | Incidentes/notas; se transcribe (ver §2 IA) | Sí |
| Identificadores del dispositivo, **token de push**, plataforma, versión de app | `sgc.device_tokens`, `sgc.platform_reports` | Notificaciones, soporte | Sí |
| Registros de error / diagnóstico | `sgc.reportes_error` (y afines) | Soporte técnico | Sí |
| Biometría (huella/rostro) | **Solo en el teléfono** (`@aparajita/capacitor-biometric-auth`); **nunca sale del dispositivo** | Desbloqueo de la app | No (local) |
| Uso de IA (conteo, para límites) | `sgc.uso_ia` | Control de abuso/costos de las funciones de IA | Sí |
| Consentimiento de IA / ubicación en 2.º plano | `sgc.consentimientos` (CI10) | Prueba de permiso explícito (tiendas) | Sí |
| Aceptación de políticas (versión, fecha) | `sgc.aceptaciones_politicas` (CI3) | Prueba de aceptación de privacidad/términos | Sí |
| Autorización del canal de WhatsApp (ronda DC, decisión) | `sgc.whatsapp_autorizados` (`creado_por`, `creado_en`, `activo`) | **Prueba de autorización — administrativa, no CI10.** Un admin/Tecnología habilita el número de UN empleado puntual (nunca autoservicio); el `aviso_primer_uso_en` de `sgc.whatsapp_conversaciones` sella cuándo esa persona recibió el aviso de privacidad por el canal. Se decidió así (en vez de replicar la hoja CI10) porque WhatsApp es un canal **externo** sin sesión donde mostrar el interruptor de *Perfil › Privacidad* antes de escribir — ver §3 de `privacidad.md`. Revocar es inmediato (`activo=false`) | Sí |
| Solicitudes de eliminación de cuenta | `sgc.solicitudes_eliminacion_cuenta` (CI4) | Derecho de cancelación (Ley 172-13) | Sí |
| **Credenciales, llaves API y tokens, semillas 2FA, notas/archivos de la empresa (Vault, CZ3)** | `sgc.boveda_entradas` (cifradas AES-256-GCM en servidor; columnas en claro **sin SELECT para `authenticated`**), `sgc.boveda_accesos` (auditoría, solo-insertar) | Custodia de credenciales de administrador/desarrollo de la empresa (no son datos personales de empleados) para continuidad del negocio | No es dato de un empleado — son credenciales de **sistemas/servicios** de la empresa, administradas por el rol Administrador |
| **Mensajes de grupos de WhatsApp de la empresa** (ronda DB, 05-nov-2026) — teléfono y nombre del AUTOR de cada mensaje, texto, transcripción de notas de voz, descripción de imágenes | `sgc.wa_mensajes_grupo` (archivo, retención 180 días — ver §3), `sgc.wa_grupos` (metadatos del grupo), bucket privado `wa-media` (la imagen/audio original, mismo plazo que el mensaje) | Memoria de grupos para no perder acuerdos/pedidos/montos mencionados en el chat de obra/logística; base de la extracción de hallazgos (fila siguiente) | Sí — el autor es casi siempre un empleado (chofer, encargado, ingeniero); puede incluir terceros (proveedores) que participan en el grupo sin ser empleados de la empresa |
| **Hallazgos extraídos por IA de esos mensajes** (acuerdos, pedidos de material, montos, fechas límite, decisiones, incidentes) | `sgc.wa_hallazgos` | Que Tecnología/el área correspondiente pueda revisar y convertir en tarea/requisición/nota sin releer el chat completo | Indirectamente (cita nombres/personas mencionadas en `personas` jsonb) — ver nota de conservación distinta en §3 |
| Heartbeat/estado del listener externo de WhatsApp (sin dato personal de terceros, solo salud del proceso) | `sgc.wa_listener_estado`, `sgc.wa_eventos` | Monitoreo operativo (dead-man, presupuesto de IA, errores) | No |
| **Recap diario/semanal con PDF por correo** (ronda DL, 10-nov-2026) — resumen generado por IA + decisiones/acuerdos + lista de pendientes abiertos (con responsable) de un grupo de WhatsApp, adjunto como PDF a un correo | `sgc.wa_resumenes` (resumen/decisiones/pendientes), bucket privado `wa-recaps` (el PDF, retención 180 días), `sgc.wa_recap_envios` (log de a quién se le mandó) | Que los responsables/Tecnología tengan un resumen accionable sin tener que leer todo el chat; el PDF **no** incluye la transcripción cruda, solo lo derivado por IA | Sí — el PDF puede nombrar a empleados y, si participaron, a terceros (proveedores) del grupo, como responsables de un pendiente o autores de una decisión |
| **Recordatorios de pendientes** (ronda DL) — a quién se le recuerda un hallazgo sin cerrar (correo/bandeja/push/WhatsApp privado) | `sgc.wa_recordatorios` (log, 1 fila por intento), `sgc.wa_hallazgos.responsable_id` | Que la persona a quien se le pidió algo en un grupo no se le olvide, sin que Tecnología tenga que perseguirlo a mano | Sí — el responsable es siempre un empleado (usuario SGC); el contenido recordado deriva del mismo dato de grupos ya declarado arriba |

| **Dotación entregada a empleados** (ronda EF, 04-dic-2026) — artículo, cantidad, talla, fecha, quién entrega/recibe y escaneo opcional del acta firmada | `sgc.empleado_asignaciones` (columnas `cantidad`, `talla`, `acta_id`), `sgc.dotacion_actas`, bucket privado `sgc-rrhh` | Control de lo que la empresa entrega a cada empleado y de lo que debe recuperar al salir | Sí — es dato del empleado; lo ven RRHH/admin y el propio empleado. **Sin tercero nuevo** (misma base y bucket ya declarados). Revisar que la Política de Privacidad lo mencione como parte de los datos de RRHH |
| **Uso de correo** (ronda EF) — cuántos correos salen, por proveedor y tipo | `sgc.correo_uso` (sin direcciones ni contenido) | Presupuesto diario y tarjeta «Correos hoy» | No — solo conteos |

**No se recoge:** datos de publicidad, rastreo entre apps/sitios (sin App Tracking Transparency), ni datos de menores (app de empleados).

**Vault (CZ3) — sin tercero nuevo:** el cifrado es propio (AES-256-GCM en la edge `boveda`, llave `BOVEDA_MASTER_KEY` en los secrets de Supabase, distinta por entorno) — no se envía ningún secreto a un servicio externo; sigue viviendo en la misma base de datos de Supabase ya declarada en §0/§2. No aplica actualización de la Política de Privacidad ni de los formularios de tienda (el Vault no es alcanzable desde la app móvil en esta ronda — ver `PARIDAD.md` CZ7 — y no trata datos personales de empleados, solo credenciales de sistemas).

## 2. Terceros (procesadores) — verificado por `grep` de las edges (`supabase/functions/*`)

| Tercero | Para qué | Qué se le envía | Dónde en el código | País/región |
|---|---|---|---|---|
| **Supabase** (AWS) | Base de datos, archivos, auth, edge functions | Todo el dato de negocio | toda la app | EE. UU. (us-east-1) |
| **Vercel** | Hosting de la web | Peticiones web (sin dato en reposo) | despliegue web | EE. UU. / CDN global |
| **Resend** | **Correo transaccional** (avisos, informes) | Nombre y **correo** del destinatario + contenido del aviso | `api.resend.com` en 11 edges: `notificar-*`, `incentivo-*`, `generar-informe-obra`, `resumen-semanal-operaciones`, `check-domains`, `check-subscriptions` | EE. UU. |
| **Brevo** (respaldo de Resend, ED20) | **Correo transaccional** (mismo contenido que Resend cuando este falla por cuota/5xx) | Nombre y **correo** del destinatario + contenido del aviso | `api.brevo.com` desde `_shared/correo.ts` (todas las edges que envían correo); dominio `constructorasd.com` autenticado (DKIM/DMARC) y subdominio de marca `em.constructorasd.com` para links e imágenes de seguimiento | UE (Francia) / EE. UU. |
| **Anthropic (Claude)** | **IA** — asistente "Compa", conector MCP, y lectura de recibos/cotizaciones/especificaciones de equipo/documentos de flota/documento de identidad del personal de obra/resúmenes de reportes de soporte (ronda DB) | Lo que el usuario escribe + datos de la empresa necesarios para responder; **foto del recibo/cotización**; **foto de "Información del sistema" de Windows** (dato personal ligero: nombre del equipo, cuenta de Windows con sesión iniciada — DA9, no se guarda la imagen salvo que el usuario la suba como foto "especificaciones"); **ronda DB (29-oct-2026):** fotos/PDF de documentos de VEHÍCULO (seguro/matrícula/marbete — solo campos extraídos, revisión humana por fila), **foto de la cédula/pasaporte del personal de obra + foto de la persona con el documento** (DB5 — la IA solo extrae los campos del alta y un veredicto cara↔documento; NO se guarda ninguna transcripción fuera de los campos del registro; las 2 fotos se guardan como las fotos tipadas de siempre del expediente), **ronda EA2 (24-nov-2026), mismo procesador, dato NUEVO — lectura de cédulas en LOTE:** tras importar el Excel de personal de obra, las **fotos de cédula/pasaporte (o de la persona con su documento)** subidas en lote/ZIP o incrustadas en el `.xlsx` se envían **una por una** a Claude (edge `leer-cedulas-lote`) para extraer SOLO `tipo de imagen, número de documento, nombre, apellido, nacionalidad y confianza` y emparejar cada foto con su fila; **no se guarda la imagen ni la transcripción en el servidor de la lectura** (la fila de `uso_ia` lleva solo tokens/costo, `meta` vacío) y las fotos se guardan en el bucket **privado** `personal-obra` **solo si el usuario confirma el import** (las no asignadas se descartan al cerrar la pantalla); consentimiento de IA verificado en el servidor (403 `sin_consentimiento_ia`), y el texto/fotos de reportes de Soporte para el resumen de ronda (DB6, solo admin/Tecnología); **ronda DC (29-oct-2026):** lo mismo, ahora también por el canal de **WhatsApp** (texto o transcripción de nota de voz de un número en la lista blanca `sgc.whatsapp_autorizados`); **ronda DB2 (05-nov-2026), un consumidor MÁS del mismo procesador ya declarado arriba:** texto de mensajes de **grupos** de WhatsApp (extracción de hallazgos, resúmenes diarios/semanales, respuesta `consulta_grupo` restringida al archivo de un solo grupo) + descripción de imágenes de grupo (`wa_vision`, tope diario) — ver `docs/WHATSAPP-GRUPOS.md`; **ronda DO (12-nov-2026):** CV (PDF/foto) de un **candidato** a empleo (RRHH › Reclutamiento) — la IA extrae nombre/teléfono/email/resumen de experiencia/educación/cargos previos y los guarda en `rrhh_candidatos.cv_extraido` para revisión humana; **extracción interna de un solo propósito, dentro del edge function — NO se expone al chat de Compa ni al MCP general** (misma distinción que ya aplica a `leer-documento-flota`); además, dentro del módulo Claude › Skills, el borrador de "Pasos"/"Ejemplo" de "Sugerir con IA" (`claude-skill-sugerir`, DO-10e) solo recibe el texto que el propio usuario escribió ("Qué hace"/"Cuándo usarla"), sus roles, y los **títulos/descripciones** (no personas) de las skills que ESE usuario ya puede ver (vía RLS, cliente scoped al JWT — nunca service role, así que nunca se filtran skills de otros roles/equipos sin acceso) | `api.anthropic.com` en `assistant/index.ts:608`, `leer-recibo/index.ts:125`, `leer-cedulas-lote/index.ts` (EA2), `leer-cotizacion/index.ts`, `leer-especificaciones-equipo/index.ts`, `wa-ingest/index.ts` (`consulta_grupo`), `wa-extract/index.ts` (extracción/visión/resúmenes), `rrhh-leer-cv/index.ts`, `claude-skill-sugerir/index.ts` | EE. UU. |
| **Groq** | **IA** — transcripción de voz (principal) | **Audio** de la nota de voz (incluye notas de voz de WhatsApp 1:1, ronda DC, y notas de voz de **grupo**, ronda DB2 — el archivo se descarta tras transcribir, nunca se guarda) | `api.groq.com` en `transcribe-now:38`, `transcribe-audio:25`, `whatsapp-webhook` (vía `_shared/stt.ts`, DC4), `wa-extract/index.ts` (vía `_shared/stt.ts`) | EE. UU. |
| **OpenAI** | **IA** — transcripción de voz (respaldo de Groq) | **Audio** de la nota de voz (incluye WhatsApp 1:1 y de grupo, ver fila de Groq) | `api.openai.com` en `transcribe-now:37`, `transcribe-audio:24`, `whatsapp-webhook` (vía `_shared/stt.ts`, DC4), `wa-extract/index.ts` | EE. UU. |
| **Google — Firebase Cloud Messaging** | Notificaciones push | Token de push + contenido del aviso | `fcm.googleapis.com`, `oauth2.googleapis.com` en `send-push` | EE. UU. / global |
| **Google — Maps Platform** | Geocodificación inversa, lugares, rutas, "snap to roads", resolver enlaces de mapa | Coordenadas / texto de dirección / enlace de mapa | `maps.googleapis.com` (`reverse-geocode`, `routing-directions`), `places.googleapis.com` (`places-search`, `resolve-maps-link`), `roads.googleapis.com` (`snap-to-roads`) | EE. UU. / global |
| **Open-Meteo** | Clima de las obras | **Coordenadas** de la obra (sin dato personal) | `api.open-meteo.com`, `air-quality-api.open-meteo.com` en `sync-weather-obras` | UE (sin dato personal) |
| **OpenStreetMap — Nominatim** | Geocodificación (buscar dirección) | Texto de búsqueda / coordenadas | `nominatim.openstreetmap.org` en `src/shared/context/geocoding.service.ts:13` | UE |
| **Odoo 17** (ERP de la empresa, administrado por Chai Consultoría) | Fuente de verdad de inventario (PoC de **solo lectura**: stock, productos, ubicaciones) | Solo parámetros de consulta (término de búsqueda, IDs de producto/ubicación) y el JWT NO se reenvía; la cuenta técnica es del servidor. Se **reciben** nombres de producto/ubicación/almacén y cantidades (sin dato personal) | `supabase/functions/_shared/odoo-client.ts`, `odoo-api/` (XML-RPC `/xmlrpc/2/*`); secrets `ODOO_*`; caché efímera en memoria del isolate (TTL 15 s–10 min, no persiste) | Por confirmar con Chai Consultoría (hosting del ERP) |
| **RDAP** (`rdap.org`) | Herramienta interna de Tecnología (verificar dominios); **no procesa dato de empleados** | Nombre de dominio | `check-domains/index.ts:166` | — (herramienta interna) |
| **Meta Platforms (WhatsApp Business Cloud API)** — ronda DC, 29-oct-2026 | Canal **1:1** de WhatsApp para Compa (texto y notas de voz) — reemplaza el puente n8n/Evolution, no oficial (ver `docs/WHATSAPP-COMPA.md` §10 y la nota de retiro en `docs/SEGURIDAD.md`) | **Número de teléfono** del empleado que escribe, **contenido del mensaje** (texto o transcripción de la nota de voz — el audio en sí NUNCA se guarda), metadatos de entrega (wa_message_id, estado) | `supabase/functions/whatsapp-webhook/index.ts`, `supabase/functions/_shared/whatsapp.ts`; tablas `sgc.whatsapp_mensajes`/`sgc.whatsapp_conversaciones`/`sgc.whatsapp_autorizados` | EE. UU. / global (infraestructura de Meta) |
| **Cliente WhatsApp Web NO oficial** (`csd-wa-listener`, repo hermano, 05-nov-2026) — **mecanismo de captura** de un número dedicado añadido a los grupos de la empresa, NO un servicio en la nube de terceros | Captura los mensajes de los grupos y los reenvía (firmados por HMAC) a `wa-ingest` — es un programa de automatización de WhatsApp Web (como Baileys/whatsapp-web.js), **no una API oficial de Meta**; corre en una laptop de oficina, no en infraestructura de este repo ni de un proveedor cloud contratado | **Todo lo que pasa por el grupo mientras el número esté en él**: número/nombre del autor de cada mensaje, texto, audio/imagen crudos (solo de paso — el listener los reenvía, no los retiene él mismo más allá de lo operativo) | Repo hermano `csd-wa-listener` (fuera de este código) → POST a `supabase/functions/wa-ingest` | La laptop vive en la oficina de Constructora SD (RD); el dato en reposo queda en Supabase (EE. UU., ver fila Supabase arriba) — **dirección del flujo es de un solo sentido: grupo de WhatsApp → laptop → Supabase, nunca al revés** |

> **Mapas en la web:** hoy la web usa **Google Maps Platform** para las teselas/mapa (migración ya hecha; ya no se usan teselas OSM directas). OpenStreetMap queda solo como geocodificador (Nominatim). En la **app móvil** sí quedan teselas OSM (CI15 — higiene, PROMPT-87).

## 3. Conservación

| Dato | Conservación |
|---|---|
| Cuenta (usuario, cédula, cargo) | Mientras exista la relación laboral/contractual; al eliminar la cuenta se **anonimiza** (CI4), conservando los registros operativos/contables con el usuario como "Usuario eliminado" |
| Ubicación / rutas | Según necesidad operativa de flota (histórico de recorridos); revisable |
| Fotos / firmas / PDFs / audio | Mientras el registro de negocio los necesite (evidencia de obra/inventario/flota/RRHH) |
| Token de push / dispositivo | Mientras el dispositivo esté activo; se borran al eliminar la cuenta o al cerrar sesión |
| Registros contables (conduces, inventario, combustible) | Obligación legal/contable — se conservan aun tras anonimizar al usuario |
| Consentimientos / aceptaciones | Como prueba del permiso, mientras la cuenta exista |
| Mensajes de WhatsApp (`sgc.whatsapp_mensajes`) | **90 días** (cron `sgc-purgar-whatsapp-mensajes`, Ley 172-13) — ronda DC |
| Mensajes de grupos de WhatsApp (`sgc.wa_mensajes_grupo`) + media (`wa-media`) | **180 días** (cron `sgc-wa-purgar-mensajes-grupo`, `sgc.wa_purgar_mensajes_viejos()`) — ronda DB2. El audio NUNCA se conserva más allá de su transcripción (mismo criterio que DC4); la transcripción sí sigue el plazo de 180 días como el resto del mensaje |
| Hallazgos y resúmenes extraídos de grupos (`sgc.wa_hallazgos`, `sgc.wa_resumenes`) | **Sin límite de retención** — a propósito, distinto del archivo crudo de arriba: son productos analíticos derivados (un acuerdo, un monto, un resumen), no el dato personal crudo en sí. Se tratan como registro de negocio (equivalente a una minuta/acta), no como dato personal de conservación acotada. **Esta distinción es una decisión de producto de esta ronda, no una obligación legal verificada — queda explícita en el flag de abajo para que Sonia la confirme** |
| Eventos del puente de grupos (`sgc.wa_eventos`) | **60 días** (cron `sgc-wa-purgar-eventos`) — son logs operativos (heartbeats, errores), no archivo de conversación |

## 3bis. Avisos de WhatsApp — grupos vs. 1:1 (ronda DB2)

- **Aviso dentro del GRUPO** (nuevo, esta ronda): la primera vez que el número
  dedicado entra en modo `memoria`/`consulta` en un grupo, se manda (o se deja
  pendiente de mandar — `wa_grupos.aviso_enviado_en`) el texto configurable
  `wa_config.texto_aviso_grupo`, una sola vez por grupo:
  > "Hola, soy Compa, el asistente con IA de Constructora SD. Estoy en este
  > grupo para llevar memoria de acuerdos y pendientes. Si tienen dudas sobre
  > esto, hablen con Tecnología."
- **Aviso de primer uso en DM (1:1)**: esta ronda **reusa exactamente** el
  mismo aviso/flujo de consentimiento ya documentado para el canal 1:1 de la
  ronda DC (`whatsapp_conversaciones.aviso_primer_uso_en`) — el camino `dm` de
  `wa-ingest` llama al mismo `assistant` en modo WhatsApp, así que no hace
  falta (ni se construyó) un aviso nuevo para ese camino.

## 4. Al tocar el código (recordatorio de la regla)

Si agregas una función que:
- **recoge un dato nuevo** (una columna/tabla/bucket con dato personal nuevo), o
- **llama a un tercero nuevo** (un host externo nuevo en una edge o en el front),

entonces: (1) **actualiza este documento** (fila en §1 o §2), y (2) **avisa en el reporte/HANDOFF** que *la Política de Privacidad y los formularios de Seguridad de datos (Play) / Privacidad de la app (Apple) deben revisarse* antes del próximo envío a tiendas.

## 🔴 Flag — ronda EA2 (24-nov-2026), lectura de cédulas en lote

Sin tercero nuevo (mismo procesador Anthropic, §2) pero **sí un tratamiento nuevo**: documentos de
identidad de **trabajadores de obra (incl. extranjeros)** enviados a la IA **en volumen** (decenas/cientos
por lote) para emparejarlos con el listado. Salvaguardas: consentimiento de IA exigido por el servidor, una
imagen por llamada, sin guardar imagen ni transcripción en la lectura, `uso_ia` solo con metadatos, bucket
privado y solo tras confirmar el import, rate-limit propio (`leer_cedulas_lote_*`). **La Política de
Privacidad y los formularios de Seguridad de datos (Play) / Privacidad de la app (Apple) deben revisarse**
antes del próximo envío a tiendas (la hoja de consentimiento de IA ya nombra la «lectura del documento de
identidad»; confirmar que cubre el uso en lote y a terceros trabajadores que no son usuarios del sistema).

## 🔴 Flag pendiente — ronda DB2 (05-nov-2026), memoria de grupos de WhatsApp

Esta ronda agrega un **dato nuevo** (archivo de grupos de WhatsApp — autor, texto,
transcripción, descripción de imagen) y un **mecanismo de captura nuevo** (cliente
WhatsApp Web NO oficial en una laptop de oficina, repo hermano `csd-wa-listener`).
Por la regla de este documento (§4) y la regla CI13 del CLAUDE.md:

- **Xaviel debe confirmar con Sonia (Legal) si esto requiere aviso/consentimiento
  formal bajo la Ley 172-13** — en particular porque algunos de los participantes
  del grupo (proveedores, terceros) pueden no ser empleados de la empresa y no
  pasan por el flujo de aceptación de políticas de la cuenta SGC (CI3).
- **Revisar si la Política de Privacidad** (`src/assets/politicas/privacidad.md`)
  necesita una sección nueva (o una ampliación de la sección de WhatsApp ya
  existente de la ronda DC) que cubra el archivo de grupos.
- **Revisar si los formularios de "Seguridad de datos" (Google Play) / "Privacidad
  de la app" (App Store)** necesitan actualizarse — aunque esta pantalla es
  SOLO web (sin contrato para `csd-app` esta ronda, ver `PARIDAD.md`), el dato
  de los grupos sigue siendo dato personal tratado por la empresa.
- **No se ha hecho ninguna de las tres cosas de arriba todavía** — queda pendiente
  de la confirmación de Xaviel/Sonia, no de una decisión técnica de esta ronda.

## 🔴 Flag pendiente — ronda DL (10-nov-2026), recap por correo con PDF

Esta ronda agrega un **flujo de salida nuevo** sobre el mismo dato ya declarado en
el flag de arriba (mensajes de grupos de WhatsApp): un **PDF generado por IA**
(resumen + decisiones + pendientes, con nombres de responsables) que se manda
**por correo** a quien Tecnología configure como destinatario del recap de cada
grupo. Es el mismo dato personal de siempre, pero con un **canal de salida
nuevo** (adjunto de correo, guardado 180 días en el bucket `wa-recaps`) que no
existía antes de esta ronda.

- Se mantiene la misma pregunta pendiente de arriba para Sonia/Legal — este
  flujo la hace más urgente, porque ahora el dato derivado **sale** de SGC por
  correo (antes solo vivía en la pantalla de Tecnología).
- El PDF **nunca** incluye la transcripción cruda del chat, solo lo que la IA
  resumió (DL-22) — mitiga pero no resuelve la pregunta de fondo.
- Sigue sin hacerse ninguna actualización a la Política de Privacidad ni a los
  formularios de tienda — mismo pendiente que el flag de arriba, ahora con un
  flujo más para cubrir cuando se resuelva.

## DM1 (ronda DM, 10-nov-2026) — módulo Claude: skills subidas + encuesta

**Dato nuevo (dentro de nuestro propio sistema, no un tercero nuevo):** el
módulo Claude (`docs/CLAUDE-MODULO.md`) guarda, en el bucket privado
`claude-skills`, **el contenido que cada persona sube como "skill"** (archivo
`.md`/`.zip`/texto suelto) — puede ser cualquier texto que la persona escriba,
escaneado por secretos antes de guardarse (DM-05) pero no revisado por un
humano salvo que se proponga a rol/empresa (DM-06/07). `sgc.claude_skills` +
`sgc.claude_skill_versiones` guardan metadatos (nombre, descripción, dueño,
hash) — RLS: lo mío + lo publicado para mi rol/empresa.

También nuevo: `sgc.claude_encuesta_respuestas` — respuestas (texto libre) de
la encuesta corta de auditoría N1c, ligadas a `usuario_id` y a un snapshot de
su rol. Visible para la propia persona y para `tecnologia.claude_auditoria`.

**Anthropic sigue siendo el mismo tercero ya declarado arriba** — este módulo
NO envía nada a la API de Anthropic desde el backend; la persona misma sube el
archivo descargado a su cuenta de Claude, un paso manual fuera de SGC. El
conector de **lectura** de skills (DM-14, `mis_skills_claude`/`leer_skill_claude`)
sí sería un flujo nuevo hacia Claude **cuando se encienda** (hoy apagado,
`claude_skills_conector='false'`) — se revisará este documento otra vez en ese
momento, no antes.

- 🔴 Pendiente de revisar: la Política de Privacidad y los formularios de
  "Seguridad de datos"/"Privacidad de la app" no mencionan todavía que el SGC
  guarda archivos que la persona sube voluntariamente como "skill". Bajo
  riesgo (dato que la propia persona decide subir, con escaneo de secretos),
  pero debe anotarse en la próxima revisión de esos documentos.

## Ronda DS (16-nov-2026) — integración con Odoo (CI13)

- **Odoo (tercero ya declarado, ahora con escritura).** SGC publica a Odoo traslados (origen, folio, almacenes, artículos y cantidades), órdenes de compra (proveedor, líneas, cuenta analítica) y ajustes de inventario. En el chatter del picking se escribe el nombre de la persona que despachó o recibió (texto plano, sin correo). Se leen de Odoo almacenes, cuentas analíticas, productos y proveedores. Todo apagado por política hasta que Tecnología lo encienda y solo contra hosts permitidos.
- **Cuenta de integración.** Hoy una cuenta de Tecnología con permisos amplios; para producción se pide un usuario dedicado con permisos mínimos (paso físico con el proveedor de Odoo).
- **QR en el conduce.** Token firmado con vencimiento que abre la pantalla de recibir/firmar; no contiene datos personales.
- ✅ Política de Privacidad actualizada (18-nov-2026, §5: Odoo, nombre en el historial y PDF firmado). ✅ Resumen en inglés actualizado (21-nov-2026, mismo alcance). El frontmatter sigue en `borrador` / `2026-10-30` (pendiente de revisión legal; no se sube versión). 🔴 Pendiente humano: reflejarlo en los formularios de Seguridad de datos (Google Play) y Privacidad de la app (App Store).
- **PDF firmado del conduce como adjunto en Odoo (ADR 19):** cuando se encienda la fase de expansión, el PDF del conduce (con firmas) se adjunta como `ir.attachment` al traslado en Odoo. Política de Privacidad ya lo menciona; formularios de tienda pendientes.

## EG2 (07-dic-2026) — texto transcrito de cotizaciones
`tec_cotizaciones.detalle_texto` guarda la transcripción que la IA (Anthropic, ya declarado) hace del PDF/foto de la cotización de un proveedor (nombres de empresa, precios, condiciones). Sin tercero nuevo. Revisar la Política de Privacidad y los formularios de tienda por el nuevo dato guardado.

## EM (22-dic-2026) — Alquiler de maquinaria y personas externas
**Dato nuevo, personas de FUERA de la empresa (CI13 — revisar Política de Privacidad y formularios de tienda).** El módulo Alquiler guarda, de las personas externas del cliente: nombre, teléfono (y correo si lo dan; si no, un usuario sintético `@externo.constructorasd.com` que no recibe correo), el papel (operador/supervisor), y lo que ellas reportan: horario, horómetro, qué hicieron y la **foto del talonario** (con la firma del supervisor del cliente) en el bucket privado `alquiler`. También `clientes` (nombre, RNC, contacto). Quién lo ve: solo gestión de alquiler (admin, Jefe de Flota, Logística, Dirección) y cada persona sus propios contratos; el externo no ve nada más del sistema (política restrictiva `em10_externo_fuera` en todas las tablas) ni sale en el directorio ni en el chat. Al cerrar el contrato su acceso se desactiva. **Sin terceros nuevos.**
**Reportes con voz (EL2/EM5):** la voz se transcribe con Groq y el texto se resume con Anthropic (ya declarados); el audio se borra a los 90 días de cerrado el reporte.
**Editar desde Claude (EM18):** las ediciones pasan por borrador con «antes → después» y por la RLS de cada pantalla; no hay terceros nuevos (Anthropic ya declarado).
