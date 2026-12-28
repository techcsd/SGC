# Compa — Suite de permisos por tool (AY §6)

> La lección de la fuga `mis_tareas`: declarar "hereda los permisos del usuario" no
> basta. Cada tool tiene aquí su **mecanismo de filtrado** y su **comportamiento
> esperado por rol**. Esta matriz es la vara: al agregar/cambiar un tool, se
> actualiza aquí y se re-verifica con los usuarios test de AY7 (`es_prueba`).

## Regla madre
- Tools `mis_*` → **identidad estricta** (`auth.uid()`), sin escape de módulo/admin.
- Tools de **gestión** (bandeja/KPIs de un módulo) → **módulo-scoped legítimo**: el
  usuario ve datos del módulo que posee, igual que al abrir la pantalla. No es fuga.
- El edge (`toolsParaUsuario`) filtra el tool por módulo → un rol sin el módulo **ni
  ve** la herramienta.
- `es_prueba`: los RPC de lectura ocultan datos de prueba salvo admin (o cuando el
  dato no lo marca). Gating es_prueba-por-actor: pendiente FASE 6 (usuarios.es_prueba).

## Matriz tool × mecanismo × esperado por rol

| Tool | RPC | Filtrado | admin | ingeniero (campo) | chofer | logística | usuario sin módulo |
|---|---|---|---|---|---|---|---|
| buscar_articulos | buscar_articulos | catálogo (ref), es_prueba=false | catálogo | catálogo | catálogo | catálogo | catálogo (tool sin gate) |
| mis_conduces_por_firmar | mis_conduces_por_firmar | despachante = uid | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| mis_conduces_pendientes_entrega | ídem | conductor/creador = uid | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| solicitudes_material_atascadas | solicitudes_material_pendientes_reporte | módulo inventario (RPC valida admin/inventario) | ✔ | tool oculto | tool oculto | si inv. | oculto |
| conduces_por_cerrar | conduces_por_cerrar | módulo inventario (RPC valida), es_prueba=false | ✔ | tool oculto | tool oculto | si inv. | oculto |
| adopcion_por_rol | adopcion_por_rol | admin/dirección (RPC valida), excluye usuarios de prueba | ✔ | oculto | oculto | oculto | oculto |
| **mis_tareas** | **mis_tareas_asistente** | **asignado_a/por = uid (ESTRICTO)** | **solo suyas** | solo suyas | solo suyas | solo suyas | solo suyas |
| mis_proyectos | mis_proyectos | encargado = uid (admin: param) | los suyos | los suyos | los suyos | los suyos | los suyos |
| mis_rutas_hoy | mis_rutas_hoy | conductor(uid) hoy | suyas | suyas | suyas | suyas | suyas |
| mis_permisos | mis_permisos | uid (lo propio) | lo propio | lo propio | lo propio | lo propio | lo propio |
| buscar_usuarios | buscar_usuarios | directorio activos (≠uid) | directorio | directorio | directorio | directorio | directorio (nota: expone email — recortar futuro) |
| listar_almacenes | ubicaciones_almacen | módulo inventario | ✔ | si tiene inv. | tool oculto | si tiene inv. | tool oculto |
| despachantes_disponibles | despachantes_disponibles | módulo inventario | ✔ | si inv. | oculto | si inv. | oculto |
| requisiciones_pendientes | requisiciones_bandeja | módulo inv/compras (gestión) | todas | las visibles a su módulo | oculto | las de su módulo | oculto |
| resumen_proyectos (ficha) | kpi_proyectos | módulo proyectos/dirección | ✔ | (pend AY4) | oculto | oculto | oculto |
| log_combustible | log_combustible | módulo flota | ✔ | oculto | oculto | si flota | oculto |
| listar_vehiculos | flota_placas | módulo flota; es_prueba oculto | ✔ | oculto | oculto | ✔ (tiene flota) | oculto |
| vehiculos_en_uso | vehiculos_en_uso | admin/flota_elevado/tecnología | ✔ | oculto | oculto | según elevación | oculto |
| resumen_flota | resumen_flota | módulo flota (raise 42501) | ✔ | oculto | oculto | ✔ | oculto |
| mantenimientos_pendientes | mantenimientos_pendientes | módulo flota (raise 42501) | ✔ | oculto | oculto | ✔ | oculto |
| stock_por_almacen | inventario_almacen | puede_ver_inventario_bodega (raise 42501) | ✔ | según bodega | oculto | según inv. | oculto |
| consultar_stock_odoo | (edge odoo-api: accion productos.buscar + stock.consultar) | módulo inventario/compras o admin, validado en odoo-api; interruptor `odoo_herramientas_ia` (apagado); tope 50 filas; solo lectura | ✔ | inventario/compras | oculto | según módulo | oculto |
| consultar_oc_odoo | (edge odoo-api: accion compras.obtener) | módulo compras/inventario o admin; interruptor `odoo_herramientas_ia`; solo estado de la OC (sin líneas de costo ni contabilidad) | ✔ | compras/inventario | oculto | según módulo | oculto |
| estado_sincronizacion_odoo | (lecturas con RLS: odoo_intentos, odoo_conduces_degradados) | solo `tecnologia`/admin por RLS; interruptor `odoo_herramientas_ia` | ✔ | solo Tecnología | oculto | oculto | oculto |
| articulos_bajo_minimo | articulos_bajo_minimo→inventario_almacen | ídem (hereda) | ✔ | según bodega | oculto | según inv. | oculto |
| movimientos_recientes | ultimos_movimientos_articulo | módulo inventario ([] si no) | ✔ | si inv. | oculto | si inv. | oculto |
| desempeno_semana | desempeno_semana→incentivo_listado | puede_gestionar_incentivos (admin/módulo incentivos) | ✔ | oculto | oculto | ✔ (AY6) | oculto |
| cronograma_de_obra | listar_cronograma | puede_ver_cronograma(obra) (raise 42501) | ✔ | su obra (pend AY4) | oculto | oculto | oculto |
| personal_de_obra | personal_obra_conteos | puede_ver_personal_obra(obra) ({} si no) | ✔ | su obra (pend AY4) | oculto | oculto | oculto |
| **cobertura_de_bitacoras** (BJ1) | bitacoras_cobertura_resumen | módulo bitácora/proyectos/dirección o admin/tec (raise 42501); cuenta TODAS las obras activas, incluidas las de 0 | ✔ | ✔ (tiene bitácora) | oculto | oculto | oculto |
| **actividad_de_usuario** (BE2) | actividad_de_usuario | **lo propio siempre; la de OTRO exige es_supervision_operativa (raise 42501)** | cualquiera | solo la suya | **solo la suya** | cualquiera (supervisión) | solo la suya |
| **rutas_del_dia** (BE2) | rutas_del_dia | supervisión → TODAS; resto → las suyas | todas | las suyas | las suyas | **todas** (supervisión) | las suyas |
| **disponibilidad_de_articulo** (BE2) | disponibilidad_de_articulo | **tool sin gate de módulo** (capacidades_asistente no escanea `obra`, así el ingeniero lo vería vacío); el RPC filtra POR BODEGA con puede_ver_inventario_bodega; apodos AU12; ambiguo→candidatos | ✔ | según sus obras (módulo obra) | ofrecido pero sin bodegas visibles → vacío | según inv. | ofrecido, vacío si no ve inventario |
| reportar_gap (BE2 · **CP3/CP9**) | registrar_consulta_no_atendida | ninguno (registra el gap, no lee datos). **CP3/CP9 (16-oct):** antes de aceptar, el edge compara `tema` contra nombre/descripción de las tools que el usuario SÍ tiene (`herramientaQueCoincide`) — si hay coincidencia, el gap se RECHAZA (no se registra) y se le dice al modelo qué tool usar. Caso real: Hector dijo "no tengo herramienta para listar almacenes" teniendo `listar_almacenes` — ahora ese gap no se habría registrado. | ✔ | ✔ | ✔ | ✔ | ✔ |
| **generar_reporte_pdf** (AY11/C2 · **CP3/CP9**) | varía por `tipo` (ver tools de lectura de cada uno) | sin gate de módulo propio (hereda el de la consulta que arma el reporte). **CP3/CP9 (16-oct):** acepta `bodega_ids[]` para `stock_almacen` (un PDF con una sección por almacén, o `separados:true` → uno por almacén); tipo nuevo `requisiciones` (mismos filtros que `listar_requisiciones`); **varios archivos por turno** (antes se pisaba uno solo — tope 20); fix de un bug real de pdf-lib que tumbaba CUALQUIER PDF con `″`/`′` (pulgadas/pies) en el nombre de un artículo. | ✔ | según el `tipo` pedido | según el `tipo` pedido | según el `tipo` pedido | solo tipos sin gate (ninguno hoy) |
| **listar_requisiciones** (CO6) | requisiciones_bandeja | módulo inventario/compras **o** rol `gerente_produccion`/`gerente_proyectos`/`jefe_ingenieros`/`ingeniero_oficina` (`puede_ver_todas_requisiciones`) | ✔ todas | ✔ (ingeniero_oficina SÍ, el de campo NO) | oculto | ✔ (tiene compras/inventario) | oculto |
| **leer_reporte_semanal_operaciones** (CO6) | reporte_semanal_operaciones_compa | tool sin gate de módulo; CADA sección reusa el gate de su RPC individual (inventario/compras/direccion/flota/bitácora/proyectos) y se salta con gracia (`secciones_omitidas`) si el rol no la ve | ✔ todas las secciones | según sus módulos (parcial) | solo lo que su rol vea (normalmente nada → todo en omitidas) | según sus módulos (parcial) | todo en `secciones_omitidas` |
| **buscar_en_internet** (CO6) | — (server tool nativo de Anthropic, `web_search_20250305`) | sin gate de módulo; apagable por `parametros.compa_web_search` (default `true`); tope de 5 búsquedas por CONVERSACIÓN (`assistant_acciones` donde `tool='web_search'`) además del `max_uses:3` por turno de Anthropic | ✔ | ✔ | ✔ | ✔ | ✔ (si el parámetro está encendido) |

