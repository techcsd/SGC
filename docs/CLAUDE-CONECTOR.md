# Claude Desktop ↔ SGC — el conector MCP (CR1)

> Qué es esto y por qué existe: Eduardo NG pidió poder usar el SGC desde **Claude
> Desktop** (su propia cuenta, su propio modelo) sin pasar por Compa. La vía
> correcta (no es "la API de Claude" — eso es para que *nuestro* código le hable a
> Claude) es un **servidor MCP remoto** dentro de Supabase, con **login OAuth por
> persona**: cada quien conecta con su cuenta del SGC y Claude solo ve lo que esa
> persona ve. Contexto completo: `CONTEXTO-ACTUALIZACION-51.md` (`imp 18102026`).

**Lo confirmado hoy (18-oct-2026), con fecha, releyendo las fuentes actuales** (no
de memoria — esto es beta y cambia):

## 1. Claves de firma (CR2) — YA NO ES UN PROBLEMA

Verificado por API (`GET /v1/projects/{ref}/config/auth/signing-keys`, Management
API, solo lectura):

| Entorno | Clave en uso | Legado HS256 |
|---|---|---|
| **dev** (`fzfrnrvndzrjwyvdpkgg`) | `ES256`, `status: in_use`, desde **21-sep-2026** | `status: previously_used` (ya rotada) |
| **prod** (`jeeqhgccqefbqilntcpu`) | `ES256`, `status: in_use`, desde **27-jun-2026** | `status: previously_used` (ya rotada) |

**Ambos entornos ya firman con clave asimétrica.** No hace falta migrar nada —
el hallazgo CR2 del CONTEXTO-51 (que suponía que podíamos seguir en HS256) no
aplica: alguna migración anterior ya lo resolvió. Ningún riesgo de romper login,
Compa, Storage o Realtime por este cambio porque **no hay cambio que hacer**.

