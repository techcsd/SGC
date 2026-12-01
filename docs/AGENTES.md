# Agentes (ronda DF, 01-nov-2026)

Seis agentes automáticos monitorean y mejoran SGC y CSD App. Viven en
Tecnología › Agentes (`/tecnologia/agentes`, gate `tecnologiaGuard` —
admin o `sgc.es_tecnologia()`, igual que QA/Issues/monitoreo). Esquema en
`sql/2026-11-01-df2-agentes.sql`, `sql/2026-11-01-df3-agentes-aprobaciones-cronista.sql`.

## Los 6 agentes

| Agente | Nivel máximo | Qué hace hoy |
|---|---|---|
| Vigía | 2 | Cron cada 5 min, 100% determinista. Reintenta transcripciones atascadas, recuerda envíos atascados, abre reporte de soporte por error repetido. |
| Capataz | 2 | Hallazgo: obras activas sin bitácora hoy (solo detecta, no actúa — ninguna acción Nivel 2 cerrada le aplica todavía). |
| Soporte | 2 | Hallazgo: reportes de usuario sin respuesta +48h (solo detecta). |
| Auditor | 1 | Solo observa: tablas `sgc.*` con RLS activado sin ninguna política. |
| Escriba | 3 | Propone código vía PR a `dev` cuando se le pide. Nunca actúa sin tu OK, nunca mezcla a `main`. |
| Cronista | 1 | Arma el informe diario 6:30pm RD (SGC + CSD App). Se guarda siempre; se envía con un clic tuyo, nunca solo. |

## Niveles — qué puede hacer cada uno

- **Nivel 1 (detectar y avisar)**: inserta en `agente_hallazgos` / notifica. Nunca escribe sobre datos de negocio.
- **Nivel 2 (actuar y poder deshacer)**: solo las 4 acciones de la lista CERRADA en `sgc.agente_acciones_permitidas` (DF-09):
  1. `reintentar_transcripcion_atascada`
  2. `recordar_firma_conduce` (mensaje normal del sistema, vía `sgc.notificar`)
  3. `abrir_reporte_soporte`
  4. `reiniciar_envio_atascado` (en la práctica: recordatorio — un outbox local no se reinicia desde el servidor)

  **Prohibido explícitamente, para siempre**: tocar bitácoras, inventario, conduces o dinero. Agregar una acción nueva a esta lista requiere una migración explícita y revisión — nunca se agrega "de paso".

- **Nivel 3 (proponer código)**: solo el Escriba. Flujo: hallazgo → `agente-escriba-solicitar` (sanea evidencia, nunca manda instrucciones, solo datos) → GitHub Action → PR a `dev` → fila en `sgc.agente_aprobaciones` (`pendiente`) → Xaviel decide en el panel (Aprobar para dev / Ver cambios / Pedir ajuste / Descartar). **"Aprobar" nunca mezcla el PR** — solo marca el estado; el merge real a `dev` lo hace Xaviel en GitHub.

## Costo

Cada agente tiene un tope diario (`sgc.parametros.agente_costo_tope_diario_usd`, default $5/día — no había monto exacto en el prompt original por falta de CONTEXTO-63/DF-06, ajustable sin migración). `sgc.agente_bajo_tope(clave)` corta a comportamiento 100% determinista si se supera. El costo se mide en `sgc.uso_ia` (misma tabla que `leer-recibo`/`leer-documento-flota`, agrupado por `funcion = 'agente_<clave>'`) — no hay una tabla de costos paralela.

## Retención

`sgc.agente_eventos` se purga a los 14 días (DF-12), cron diario `agente-eventos-retencion`. `agente_hallazgos`/`agente_acciones`/`agente_aprobaciones` no se purgan (son la bitácora de lo que hizo cada agente).

## Pendiente de configuración física (Xaviel)

El Escriba (Nivel 3) no puede correr en vivo hasta que se agreguen:
1. GitHub → Settings → Secrets → Actions → `ANTHROPIC_API_KEY`
2. Supabase (dev primero) → Edge Functions → Secrets → `AGENTE_ESCRIBA_GITHUB_TOKEN` (PAT fine-grained, permiso "Actions: write" sobre `techcsd/SGC`)

Sin esos dos secretos, `agente-escriba-solicitar` responde `501 github_no_configurado` — el resto del sistema de agentes (Vigía/Capataz/Soporte/Auditor/Cronista) funciona igual, sin depender de esto.

## Lo que NO existe todavía (honesto, no a medias)

- Capataz/Soporte no ejecutan ninguna acción Nivel 2 (solo detectan) — ninguna de las 4 acciones cerradas les aplica tal como están definidos hoy.
- No hay cron fijo para Capataz/Soporte/Auditor (DF-07 lo deja abierto a "según necesidad"); se disparan manualmente por ahora.
- El panel no se comparó contra el mockup visual real (board DF2/DF3) — el enlace de artifact de claude.ai no es accesible para herramientas automáticas. Es una implementación honesta de la especificación de texto.

## Oficina de Agentes 3D (EB-F8, 28-nov-2026)

`/tecnologia/oficina-3d` (solo admin; three.js con `import()` perezoso, fuera del bundle principal). Misma información que `/tecnologia/agentes` en una oficina 3D con **lista de respaldo** (sin WebGL, GPU por software, `prefers-reduced-motion`/ajuste de SGC, o teléfono → arranca en lista; el 3D es opcional). Aspecto centralizado en `src/app/pages/tecnologia/oficina-3d/oficina-3d.theme.ts`; lógica de estado en `oficina-3d.reductor.ts` (pura, con spec).