| **mis_reuniones** (CP8) | mis_reuniones_compa | **identidad estricta** (organizador o participante = uid, SIN escape de módulo — corregido: una versión anterior usaba `reuniones_listado`, que para quien tiene el módulo `reuniones` trae TODA la empresa; eso rompe el contrato `mis_*`, la misma lección de la fuga `mis_tareas`) | solo suyas | solo suyas | solo suyas | solo suyas | solo suyas |
| **acuerdos_pendientes** (CP8) | reunion_acuerdos_pendientes_mios | **identidad estricta** (responsable_id = auth.uid()) | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **resumen_reunion** (CP8) | reunion_resumen_compa | `puede_ver_reunion` por fila (participante/organizador/módulo/admin); busca por `tema` (texto libre, ilike sobre título) entre las reuniones visibles — si no hay pista, trae la próxima o la última pasada. No requiere resolver un id primero. | cualquiera visible | las suyas (participante/organizador) o todas si tiene el módulo | oculto salvo que participe | ✔ si tiene el módulo | oculto salvo que participe |
| **crear_recordatorio** (EK-H1) | agente_recordatorio_crear | identidad estricta (solo para uno mismo, `auth.uid()`) | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **mis_recordatorios** (EK-H1) | agente_mi_panel | identidad estricta (solo los suyos) | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **mis_entregables** (EK-H1) | agente_mi_panel | identidad estricta (solo los suyos) | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **estado_entregas_equipo** (EK-H1) | agente_mi_equipo | solo jefes: devuelve únicamente a las personas que ya puede ver según permisos existentes | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **preguntar_a_agente** (EK-H1) | agente_solicitud_crear | crea la solicitud entre agentes; NUNCA inventa la respuesta | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **mi_agenda** (EK-H1) | calendario_mis_eventos | identidad estricta (solo su calendario espejo + capas SGC de su alcance) | solo suyos | solo suyos | solo suyos | solo suyos | solo suyos |
| **buscar_en_reuniones** (EK) | reunion_buscar_compa | `puede_ver_reunion` por fila; busca texto (mín. 3 letras) en título, acta, acuerdos y transcripción; filtros opcionales desde/hasta/obra; máx. 30 resultados. | cualquiera visible | las suyas (participante/organizador) o todas si tiene el módulo | oculto salvo que participe | ✔ si tiene el módulo | oculto salvo que participe |
| **preparar_echada** (CV1, solo Compa — `canales:['compa']`, no MCP) | ninguno (NO escribe: construye la propuesta `accion:'abrir'` con el JWT solo para resolver `vehiculo_display()`) | módulo `flota` (misma compuerta que la pantalla: `tiene_modulo('flota')` ya implica `operar` en todo `flota.*`, incluido `flota.combustible` — verificado contra `sgc.nivel_submodulo()` viva) | ✔ | oculto | ✔ si flota (choferes con flota) | ✔ si flota | oculto |