Fuente: [Supabase — JWT Signing Keys](https://supabase.com/docs/guides/auth/signing-keys)
confirma que `withSupabase()` (el middleware del servidor MCP) **rechaza tokens
HS256 legacy** y exige que el proyecto firme con ES256/RS256 — por eso importaba
verificar esto primero.

## 2. El servidor OAuth 2.1 de Supabase Auth

Fuentes: [OAuth 2.1 Server](https://supabase.com/docs/guides/auth/oauth-server) ·
[Getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started) ·
[MCP Authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) ·
[Build your own MCP server](https://supabase.com/docs/guides/ai-tools/byo-mcp).

- Se activa con 3 campos en la config de Auth del proyecto: `oauth_server_enabled`,
  `oauth_server_authorization_path` (la ruta de **nuestra** pantalla de
  consentimiento, p. ej. `/oauth/consent`), `oauth_server_allow_dynamic_registration`.
- **Se puede activar por la Management API** (`PATCH /v1/projects/{ref}/config/auth`)
  — el CONTEXTO-51 no sabía si el panel era la única vía; **sí hay API**, y
  funcionó: **activado en dev hoy mismo, sin que Xaviel tuviera que hacer clic.**
- Discovery: `GET https://<ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1`
  → trae `authorization_endpoint`, `token_endpoint`, `registration_endpoint`,
  `jwks_uri`, `code_challenge_methods_supported: ["S256","plain"]`.
- La pantalla de consentimiento la construimos nosotros con
  `supabase.auth.oauth.getAuthorizationDetails(authorization_id)` (trae
  `client.name`, `redirect_uri`, `scope`) y `.approveAuthorization(id)` /
  `.denyAuthorization(id)` (ambas devuelven `{ redirect_url }` para mandar de
  vuelta al cliente). Si el usuario ya había consentido antes,
  `getAuthorizationDetails` devuelve directo `{ redirect_url }` (sin
  `authorization_id`) → redirigir sin mostrar nada.
- Si no hay sesión: mandar a `/login?redirect=/oauth/consent?authorization_id=<id>`
  y volver con el mismo `authorization_id` tras iniciar sesión.

**Estado real en dev, verificado hoy:**
```
oauth_server_enabled = true
oauth_server_allow_dynamic_registration = true
oauth_server_authorization_path = "/oauth/consent"
```
Activado vía API hoy (18-oct). **Prod sigue apagado** (`oauth_server_enabled:
false`) — se activa en el mismo paso que el resto de FASE 9 (promoción), con OK
de Xaviel, no antes.

## 3. El servidor `mcp` (edge function)

- Patrón oficial (de `byo-mcp`): `pipeline([withOAuthProtectedResource(),
  withSupabase({auth:'user'})], handler)` de `npm:@supabase/middleware@1` +
  `npm:@supabase/server@1`, con `npm:@modelcontextprotocol/server@^2.0.0`
  (`createMcpHandler`, `McpServer`) para el protocolo MCP (Streamable HTTP) y
  `npm:zod@^4.3.6` para los schemas de cada tool.
- **Gotcha real, encontrado hoy:** el cliente que entrega `withSupabase()` NO
  tiene forma de fijar el schema por defecto (a diferencia de
  `createClient(url,key,{db:{schema:'sgc'}})` que usa `assistant/index.ts`) — se
  necesita `supabase.schema('sgc').rpc(...)` en **cada** llamada dentro del `mcp`.
  Sin esto, el error es `Could not find the function public.<rpc> in the schema
  cache` (lo confirmé probándolo: falló así, se corrigió con `.schema('sgc')`).
- `verify_jwt = false` en `supabase/config.toml` **a propósito** (comentado en el
  archivo): el gateway de Supabase no sabe validar tokens OAuth de este recurso
  (audiencia/`client_id`); `withSupabase` los valida él mismo contra el JWKS.
- El cliente MCP debe mandar `Accept: application/json, text/event-stream`
  (Streamable HTTP) — sin eso, `createMcpHandler` responde 406.

**Verificado hoy en dev (edge `mcp` v2), evidencia real:**
1. `POST /functions/v1/mcp` sin token → **401** con
   `WWW-Authenticate: Bearer resource_metadata="https://fzfrnrvndzrjwyvdpkgg.supabase.co/functions/v1/mcp/oauth-protected-resource"`.
2. Esa URL de metadata → **200**, `{"resource":".../functions/v1/mcp",
   "authorization_servers":[".../auth/v1"],"bearer_methods_supported":["header"]}`.
3. `tools/list` con un usuario real (`qa_admin`, sesión por magic link) → devuelve
   la única tool de esta fase (`quien_soy`).
4. `tools/call quien_soy` → **devuelve la identidad real del usuario**
   (`nombre, roles, modulos, es_admin, usuario_id` — igual que `sgc.quien_soy()`
   vía Compa), confirmando que `withSupabase` + RLS funcionan igual que el
   patrón de `assistant/index.ts`.
5. Token inválido/mal formado (sin `kid`) → **401**
   `INVALID_JWT` con mensaje claro.
6. **Registro dinámico de cliente probado con el `redirect_uri` real de Claude**
   (`POST /auth/v1/oauth/clients/register` con
   `redirect_uris:["https://claude.ai/api/mcp/auth_callback"]`) → **201**,
   `client_type: "public"`, `token_endpoint_auth_method: "none"` (PKCE puro, sin
   secreto — correcto para un cliente público como Claude Desktop).

**Lo que falta probar** (necesita el consentimiento real — llega con FASE 3): el
ciclo completo autorización→consentimiento→token con **MCP Inspector**
(`npx @modelcontextprotocol/inspector`) y, más adelante, con **Claude Desktop
real** (pendiente físico, ver lista de pedidos).

## 4. Claude Team — DCR vs identidad publicada (pregunta de FASE 0.2, respondida)

Fuente: [Authentication for connectors](https://claude.com/docs/connectors/building/authentication).

Claude ofrece 3 formas de identificarse ante un servidor MCP:
1. **DCR** (registro dinámico, RFC 7591) — Claude se registra solo en cada
   conexión nueva. Pensado para "listados universales".
2. **CIMD** (Client ID Metadata Document) — identidad publicada estable, para
   quien tiene una URL por cliente.
3. **Credenciales que Anthropic ya tiene** — para integraciones empresariales de
   alto tráfico.

**Respuesta aplicable al SGC: usamos DCR.** Supabase Auth no implementa CIMD ni
tiene un acuerdo con Anthropic para credenciales pre-cargadas — su servidor OAuth
expone `registration_endpoint` (RFC 7591 estándar), que es exactamente lo que DCR
necesita, y ya lo probé funcionando con el `redirect_uri` real de Claude (arriba).
En Claude Desktop, al agregar el conector personalizado, la opción correcta es
**"Register automatically"** (no "Use Claude's published identity", que
necesitaría que Supabase soportara CIMD — no lo hace hoy).

**`redirect_uri` de Claude (lista blanca para FASE 3.4):**
- `https://claude.ai/api/mcp/auth_callback` (Claude.ai web, Desktop, móvil, Cowork)
- `https://claude.com/api/mcp/auth_callback` (alias, algunas superficies)
- Claude Code usa loopback (`http://localhost:{puerto}/callback`) — **no aplica**
  aquí: esta ronda es para usuarios del SGC en Claude Desktop/web, no para Claude
  Code conectándose como agente.

PKCE: Claude siempre manda `code_challenge_method=S256` — el discovery de
Supabase ya lo anuncia (`code_challenge_methods_supported`).

**En Team/Enterprise**: solo Owners/Primary Owners agregan el conector a nivel
organización; luego cada miembro lo conecta con su propia cuenta del SGC (eso es
lo que ya decía el CONTEXTO-51, confirmado por la doc de Claude).

## 5. Verificado con Claude Desktop real — ✅ 19-oct-2026

El flujo manual (curl + magic link) ya probaba que el servidor respondía
correcto en cada paso por separado. **Confirmado además con el cliente real**:
Xaviel (ya Owner de la organización en claude.ai) agregó el conector
`https://jeeqhgccqefbqilntcpu.supabase.co/functions/v1/mcp` en **Settings ›
Connectors**, lo conectó con su propia cuenta del SGC (ciclo completo:
Connect → `/oauth/consent` en prod → Permitir a Claude → vuelta a Claude) y le
preguntó algo real — Claude respondió con datos correctos de su cuenta. Ciclo
de punta a punta (DCR → consentimiento → token → `tools/call`) confirmado con
el cliente real, no solo con el protocolo simulado.

## 5b. Gotcha real — el servidor OAuth valida el header `Origin` (CSRF)

`GET /auth/v1/oauth/authorizations/{id}` (lo que llama
`getAuthorizationDetails`) y seguramente `approveAuthorization`/
`denyAuthorization` **rechazan cualquier `Origin` que no sea el `site_url`
exacto del proyecto** (`https://dev.sgcconstructorasd.com` en dev) con
`400 "unauthorized request origin"` — verificado hoy con el mismo token real
mandando `Origin: http://localhost:4200` (falla) vs `Origin:
https://dev.sgcconstructorasd.com` (200 OK) vs sin `Origin` (200 OK, server-to-
server). **Consecuencia:** `/oauth/consent` no se puede probar de punta a
punta corriendo `ng serve` en `localhost:4200` contra el backend de dev — hay
que probarlo ya desplegado en `dev.sgcconstructorasd.com` (o un dominio que
coincida con el `site_url` configurado). Las capturas de FASE 3 se hicieron
interceptando la respuesta de red con los datos reales (mismo cliente DCR,
mismo `redirect_uri`) en vez de pelear con esto — la mecánica de fondo
(`curl` con el `Origin` correcto) está verificada aparte.

## 5c. Hallazgo real — CORS: faltaba `x-sgc-client` en el allow-list

`SupabaseService` (web) manda el header `x-sgc-client` en **todas** sus
llamadas (incluida `functions.invoke`, no solo `.from()/.rpc()` — CQ3). El
`corsHeaders` de `claude-borrador` (copiado del patrón de `assistant`) no lo
incluía → el navegador bloqueaba el `POST` real en el preflight ("Request
header field x-sgc-client is not allowed"), aunque una llamada por `curl`/Node
(sin CORS) funcionaba perfecto — así se detectó: la página `/borrador/:id`
fallaba en el navegador pero el edge function respondía bien por fuera de él.
**Se corrigió en `claude-borrador` Y en `assistant`** (mismo defecto,
reproducido con un `OPTIONS` directo contra la edge real en dev — ver FASE 4).
**Pendiente (fuera de esta ronda):** otras 26 edge functions comparten el
mismo `corsHeaders` sin `x-sgc-client`; ninguna de las que se invocan desde el
navegador con este patrón debería tenerlo si hace falta — queda para una
pasada de Tecnología (barrido simple, grep del patrón).

## 6. Diagnóstico — qué mirar si algo falla
- **"Connect" falla / no aparece el conector** → revisar que
  `oauth_server_enabled=true` en el entorno correcto y que el `redirect_uri` que
  mandó el cliente esté en la lista blanca (si no, nuestra pantalla de
  consentimiento lo bloquea con aviso rojo — FASE 3.4).
- **401 al llamar una tool** → token expirado, de otra audiencia, o
  `claude_conector_activo=false`/`claude_conector_solo_autorizados=true` sin
  estar en la lista (FASE 2 parámetros) — mensaje siempre explica cuál.
- **503** → interruptor general apagado (`claude_conector_activo`).
- **429 / límite** → `claude_conector_max_hora` (120/persona/hora).
- **`Could not find the function public.X`** → falta `.schema('sgc')` en esa
  llamada nueva (gotcha de arriba).
- **Apagar/revocar** → Admin › Claude (interruptor general) o Perfil › Claude /
  Admin › Claude → Revocar (por persona) — FASE 5/6.

## 7. Lista blanca de clientes (para FASE 3.4)
```
https://claude.ai/api/mcp/auth_callback
https://claude.com/api/mcp/auth_callback
```
Cualquier cliente registrado con otro `redirect_uri` → aviso rojo en
`/oauth/consent`, bloqueado salvo `claude_conector_clientes_extra=true`.

## 8. RPC y edges de alto riesgo (FASE 5) — rechazan tokens OAuth

**No es exhaustivo** (el schema completo de `sgc` tiene cientos de funciones);
es el inventario real de lo que la propia web llama para administración de
usuarios/roles/permisos/claves/acceso-a-dev/fusión de cuentas, encontrado con
`pg_proc` + grep de `rpc('...')` en `src/shared/services/{admin,roles}.service.ts`
y las edges `admin-*`. Cada una llama `sgc.rechazar_si_cliente_oauth()` (`raise
42501` si `auth.jwt()->>'client_id'` no es nulo) como PRIMERA línea del cuerpo —
regla 19, mismo cuerpo verificado hoy en vivo contra dev.

**RPC** (`sql/2026-10-18-cr1-fase5-seguridad.sql`):
`assign_roles` (asignar/quitar roles) · `eliminar_rol` · `dev_acceso_agregar` /
`dev_acceso_quitar` (CC2, quién entra a dev) · `hacer_conductor` (otorga rol
chofer) · `fusionar_usuarios` (destructivo) · `otorgar_permiso_extra` /
`revocar_permiso_extra` · `otorgar_permiso_combustible_retro` /
`revocar_permiso_combustible_retro` · `set_rol_comparte_ubicacion`.

**Edges `admin-*`** (mismo patrón: `rechazar_si_cliente_oauth()` justo después
de validar la sesión, antes del chequeo `is_admin`): `admin-create-user`,
`admin-deactivate-user`, `admin-reset-user-password`, `admin-delete-user`,
`admin-resend-invite`, `admin-entrar-como`, `admin-fin-impersonacion`,
`admin-procesar-eliminacion`, `admin-crear-usuario-test`,
`admin-usuario-test-login`, `admin-set-password`.

**`claude-conexiones`** (nueva, FASE 5): `desconectar` (la propia persona,
self-service, `auth.oauth.listGrants`/`revokeGrant` con su propio JWT — REST
`GET`/`DELETE /auth/v1/user/oauth/grants`, sin service role) · `revocar` (solo
admin, para otra persona — no existe un endpoint "admin" para revocar el grant
de un tercero, así que se emite una sesión real de esa persona con la service
role, como el puente de WhatsApp, y se llama el mismo endpoint self-service con
ESE token, solo dentro de esta edge).

**Hallazgo de seguridad no planeado, encontrado auditando esto mismo**
(`sql/2026-10-18-cr1-fase5-revoca-grant-publico-resend-key.sql`):
`sgc.get_resend_api_key()` en **dev** tenía `GRANT EXECUTE ... TO PUBLIC` —
cualquiera, **sin login**, podía pedir la API key real de Resend por REST.
Verificado con una llamada anónima real (sin imprimir el secreto). **Prod no
tiene este problema** (solo `postgres`+`service_role`, verificado aparte) — es
una desviación de dev, ya corregida para que dev quede igual a prod.

**Pendiente (fuera de esta ronda, para Tecnología):** comparando los grants
`PUBLIC` de `sgc` entre dev y prod aparecieron ~30 funciones más con grant
`PUBLIC` en dev que no están en prod — la mayoría son probablemente inocuas
(ya validan `auth.uid()`/rol internamente, a diferencia de `get_resend_api_key`
que no validaba nada), pero no se revisaron una por una. Vale una pasada
dedicada.

**Pruebas negativas (FASE 5), todas verificadas hoy:**
- Token con `client_id` simulado (vía `set_config('request.jwt.claims', …)`,
  mismo patrón de smoke que usa el repo) contra `set_rol_comparte_ubicacion` →
  **rechazado con 42501** y el mensaje en español.
- La misma llamada sin `client_id` → pasa (no la bloquea nuestro guard).
- `admin-crear-usuario-test` con una sesión normal de admin → sigue
  funcionando igual que antes (400 de validación normal, no 403 del guard).
- `claude-conexiones` acción `revocar` sin ser admin → 403.
- `buscar_usuarios` por MCP → ya no trae `email`, solo `id`+`nombre`.

## 9. Paso a paso — Owner de Claude Team y cada persona

**Una sola vez, el Owner/Primary Owner de la cuenta Claude Team/Enterprise de
la empresa** (pendiente saber quién es — lista de pedidos de FASE 0):
1. En claude.ai (web), **Configuración de la organización › Conectores**.
2. **Agregar conector personalizado** → pega `https://<ref>.supabase.co/functions/v1/mcp`
   (el de **prod**, una vez promovido; en pruebas, el de dev) → nómbralo **SGC**.
3. En **OAuth client**, elige **"Register automatically"** (DCR — §4: Supabase
   no soporta CIMD ni tiene credenciales pre-cargadas con Anthropic).
4. Déjalo disponible para el equipo.

**Cada persona**, luego: Perfil › Claude (web) tiene los 3 pasos completos
(copiar enlace, Claude Desktop → Conectores, Connect → login → Permitir a
Claude). El enlace es el **mismo** que puso el Owner — cada quien solo conecta
*su propia cuenta del SGC* al tocar Connect.

## 10. Qué ve Claude y qué no (resumen para quien pregunte)

**Ve**: exactamente lo que esa persona ve en el SGC (RLS real, su rol y
módulos) — listados, fichas, resúmenes, lo mismo que le mostraría la pantalla.
**Prepara** (no crea) tareas/requisiciones/conduces/rutas como borrador.
**Nunca ve**: lo que esa persona no ve, claves/secretos/API keys, configuración
del sistema, permisos de otros, ni puede ejecutar SQL libre (§8). **Nunca
crea/aprueba/borra nada por sí mismo** — toda escritura pasa por un borrador
que la persona confirma en el SGC. Todo lo que Claude toca queda en
`sgc.claude_llamadas` y, si escribió un borrador confirmado, en Auditoría con
`origen = claude`.

## 11. CS5 — cobertura total por módulo (19-oct-2026)

Diagnóstico de la ronda CS: las 52 herramientas de antes cubrían inventario,
requisiciones, flota, rutas, conduces, proyectos/obras, bitácoras, tareas,
reuniones, ayuda y usuarios — **pero no** Dev notes/Notas, Mensajes, Soporte,
Documentos, Legal, RRHH, Compras, Administración (lectura) ni Auditoría. La
prueba: Claude Desktop, al preguntarle por "Dev notes", contestó honestamente
que no tenía herramienta y lo dejó en `reportar_gap` (un gap real, no un bug).

**`que_puedo_consultar`** (nueva) — catálogo vivo: por módulo, `puede_ver`
(con los permisos reales de quien pregunta) + qué herramienta(s) usar. Mismo
predicado que la barra lateral (`sgc.tiene_modulo`/`sgc.is_admin`). Las
instrucciones del servidor (MCP y Compa) le dicen a Claude que la llame
PRIMERO cuando no sepa dónde buscar.

**Herramientas nuevas de esta ronda** (todas solo lectura, `modulos: null` =
sin gate, como ya era Mensajería/Notas/Mis tareas en la web):

| Herramienta | RPC | Módulo | Notas |
|---|---|---|---|
| `mis_notas` | `mis_notas_resumen` | ninguno (identidad: propias + compartidas) | Dev notes (solo si `es_desarrollador`) + Notas generales; imágenes → `[imagen]`, nunca la ruta interna |
| `mis_mensajes` | `mis_conversaciones_resumen` | ninguno (identidad) | Solo el ÚLTIMO mensaje de cada conversación + no-leídos, nunca el historial completo |
| `mis_reportes_soporte` | `mis_reportes_soporte` | ninguno (identidad) | Reportes que el propio usuario envió a Tecnología |
| `listar_plantillas_documento` | `listar_plantillas_documento` | `documentos` | Solo metadatos (nombre/categoría), nunca el HTML/docx |
| `listar_expedientes_legales` | `listar_expedientes_legales` | `legal` | Metadatos del expediente; la RPC revalida el módulo (defensa en profundidad) |
| `listar_aprobaciones_legales` | `listar_aprobaciones_legales` (ya existía) | `legal` | Reusa la RPC que ya usa `/legal/aprobaciones` |
| `directorio_empleados` | `directorio_empleados` (ya existía) | `rrhh` | Nombre/cargo/activo — **nunca sueldo** (la RPC ni lo selecciona) |
| `mis_ordenes_de_compra` | `mis_ordenes_de_compra` (ya existía) | `compras` | Identidad: solo las del propio usuario |
| `mis_solicitudes_movimiento` | `solicitudes_movimiento_listar` (ya existía) | `ingenieria`/`transporte`/`flota` | Reusa la RPC de la pantalla real |
| `mi_rendimiento` | `incentivo_mi_rendimiento` (ya existía) | ninguno (identidad) | Solo el propio rendimiento del chofer |
| `mi_actividad_auditoria` | `auditoria_listar` (ya existía) | `admin` | La RPC ya exige `puede_ver_auditoria()` — doble gate |
| `listar_usuarios_admin` | `listar_usuarios_admin` | `admin` | Nombre/correo/roles — **nunca** contraseñas/PINs |

**Herramientas EK (agentes personales y calendario)**

| Herramienta | RPC | Alcance |
|---|---|---|
| `crear_recordatorio` | `agente_recordatorio_crear` | identidad estricta (solo para uno mismo, `auth.uid()`) |
| `mis_recordatorios` | `agente_mi_panel` | identidad estricta (solo los suyos) |
| `mis_entregables` | `agente_mi_panel` | identidad estricta (solo los suyos) |
| `estado_entregas_equipo` | `agente_mi_equipo` | solo jefes: devuelve únicamente a las personas que ya puede ver según permisos existentes |
| `preguntar_a_agente` | `agente_solicitud_crear` | crea la solicitud entre agentes; NUNCA inventa la respuesta |
| `mi_agenda` | `calendario_mis_eventos` | identidad estricta (solo su calendario espejo + capas SGC de su alcance) |

**Exenciones documentadas** (el guard `scripts/cobertura-conector.mjs` las
acepta; motivo por qué NO tienen herramienta propia esta ronda):

| Módulo/pantalla | Motivo |
|---|---|
| `plantillas` (crear/editar plantillas) | Es edición, no lectura — fuera de alcance de un conector de solo lectura; se cubre si algún día hay `proponer_*` |
| `obra` (Producción de Obra) | Sin pantallas propias construidas aún en este repo (AT6 — ver roles.service.ts); nada que cubrir todavía |
| `plataforma` (personalización launcher app) | Preferencia de UI de la app móvil, no dato de negocio — no aplica a un conector de datos |
| `sistema` (Historial de versiones, Guía de herramientas) | DH3 — pantallas de navegación informativas, sin dato de negocio propio; `changelog_reciente`/`buscar_ayuda` ya cubren lo consultable |
| `tecnologia` (compras tec., inventario de equipos) | Pendiente — próxima ronda (contexto 53+) |
| `reuniones` | Ya cubierto por `mis_reuniones`/`acuerdos_pendientes`/`resumen_reunion` (identidad estricta, `modulos: null` — no se declaran bajo `reuniones` a propósito, ver PERMISOS-TOOLS.md) |
| Políticas (`/politicas/*`) | Contenido público y estático (no hay tabla en BD); se puede leer directo por URL, no necesita una herramienta del conector |
| Dudas | Ya cubierto por `buscar_ayuda` (existía antes de esta ronda) |

**CS10 — el calendario de Google NO se expone al conector** en esta ronda
(decisión pendiente para más adelante): `mis_reuniones`/`resumen_reunion`
siguen leyendo solo lo que ya vive en `sgc.reuniones`. Darle a Claude acceso al
calendario de Google de cada persona es una decisión de alcance mayor (abre la
puerta a leer reuniones que nunca pasaron por el SGC) que no se tomó en CS10.

**Compa (`canales`)**: todas las herramientas nuevas de esta tabla se
agregaron con `canales: ["compa", "mcp"]` — Compa las comparte también, salvo
que el propio registro diga lo contrario. Ninguna nueva excluye a Compa (no
hay razón: son lectura, mismo recorte de permisos).

**`scripts/cobertura-conector.mjs`** (enganchado a `release-check`): compara
los módulos de `MODULOS_DISPONIBLES` (+ las pantallas "siempre visibles" —
Dev notes/Notas, Mensajes, Soporte, Requisiciones) contra `modulos` en
`_shared/herramientas.ts`, y contra la tabla de exenciones de esta sección.
Falla si un módulo no aparece en ninguna de las dos.

## §12. CX2 (24-oct-2026) — fase 1 del plan de acceso completo de Xaviel

9 herramientas nuevas, **solo canal `mcp`** (no Compa — ver justificación y
tabla completa en `supabase/functions/assistant/PERMISOS-TOOLS.md` sección
"CX2"): `listar_reportes_soporte`, `detalle_reporte_soporte`,
`resumen_reportes_soporte`, `cambiar_estado_reporte` (escritura directa,
admin-only), `ver_gaps_registrados` (reusa `consultas_no_atendidas_listado`,
ya existía), `detalle_nota`, `crear_nota` (escritura directa), `actualizar_nota`
(escritura directa), `mover_nota_a_grupo` (escritura directa). Migración
`sql/2026-10-24-cx2-conector-soporte-notas.sql`. Nuevo modo de ejecución,
`escrituraDirecta` (distinto de `write`/borrador): ejecuta YA MISMO con los
permisos reales de quien llama — reservado a lo que la nota de Xaviel marcó
bajo riesgo (notas propias, estado de un reporte de soporte). Fases 3-5 de la
nota (visibilidad admin, más `proponer_*`, dev/ops) **no se empezaron** —
quedan listadas en `PERMISOS-TOOLS.md`.

## §13. CY (25-oct-2026) — fases 3-4-5 del plan de acceso completo de Xaviel

18 herramientas más, completando las fases 3-5 de la nota (tabla completa en
`supabase/functions/assistant/PERMISOS-TOOLS.md` sección "CY"): 9 de
visibilidad admin (`conexiones_claude`, `estado_envios_automaticos`,
`reglas_de_alertas`, `historial_importaciones`, `detalle_compra_tecnologica`,
`listar_documentos_generados`, `bitacora_detalle`, `echada_detalle`,
`errores_recientes`) y 9 borradores nuevos (`proponer_cambio_tarea`,
`proponer_reunion`, `proponer_cancelar_reunion`, `proponer_cerrar_acuerdo`,
`proponer_decision_requisicion`, `proponer_orden_de_compra`,
`proponer_entrada_inventario`, `proponer_solicitud_movimiento`,
`proponer_correccion_conduce`, `proponer_mantenimiento`, `proponer_bitacora`,
`proponer_decision_legal`, `proponer_actualizacion_expediente`,
`proponer_mensaje`, `proponer_cambio_envio_automatico`, `proponer_probar_envio`,
`proponer_nota_de_version`). Migración `sql/2026-10-25-cy-conector-fases-3-4-5.sql`.
Todas `canales: ['mcp']`.

**✅ 4 ítems quedan fuera por decisión final de Xaviel (25-oct-2026, preguntado
directo — no es una omisión ni algo pendiente de decidir)**: `sesiones_de_usuario`
y `proponer_cambio_usuario` — las RPCs equivalentes (`mis_sesiones`,
`assign_roles`) YA llaman `sgc.rechazar_si_cliente_oauth()`, es decir, el
proyecto ya había decidido que esa familia no se expone a un cliente OAuth como
Claude Desktop, y Xaviel confirmó mantenerlo así; `reintentar_sync_calendario` y
`proponer_revocar_conexion_claude` necesitarían que el mecanismo de confirmar un
borrador invoque OTRA edge function (hoy solo ejecuta RPCs) — Xaviel confirmó no
extenderlo por estos 2 casos de uso bajo; `cambios_pendientes_de_publicar`/
`version_por_usuario` y `avisos_de_seguridad` necesitan infraestructura nueva que
Xaviel confirmó que no vale la pena todavía — detalle completo en
`PERMISOS-TOOLS.md`. **Con esto, el "SGC Connector – Full Access Improvement
Plan" de Xaviel queda completo: las 5 fases están construidas o decididas
explícitamente en su contra — nada sigue abierto.**

## DM4 (ronda DM, 10-nov-2026) — conector de skills (fase 2, apagado)

El módulo Claude (`docs/CLAUDE-MODULO.md`) agrega una fase 2 al conector:
`mis_skills_claude` y `leer_skill_claude(slug)` (solo lectura), diseñadas y
probadas esta ronda pero **detrás de un apagador** (`sgc.parametros.claude_skills_conector`,
`'false'`): mientras esté apagado, ambas RPC responden con un error claro en
vez de datos. Encenderlo es decisión de Xaviel, después de revisar
`docs/CLAUDE-AUDITORIA.md`. Detalle técnico (límite de tamaño, por qué un .zip
no se puede leer así, patrón de `set_config` para la gate de permisos) en
`PERMISOS-TOOLS.md` y `sql/2026-11-10-dm4-claude-skills-conector.sql`.

## EM14 / EM18 (1.249.0) — vincular OC, cerrar y EDITAR desde Claude
Regla: **Claude puede editar lo mismo que la persona puede editar en esa pantalla, ni más ni menos** (mismas RPC y RLS, nunca service role). Toda edición es un **borrador** («nada se cambia sin tu OK»): la tarjeta del borrador muestra **antes → después** campo por campo (se calcula con `editar_registro(…, p_aplicar=false)`, que no escribe) y la persona confirma con un clic en `/borrador/:id`.

| Herramienta | RPC | Módulo |
|---|---|---|
| `proponer_vincular_oc_requisicion`, `proponer_cerrar_requisicion`, `ordenes_de_requisicion` | `requisicion_vincular_oc`, `requisicion_cerrar_ref`, `requisicion_ordenes_de` | inventario |
| `proponer_edicion_requisicion` (cabecera) | `editar_registro('solicitudes_material')` | inventario |
| `proponer_edicion_vehiculo`, `proponer_vehiculo` | `editar_registro('vehiculos')`, `crear_registro('vehiculos')` | flota |
| `proponer_edicion_proyecto`, `proponer_proyecto` | `editar_registro('proyectos')`, `crear_registro('proyectos')` | proyectos |
| `proponer_edicion_personal_obra` | `editar_registro('personal_obra')` | proyectos |
| `proponer_edicion_mantenimiento` | `editar_registro('mantenimientos')` | flota |
| `proponer_edicion_reunion` | `editar_registro('reuniones')` | reuniones |
| `proponer_cierre_conduces` | `conduces_cerrar_en_su_momento` | inventario |
| `proponer_transferencia_conduce` | `ofrecer_transferencia_conduce` | inventario |
| `proponer_contrato_alquiler`, `proponer_dia_alquiler`, `alquiler_resumen` | `alquiler_contrato_crear`, `alquiler_reporte_guardar`, `alquiler_resumen` | alquiler |

**Listas cerradas de campos** (`sgc._edicion_columnas` / `sgc._creacion_columnas`): lo que no está ahí se rechaza con un mensaje claro. **No se abre** (Claude dice que no y lo anota con `reportar_gap`): borrar, permisos/roles, stock directo (los ajustes siguen su flujo), pagos/sueldos/tarifas, firmas.

**Ids reales:** las herramientas rechazan un `id`/`*_id` que no sea uuid (`validarIdsUuid`, prueba `herramientas-ids.test.ts`) — era el error `invalid input syntax for type uuid: "placeholder"` del gap de Raykler. Los reportes de Soporte aceptan además el código `RP-00061`.

**EM18 (28-dic):** `proponer_correccion_echada` (estación, recibo, notas), `proponer_correccion_bitacora` (la propia, hasta 7 días: `sgc.bitacora_corregir`) y `proponer_edicion_contrato_alquiler` (`sgc.alquiler_contrato_corregir`). Todas muestran antes/después. Si el cliente soporta *elicitation*, el servidor MCP pide la confirmación dentro del chat (`supabase/functions/mcp/confirmacion.ts`); si no, devuelve el enlace al borrador.

**Se queda en la pantalla:** crear una echada (exige la foto del tablero; `preparar_echada` abre el formulario) y la escritura directa (CX2) sobre recordatorios/tareas propios.