- **Tiempo real:** un solo canal (`rt-oficina-3d`) sobre `agente_eventos`, con reconexión (backoff) y sondeo de respaldo.
- **Pausa por agente:** clave `agente_<clave>_pausado` en `sgc.parametros`, por RPC `sgc.agente_pausar` (admin, rastro en `sgc.auditoria` + evento del agente). El interruptor global `agentes_pausa_total` sigue mandando. Lo respetan las edges Vigía/Capataz/Soporte/Auditor/Cronista (`_shared/agente-pausa.ts`), la cola y el despacho del Ingeniero (`ing_config_leer()` + `frenoGlobal`), `ciclo.sh` y un trigger de respaldo en `agente_ingeniero_tareas`. G1 y G2 son el mismo agente `guardian`.
- **Acciones desde la oficina** (reintentar/rechazar tarea, aprobar/rechazar donde decide el humano, abrir PR) reutilizan los RPC existentes y dejan rastro con `sgc.agente_oficina_registrar`. Aprobar no sube nada a prod: sigue el flujo de la Regla 18.
- **Reversión probada en dev (28-nov):** se encontraron y arreglaron 2 fallos del paso «Reversión automática» de `agente-promocion.yml` (patch con claves no permitidas; transición `en_revision → revertida` inválida). La parte de git (`git revert` + merge en main) no se puede probar sin tocar prod.

## Agentes de Flota e Inventario (ED13, 01-dic-2026)

Mismo concepto de Agentes + Oficina 3D, pero por **ámbito** para Raykler (roles Logística, Coordinador de Compras, Jefe de Flota, Guarda-Almacén). Migración `sql/2026-12-01-ed-agentes-ambito.sql` (reversa en `sql/_reversa/`). Columna `sgc.agentes.ambito` = `sistema | flota | inventario`.

| Agente | Ámbito | Cadencia | Qué detecta |
|---|---|---|---|
| Vigía de Flota (`vigia_flota`) | flota | cada 10 min | Mantenimientos vencidos/por vencer, matrícula/seguro/marbete, inspecciones sin completar, vehículos en uso sin señal >15 min (igual que el tablero vivo), transferencias de conduce sin responder >4 h (solo enlaza: la RPC ya recuerda a 4 h/12 h). |
| Auditor de Combustible (`auditor_combustible`) | flota | diario 6:00 a.m. RD | Echadas anormales en espera, km pendiente, posibles duplicados, caída del registro (`dias_sin_registrar` = hoy − max(fecha) de registros reales, calculado en `agente_combustible_datos()` hasta que F4 lo exponga en `flota_salud_combustible()`). |
| Vigía de Almacén (`vigia_almacen`) | inventario | cada 10 min | Stock bajo mínimo, solicitudes de material atascadas (≥24 h), conduces por cerrar, material no catalogado, faltantes por decidir y cortes con Odoo con error. Conduces sin firma del despachante: solo constancia (el cron `sgc-recordar-firma-despachante` ya avisa). |
| Conciliador de Odoo (`conciliador_odoo`) | inventario | diario 6:30 a.m. RD | Solo lectura de `odoo_discrepancias` que ya guardó `odoo_conciliar`. |
| Resumen de Raykler (`resumen_raykler`) | ambos | diario 7:00 a.m. RD | Informe Flota + Inventario, lo urgente primero, guardado SIEMPRE en `sgc.agente_informes_ambito` (una fila por ámbito y día). No se envía por correo. |

**Límites (no negociables):** nivel 1, 100% deterministas, sin IA. NO escriben sobre inventario, conduces ni dinero. Solo: detectar, abrir hallazgos (`sgc.agente_hallazgo_abrir`, dedupe por `clave_dedupe` mientras esté abierto; se cierran solos cuando la condición desaparece), avisar alta/crítica con `sgc.notificar_usuarios` (una vez por hallazgo abierto) y guardar informes. La lista cerrada de acciones Nivel 2 NO cambia (ninguno de estos agentes ejecuta acciones). Lo que sí requiere acción de la persona va por borrador (`proponer_*` → `/borrador/:id`) y lo confirma ella.

**Quién ve qué (RLS):** admin ve todo. `es_flota_elevado()` ve solo agentes/eventos/hallazgos/informes del ámbito `flota`; `es_inventario_elevado()` (admin, dirección, gerencia, logística, guarda-almacén, coordinador de compras, jefe de flota con módulo inventario) solo `inventario`; el Resumen lo ven ambos. Nadie de estos roles ve los agentes técnicos; un chofer no ve nada. Pausar sigue siendo solo admin (`agente_<clave>_pausado` + `agentes_pausa_total`, que estas edges respetan vía `_shared/agente-pausa.ts › agenteFrenado`).

**«Ejecutar ahora»:** `AgentesService.ejecutarAhora(clave)` con sesión real; la edge exige admin o el rol elevado del ámbito. **Oficina:** `/flota/oficina` y `/inventario/oficina` (misma Oficina 3D parametrizada por ámbito, con lista de respaldo como fuente de verdad); `/tecnologia/oficina-3d` sigue solo-admin. Retención de eventos: 14 días como el resto.

**Despliegue pendiente (sin token de Management API en esta ronda):** desplegar a dev `agente-vigia-flota`, `agente-auditor-combustible`, `agente-vigia-almacen`, `agente-conciliador-odoo`, `agente-resumen-raykler` y fijar `INFRA_SYNC_SECRET` (ya existe para los demás agentes).