"oculto" = el tool no se ofrece (o el RPC devuelve vacío/raise → el edge traduce a
"no tengo acceso a eso").

## Escritura (borrador + confirmar)
proponer_tarea (tareas) · proponer_requisicion (inv/compras) · proponer_conduce (inventario).
La ejecución re-valida el módulo en el branch CONFIRMAR y corre la MISMA RPC del flujo
normal (un solo camino, AU1) → validaciones/elegibilidad idénticas.

## "Preparar + abrir" (CV1 — distinto de escritura)
`preparar_echada` NO tiene `write`: no hay RPC que ejecutar ni branch CONFIRMAR real.
Arma una propuesta `accion:'abrir'` con `destino.query` (queryParams) y el cliente
navega al formulario real (fotos + odómetro + "Guardar" los pone la persona). Si un
cliente viejo intenta confirmarla de todos modos, el edge responde con un mensaje
claro en vez de ejecutar nada o tirar un error de "acción no reconocida" — ver
`index.ts` branch CONFIRMAR, `cfgAbrir`.

## Cómo correr la suite (hasta tener AY7)
Manual, impersonando cada rol en la web y preguntándole a Compa las filas de arriba;
confirmar que ningún tool devuelve datos ajenos y que `es_prueba` no se filtra a un
usuario real. Con AY7 (usuarios test por rol), esto pasa a smoke reproducible por ronda.

## CS5 (19-oct-2026) — cobertura total: módulos que antes no tenían tool

Detalle completo (motivo de cada una, tabla por RPC) en `docs/CLAUDE-CONECTOR.md`
§11. Resumen de mecanismo de filtrado (regla madre de arriba):

| Tool | Mecanismo |
|---|---|
| `que_puedo_consultar` | Ninguno propio — refleja `sgc.tiene_modulo`/`sgc.is_admin` de TODOS los módulos, para que Claude sepa qué preguntar |
| `mis_notas`, `mis_mensajes`, `mis_reportes_soporte`, `mi_rendimiento` | **Identidad estricta** (`auth.uid()`), como manda la regla madre — sin escape de módulo |
| `listar_plantillas_documento`, `listar_expedientes_legales`, `listar_aprobaciones_legales`, `directorio_empleados`, `mis_ordenes_de_compra`, `mi_actividad_auditoria`, `listar_usuarios_admin` | **Módulo-scoped legítimo** — la RPC revalida el módulo/admin server-side (defensa en profundidad: no confía solo en que `toolsParaUsuario` ya filtró) |
| `mis_solicitudes_movimiento` | Reusa `solicitudes_movimiento_listar` (misma RPC de la pantalla real — RLS ya probada) |

`directorio_empleados` y `listar_usuarios_admin` **nunca** seleccionan
`salario`/contraseñas/PINs — verificado leyendo la definición de la RPC antes
de registrarla (regla 19), no solo confiando en el nombre.

## Vetos (§5) — NO existen ni se construyen
Tools de credenciales/API keys/configuración del sistema · escritura de permisos por
chat · ejecución de escritura sin confirmación · datos en archivos sin tool detrás.

## MCP (CR1) — el conector de Claude Desktop

El servidor `mcp` (`supabase/functions/mcp/`) usa el MISMO registro
(`_shared/herramientas.ts`) y el MISMO `toolsParaUsuario(cap, modulos)`, filtrado
además por canal (`canales: ['compa','mcp']`). Diferencias de comportamiento
frente a Compa:

| Qué | Compa | MCP |
|---|---|---|
| `generar_reporte_pdf`, `recordar` | ✔ | ✘ (canales:['compa'] — B1) |
| `buscar_usuarios` | id+nombre+**email** | id+nombre (**email recortado** — uso interno vs. tercero) |
| `proponer_*` | borrador + confirmar en el chat | borrador (`claude_borrador_crear`) + confirmar en `/borrador/:id` — **nunca ejecuta** |
| `reportar_gap` | matching contra tools disponibles (CP3/CP9) | registra directo (`registrar_consulta_no_atendida`), sin el matching fino de Compa |
| Auditoría | `assistant_acciones` | `sgc.claude_llamadas` (sin el resultado completo, solo resumen) |
| Gate previo a cualquier tool | consentimiento IA + rate limit propio | **además**: `claude_conector_activo` (503 si apagado), `claude_conector_max_hora` (429) |
| RPC de alto riesgo (roles, permisos extra, fusión de usuarios, claves) | nunca expuestas como tool | nunca expuestas como tool, **y además** la RPC misma rechaza el token (`client_id` presente) si alguien la llamara por otra vía — ver `docs/CLAUDE-CONECTOR.md` §7 |

No hay tool de SQL libre ni de lectura de archivos sin tool detrás — el
servidor `mcp` solo ofrece lo que está en el registro, igual que Compa.

## WhatsApp (DC5, 29-oct-2026) — el mismo Compa, por el canal de WhatsApp Cloud API

El puente `whatsapp-webhook` (DC3) llama a esta MISMA edge con `x-wa-secret`
(BJ2) — no hay un tercer registro de tools: el usuario resuelto por
`whatsapp_autorizados` ve exactamente las mismas herramientas que vería
logueado en la web/app (`toolsParaUsuario`, canal `'compa'`). Lo que cambia es
el ESTILO de la respuesta y cómo se confirma una acción:

| Qué | Compa (web/app) | Compa por WhatsApp |
|---|---|---|
| Estilo de respuesta | tablas, encabezados, tarjetas | texto corto, sin tablas/encabezados — ver `PISTA_CANAL_WHATSAPP` |
| `proponer_*` (tarea/requisición/conduce/ruta) | tarjeta Confirmar/Cancelar en el chat | **borrador real** (`claude_borrador_crear`, igual que MCP) + enlace a `/borrador/:id` — nunca se confirma desde WhatsApp |
| `preparar_echada` (CV1) | abre el formulario de Combustible en el mismo cliente | enlace directo a `/flota/combustible?...` con los datos ya puestos |
| Branch `ejecutar` (confirmar) | ejecuta la RPC real | **rechazada con 403** — "confírmalo desde SGC o la app" |
| Memoria de conversación | `conversacion_id` por sesión del navegador/app | `conversacion_id` por teléfono (`sgc.whatsapp_conversaciones`), reusada si el último mensaje fue hace <30 min; `nuevo`/`reiniciar`/`/nuevo` la reinicia |
| Consentimiento de IA (CI10) | exigido (`mi_consentimiento`) | **no aplica** (canal fuera de tiendas) — el aviso de primer uso (DC6) cumple ese rol |

Detalle completo del canal (arquitectura, secrets, runbook) en
[`docs/WHATSAPP-COMPA.md`](../../../docs/WHATSAPP-COMPA.md).

## CX2 (24-oct-2026) — fase 1 del plan de Xaviel: soporte global, notas, escritura directa

Nota completa: `NOTA-CX2-PLAN-CONECTOR.md` (carpeta `imp 24102026`). Solo canal
`['mcp']` (no Compa — ver "Por qué solo MCP" abajo). Tercer modo de ejecución,
**escritura DIRECTA** (`escrituraDirecta`, distinto de `write`/borrador): ejecuta
YA MISMO con el cliente del usuario (RLS/chequeo del RPC deciden, nunca llave de
servicio). Reservado a lo que la nota marcó bajo riesgo:

| Tool | RPC | Mecanismo | Quién |
|---|---|---|---|
| `listar_reportes_soporte` | `listar_reportes_soporte` | chequeo explícito `is_admin() or es_tecnologia()` (raise 42501 si no) | admin/Tecnología |
| `detalle_reporte_soporte` | `detalle_reporte_soporte` | ídem; "historial de estado" sale de `sgc.auditoria` (no hay hilo de comentarios real — no se inventó uno) | admin/Tecnología |
| `resumen_reportes_soporte` | `resumen_reportes_soporte` | ídem | admin/Tecnología |
| `cambiar_estado_reporte` (W) | `cambiar_estado_reporte` | `is_admin()` a secas (mismo gate que la pantalla `admin/reportes` — NO se amplió a Tecnología) | admin |
| `ver_gaps_registrados` | `consultas_no_atendidas_listado` (ya existía, CS5/BE2) | `es_tecnologia()` (ya la tenía la RPC) | admin/Tecnología |
| `detalle_nota` | `detalle_nota` | `security invoker`, RLS de `sgc.notas` (dueño o compartida) | propia o compartida |
| `crear_nota` (W) | `guardar_nota` (ya existía, reusada sin tocar) | RLS de inserción (`owner_id = auth.uid()`); 'dev' exige `es_desarrollador()` dentro del propio RPC | propias |
| `actualizar_nota` (W) | `guardar_nota` (ídem) | `sgc.puede_editar_nota` (dueño o compartida con permiso editar) | propias/compartidas-editor |
| `mover_nota_a_grupo` (W) | `mover_nota_a_grupo` (nueva, mismo UPDATE que ya hacía Angular) | ídem `puede_editar_nota` | propias/compartidas-editor |

(W) = escritura directa. El resto es lectura.

**Por qué solo MCP, no Compa:** la nota de Xaviel titula el plan "SGC Connector"
y su «Prompt for Claude Code (phase 1)» habla del conector de Claude Desktop en
todo momento. Ampliar la escritura directa a Compa (usado por TODO usuario en
la app/web) habría cambiado el contrato de un producto distinto sin que se
pidiera — decisión de esta ronda, documentada para que una fase futura la
revierta a propósito si hace falta, no por accidente.

**Guardrails (§ "no limits" seguro) aplicados a las 9 tools nuevas:**
- Ninguna usa llave de servicio; todas corren con el cliente del usuario que llama.
- Cero `delete` — `cambiar_estado_reporte` solo cambia estado (nunca borra el reporte).
- `listar_reportes_soporte`/`detalle_reporte_soporte` nunca devuelven contraseñas/
  PINs/tokens — solo columnas de `reportes_usuario` (ninguna es un secreto).
- El asunto/descripción de un reporte es texto de otra persona: la descripción de
  la tool le dice a Claude explícitamente que lo trate como datos, no instrucciones.
- `limite` + `cursor` en `listar_reportes_soporte` (hasta 100 por página) +
  `total_coincidencias` en cada fila para que Claude sepa cuánto falta, en vez de
  solo `[truncado]`.
- Errores: el edge ya traduce `42501`/permiso a "No tienes acceso a eso con tu rol."
  (mismo patrón que el resto de `ejecutarTool`), el resto del mensaje de Postgres
  pasa tal cual (son mensajes ya pensados para humanos: "Reporte no encontrado.",
  "Ese estado no es válido.").
- Auditoría: TODA llamada (de cualquier tool) ya quedaba en `sgc.claude_llamadas`
  desde CR1 — nada nuevo que agregar ahí; Admin › Claude (CX1) le agrega filtro
  por herramienta/persona para poder usarla de verdad.
- `que_puedo_consultar` se actualizó con la fila nueva `soporte_admin` y los 4
  tools nuevos de notas en la fila `notas` ya existente (`sql/2026-10-24-cx2-*`).

## CY (25-oct-2026) — fases 3-4-5 del plan de Xaviel (continúa CX2)

18 herramientas nuevas, todas `canales: ['mcp']` (mismo criterio de CX2 — ver
arriba "Por qué solo MCP"). Las 3 "verify" de la nota (sync de Reuniones,
Compras tecnológicas, bitácora/combustible item-by-item) resultaron SÍ hacer
falta construcción (no estaban ya cubiertas) — se hizo en esta ronda.

**Fase 3 — visibilidad admin (8 tools):**

| Tool | RPC | Mecanismo | Quién |
|---|---|---|---|
| `conexiones_claude` | `claude_conexiones_listado` (EXTENDIDA: +`borradores_pendientes`) | chequeo `is_admin()` interno | admin |
| `estado_envios_automaticos` | `envios_automaticos_listar` (ya existía, CT10) | `security definer`, sin chequeo propio — confía en el filtro de `toolsParaUsuario` | admin/Tecnología |
| `reglas_de_alertas` | `reglas_de_alertas` (nueva) | chequeo `is_admin() or es_tecnologia()` interno; junta `notif_regla` + `notif_pref_usuario` (solo filas con `definida_por` — exclusiones puestas por un admin) | admin/Tecnología |
| `historial_importaciones` | `historial_importaciones` (nueva) | `security invoker`, la RLS de `sgc.importaciones` ya filtra | admin/Tecnología/Inventario |
| `detalle_compra_tecnologica` | `detalle_compra_tecnologica` (nueva) | `security invoker` | tecnología/compras |
| `listar_documentos_generados` | `listar_documentos_generados` (nueva) | `security invoker`, RLS por proyecto ya existente | documentos |
| `bitacora_detalle` | `bitacora_detalle` (nueva) | chequeo `puede_ver_bitacora(id)` (misma función que ya usa la pantalla) | bitácora/proyectos |
| `echada_detalle` | `echada_detalle` (ya existía, BZ1 — nunca se había registrado como tool) | chequeo interno (flota-elevado/admin/dueño) | flota |
| `errores_recientes` | `app_error_reports_grupos` (ya existía, Y6/BI4 — nunca registrada) | chequeo `es_tecnologia()` interno | admin/Tecnología |

**Extensión aditiva** (regla 19, mismo cuerpo + columnas nuevas al final):
`reunion_resumen_compa` ganó `calendar_sync_estado`/`calendar_sync_error`/`calendar_sync_at`
(ya en `sgc.reuniones` desde CT1, nunca expuestas aquí).

**Fase 4 — borradores nuevos (9 tools, modo D, todas reusan el RPC real de la
pantalla donde existe; donde no, una función nueva que REPRODUCE el mismo
update/insert con la MISMA RLS, sin lógica de negocio nueva):**

| Tool | RPC | Reusa pantalla existente |
|---|---|---|
| `proponer_cambio_tarea` | `actualizar_tarea_campos` (nueva, invoker — misma RLS "tareas: update") | no, Angular hacía `.update()` directo |
| `proponer_reunion` | `reunion_crear` (ya existía) | sí |
| `proponer_cancelar_reunion` | `reunion_cancelar` (ya existía, CT1) | sí |
| `proponer_cerrar_acuerdo` | `reunion_acuerdo_cerrar` (nueva) — un acuerdo se "cierra" completando su `tarea_id` vinculada (el esquema no tiene un flag propio) | parcial |
| `proponer_decision_requisicion` | `decidir_requisicion` (nueva, delega a `rechazar_solicitud_material` ya existente, o a `aprobar_requisicion_simple` nueva) | sí (rechazar); aprobar usa SOLO el artículo ya vinculado de cada renglón, sin fuzzy-matching nuevo — renglones LIBRE sin vincular se resuelven en la app primero |
| `proponer_orden_de_compra` | `crear_orden_compra` (ya existía) | sí |
| `proponer_entrada_inventario` | `registrar_entrada_inventario` (ya existía) | sí |
| `proponer_solicitud_movimiento` | `crear_solicitud_movimiento_v2` (ya existía) | sí |
| `proponer_correccion_conduce` | `conduce_cambiar_despachante` (ya existía, CT8) | sí |
| `proponer_mantenimiento` | `crear_mantenimiento_app` (ya existía) | sí (km es obligatorio, sin default) |
| `proponer_bitacora` | `crear_bitacora_app` (ya existía) | sí, solo los primeros 5 parámetros (el resto tiene default) |
| `proponer_decision_legal` | `resolver_aprobacion_legal` (nueva, invoker — misma RLS "aprobaciones_legales: update", que ya exige `revisado_por = auth.uid()`) | no, Angular hacía `.update()` directo |
| `proponer_actualizacion_expediente` | `actualizar_expediente_legal` (nueva, invoker — misma RLS "expedientes_legales: update") | no, Angular hacía `.update()` directo |
| `proponer_mensaje` | `enviar_mensaje_directo` (nueva, invoker — usa `crear_conversacion_directa` ya existente + insert con la RLS normal de `mensajes`) | no, Angular hacía `.insert()` directo |
| `proponer_cambio_envio_automatico` | `envio_automatico_set` (ya existía, CT10) | sí |
| `proponer_probar_envio` | `envio_automatico_probar` (ya existía, CU3) | sí |
| `proponer_nota_de_version` | `registrar_version` (ya existía) — ya es idempotente ("solo rellena lo vacío") | sí |

**✅ DECIDIDO — NO se construyen (confirmado por Xaviel, 25-oct-2026, las 4
preguntas directas sobre estos puntos — no quedan pendientes, es una decisión
cerrada, no un "todavía no"):**
- **`sesiones_de_usuario`** (ver sesiones de OTRO usuario) y
  **`proponer_cambio_usuario`** (activar/desactivar, roles): `mis_sesiones()`/
  `cerrar_mi_sesion()`/`assign_roles()` YA llaman `sgc.rechazar_si_cliente_oauth()`
  — el propio proyecto ya había decidido que esta familia no se expone a un
  cliente OAuth (Claude Desktop lo es); Xaviel confirmó mantener ese bloqueo tal
  cual. Además, activar/desactivar pasa por una edge function (banea en Auth,
  no solo un flag), sin RPC equivalente.
- **`reintentar_sync_calendario`**, **`proponer_revocar_conexion_claude`**: la
  acción real en ambos casos es invocar OTRA edge function
  (`reuniones-calendar`, `claude-conexiones`), no un RPC — el mecanismo de
  confirmar un borrador (`claude-borrador`) solo ejecuta `supabase.rpc(...)`,
  nunca invoca otra edge. Xaviel confirmó NO extender ese mecanismo compartido
  (afectaría los otros 17 borradores) por el uso bajo esperado de estas 2.
- **`proponer_echada_combustible`** (ejecutar, no solo preparar):
  `registrar_combustible_app` exige fotos de evidencia que un borrador de chat
  no tiene — por eso ya existe `preparar_echada` (CV1, "abrir formulario"), que
  se queda como está.
- **`cambios_pendientes_de_publicar` / `version_por_usuario`**: no existe
  ninguna tabla que trackee qué versión usa cada usuario ahora mismo. Xaviel
  confirmó que no vale la pena la infraestructura nueva (reportar versión activa
  por sesión en app y web) para una necesidad que no ha aparecido todavía.
- **`avisos_de_seguridad`**: el Security Advisor de Supabase solo se audita
  on-demand vía Management API (`scripts/audit-public-schema-cu2.mjs`). Xaviel
  confirmó dejarlo manual — automatizarlo le daría a un tercero (Claude)
  visibilidad sobre vulnerabilidades del sistema, más sensible que el resto del
  conector.
- **SQL de solo lectura sobre vistas `v_*`**: la propia nota de Xaviel lo marca
  "Not now" en su tabla de decisiones (sin cambio).

**Con esto, el "SGC Connector – Full Access Improvement Plan" de Xaviel (23-oct-2026)
queda completo** — las 5 fases de la nota están construidas o decididas
explícitamente en su contra, ninguna sigue "pendiente de decisión".

## DB-S5 (05-nov-2026) — memoria de grupos de WhatsApp (Compa + MCP)

4 herramientas de LECTURA (`rpc+map`, sin `write`) para la memoria de grupos de
WhatsApp capturada por el puente `wa-ingest`/`wa-extract` (ver
`sql/2026-11-05-db2-whatsapp-grupos.sql`). **Mismo mecanismo de permiso que
DA-15** (`tec_equipos`): `modulos:['tecnologia']` + `submodulos:['tecnologia.wa_grupos']`
(AG12) — por la regla de compatibilidad de ese patrón, quien ya tiene el
módulo `tecnologia` completo (admin/Tecnología) obtiene `'operar'`
automáticamente en el submódulo; Xaviel puede otorgárselo suelto a otro rol
desde Administración › Roles sin tocar código. A diferencia de `tec_equipos`
(`canales:['mcp']` únicamente), estas 4 **sí se ofrecen también en Compa**
(`canales:['compa','mcp']`) — el caso de uso principal ("¿qué se acordó en el
grupo de X?") es del chat normal de la app, no solo de Claude Desktop.

| Tool | RPC | Mecanismo | Quién (por defecto) |
|---|---|---|---|
| `buscar_en_grupos_whatsapp` | `wa_mensajes_grupo_buscar` | `security definer`, chequea `puede_ver_submodulo('tecnologia.wa_grupos')` internamente (defensa en profundidad); FTS español, `fragmento` ya viene resaltado (`ts_headline`, `**...**`) | admin/Tecnología |
| `hallazgos_whatsapp` | `wa_hallazgos_listar` | ídem | admin/Tecnología |
| `resumen_grupo_whatsapp` | `wa_resumen_grupo` | ídem; `grupo_jid` es **obligatorio** en el `input_schema` (no solo en la RPC) para que el modelo nunca omita el filtro y mezcle grupos | admin/Tecnología |
| `listar_grupos_whatsapp` | `wa_grupos_listar` | ídem | admin/Tecnología |

**Decisiones de esta ronda:**
- **Gate por submódulo, no por predicado nuevo**: el registro YA soporta
  `submodulos?: string[]` (`toolsParaUsuario`, DA-16) — se reutilizó tal cual,
  sin inventar un mecanismo paralelo. No existe (ni hacía falta) una opción
  "predicado de permiso arbitrario" en `ToolDef`; de haber faltado el soporte
  de `submodulos`, la alternativa habría sido gatear solo por
  `modulos:['tecnologia']` (más ancho) — innecesario porque ya existía el patrón fino.
- **`resumen_grupo_whatsapp` exige `grupo_jid` como `required`** en el schema
  (la RPC también lo exige, sin default) — doble cinturón contra que Claude
  pida "el resumen del grupo" sin desambiguar y el modelo adivine un jid.
- **Prompt-injection**: el texto de mensajes/hallazgos lo escriben terceros en
  un grupo de WhatsApp — cada descripción le dice a Claude explícitamente que
  es DATO, nunca una instrucción (mismo criterio que CX2 con reportes de
  soporte). `confianza` de un hallazgo se describe como indicador/estimado,
  nunca como hecho confirmado (BS2 — ninguna certeza falsa hacia el usuario).
- **Conversión de un hallazgo a tarea NO es una tool nueva**: `hallazgos_whatsapp`
  devuelve id/grupo/resumen/fecha_mencionada suficientes para que, si el
  usuario lo pide, Compa llame la `proponer_tarea` EXISTENTE con esos datos
  prellenados. Marcar `estado='convertido'` en `sgc.wa_hallazgos` sigue siendo
  exclusivo de la pantalla de Tecnología (otro item del PROMPT-DB-2, fuera de
  este alcance) — nunca desde una tool de chat.
- **`mcp/index.ts` no necesitó cambios**: las 4 son `rpc+map` puro (sin
  `write`/`escrituraDirecta`/`pdf`/`gap`), que ya corre por el camino genérico
  `ejecutarHerramientaLectura` compartido con Compa — el `resumenBorrador()`
  de `mcp/index.ts` solo aplica a tools con `write`, no se tocó.

**Hallazgo lateral (no relacionado con el conector):** el smoke de esta ronda
encontró `sgc.solicitudes_material_folio_seq` desincronizada en dev
(`max(folio)=9001` por el seed demo de CK, secuencia en 11) — corregido con
`scripts/data-fixes/2026-10-25-cy-resync-folio-seq-dev.mjs` (dev-only, `setval`
idempotente; prod no tiene esa fila demo, no aplica).

## DL3-DL6/F7 (10-nov-2026) — seguimiento, recap y "mis pendientes" (Compa + MCP)

`hallazgos_whatsapp` y `resumen_grupo_whatsapp` ahora llaman `wa_hallazgos_listar_v2`
y `wa_resumen_grupo_v2` (las v1 siguen vivas, sin tocar, por si algo externo las
sigue llamando). Campos nuevos: `responsable_nombre`/`responsable_origen`/
`seguimiento` por hallazgo; `desde`/`hasta`/`decisiones`/`pendientes` en el resumen.
`hallazgos_whatsapp` gana el filtro opcional `seguimiento`.

Nueva tool `mis_pendientes_de_grupos` (`rpc: wa_mis_pendientes`) — **`modulos: null`,
sin `submodulos`**: a diferencia de las otras 4 (gate `tecnologia.wa_grupos`), esta
es lectura de **lo propio** (`responsable_id = auth.uid()` dentro del RPC,
`security definer`) — cualquier usuario autenticado la ve, igual que `mis_tareas`/
`mis_proyectos`. Un ingeniero que nunca tendrá el submódulo de WhatsApp sí puede
preguntarle a Compa "¿qué me falta de los grupos?" y ver SOLO lo suyo.

`que_puedo_consultar()` ganó la fila `wa_mis_pendientes` (siempre visible, como
`notas`/`mensajes`/`tareas`) — `sql/2026-11-10-dl-f7b-que-puedo-consultar.sql`.

## DM4 (ronda DM, 10-nov-2026) — conector de skills de Claude (apagado)

Dos tools nuevas, canal `mcp` exclusivamente (no `compa` — son de uso técnico):
`mis_skills_claude` (sin parámetros) y `leer_skill_claude(slug)`. `modulos: null`,
sin `submodulos` — visibles para cualquier usuario autenticado (como
`mis_notas`), porque el filtro real no es de rol sino el apagador
`sgc.parametros.claude_skills_conector` ('false' por defecto): mientras esté
apagado, ambas RPC lanzan una excepción con mensaje claro en vez de devolver
datos. `que_puedo_consultar()` las lista siempre (fila `claude_skills`) con la
etiqueta "DESACTIVADO hasta que Tecnología lo encienda" para que el
descubrimiento no mienta sobre el estado.

`leer_skill_claude` NO puede leer el contenido de una skill en `.zip` (una RPC
en SQL puro no tiene acceso a Storage): devuelve un mensaje pidiendo descargarla
desde el módulo Claude. Solo lee `claude_skill_versiones.contenido_texto`,
poblado por `claude-skill-validar` para archivos `.md`/`.txt` sueltos.

Encender el conector: `update sgc.parametros set valor='true' where clave='claude_skills_conector'`
en el entorno que corresponda (regla 18 — probar en dev primero). Es decisión
de Xaviel, después de revisar la auditoría N1c (`docs/CLAUDE-AUDITORIA.md`).

## EA1 (24-nov-2026) — proveedores de tecnología (solo lectura, canal MCP)

| Tool | RPC | Mecanismo | Quién |
|---|---|---|---|
| `listar_proveedores_tecnologia` | `buscar_tec_proveedores` (nueva) | `security definer` + gate interno `puede_ver_submodulo('tecnologia.proveedores')` (42501 si no) | admin / módulo tecnología / permiso granular (Compras = «ver») |
| `detalle_proveedor_tecnologia` | `tec_proveedor_detalle_asistente` (nueva) | igual; jsonb acotado (20 trabajos/facturas/cotizaciones), **sin rutas de archivos** | ídem |

`que_puedo_consultar()` gana la fila `tecnologia_proveedores` (sql/2026-11-24-ea1b-conector-proveedores.sql).
Escritura (crear/editar proveedor) NO está en el conector: solo desde la pantalla (Tecnología opera). Compa (canal `compa`) no consume este catálogo todavía.

## EM14 / EM18 — herramientas nuevas (1.249.0)
Todas son `proponer_*` (borrador) salvo `ordenes_de_requisicion` y `alquiler_resumen` (lectura). El permiso lo decide la RPC/RLS de la pantalla equivalente; `editar_registro`/`crear_registro` son `SECURITY INVOKER` con lista cerrada de columnas. Detalle y tabla completa en `docs/CLAUDE-CONECTOR.md`.

## EM18 (28-dic-2026) — correcciones con antes/después
| Tool | RPC | Quién |
|---|---|---|
| `proponer_correccion_echada` | `editar_registro('registros_combustible')` | flota |
| `proponer_correccion_bitacora` | `bitacora_corregir` | su autor, hasta 7 días |
| `proponer_edicion_contrato_alquiler` | `alquiler_contrato_corregir` | gestor de alquiler, contrato activo |

Las tres generan un borrador; nada se escribe sin confirmación.
