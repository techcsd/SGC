# Veto de personal de obra (ronda ED, 01-dic-2026)

Pedido de Legal (Sonia): poder vetar a un personal de obra problemático para que no vuelva a trabajar en las obras ni en la empresa, con alerta si aparece registrado y con el **porqué** siempre a mano. Decisión de Xaviel: **bloquear + alertar, y no solo Sonia puede vetar**.

Migración: `sql/2026-12-01-ed-veto-personal-obra.sql` (aditiva) · reversa: `sql/_reversa/2026-12-01-ed-veto-personal-obra.reversa.sql` · pruebas: `sql/tests/ed-veto-personal-obra.test.sql` (dev, fichas `es_prueba`).

## Modelo

- `sgc.personal_obra_vetos`: una fila por veto. Congela `nombre/apellido/documento_numero`, guarda `doc_normalizado` (misma función `sgc.doc_normalizado` que usa el índice único de personal: cédula con o sin guiones coincide), `categoria` (lista cerrada), `motivo` (mínimo 15 caracteres, NOT NULL), `vetado_por/at`, `estado` (`vigente`|`levantado`) y los datos del levantamiento (también con motivo ≥15). Índice único parcial: un solo veto **vigente** por documento. Una ficha de prueba solo choca con vetos de prueba (`es_prueba`), nunca con los reales.
- `sgc.personal_obra_veto_eventos`: bitácora **append-only** (trigger impide UPDATE/DELETE). Tipos: `vetó`, `levantó`, `intento_bloqueado`, `alerta_candidato`, `motivo_leido`.
- Ambas tablas tienen RLS de **solo lectura**; toda escritura pasa por RPC `security definer` con `search_path` fijo.

## Quién puede qué

| Acción | Quién |
|---|---|
| Vetar / levantar veto | admin o submódulo `proyectos.vetos` = **operar** (explícito, no basta tener el módulo `proyectos`) |
| Leer vetos, motivo y alertas | admin, `proyectos.vetos` ver/operar, `proyectos.personal` ver/operar, o los módulos `proyectos`/`rrhh`/`direccion`/`legal` |
| Alerta de candidato (Reclutamiento) | módulo `rrhh`, admin o `proyectos.vetos`; no devuelve el motivo |

Seed aditivo en `roles.permisos`: `proyectos.vetos = operar` para Abogado, Gerencia, Dirección General, Jefe de RRHH, Gerente de Proyectos y Administrador; `ver` para todo rol que ya tenía `proyectos.personal`. Verificado en prod (solo lectura): Sonia Castillo (abogado+gerencia), Corianny Sánchez (jefe_rrhh), Eduardo NG (gerente_proyectos+gerencia) y Felipe Scheker (direccion) quedan con **operar**. Un capataz solo tiene `ver` y el servidor rechaza vetar (42501).

## Bloqueo

Trigger `trg_personal_obra_veto` (BEFORE INSERT OR UPDATE en `personal_obra`): si el documento normalizado coincide con un veto vigente (insert, cambio de documento o reactivación a `activo` / `activo_en_obra`), lanza `P0001` con mensaje estable **`persona_vetada`**, el motivo en `DETAIL` y el id del veto en `HINT`. Personas sin documento no se bloquean: solo salen como «posible coincidencia por nombre» (sin motivo).

**Rastro del intento**: la excepción revierte la sentencia, así que el evento `intento_bloqueado` no puede escribirse dentro del trigger. Se registra (a) en los importadores, que verifican el veto antes de insertar y capturan la excepción por fila, y (b) desde el cliente con `personal_obra_veto_registrar_intento()` tras recibir `persona_vetada` (transacción nueva). No se usa dblink.

Funciones ajustadas (cuerpo vivo + veto): `importar_personal_obra` y `importar_listado_personal_obra` (una fila vetada no tumba el lote: se devuelve `{codigo:'persona_vetada', motivo, veto_id}` por fila y el contador `vetados`), `levantamiento_marcar` (no se marca **presente** a un vetado), `fusionar_personal_obra` (solo reapunta el veto a la ficha que se conserva).

Al vetar a alguien ya registrado **no cambia estado ni borra nada**: se notifica (`sgc.notificar`) a quienes operan vetos, a Legal/RRHH y al responsable de cada obra donde tiene ficha activa; «Dar de baja de la obra» es una decisión humana.

## Pantallas

- Expediente: botón **Vetar** / **Levantar veto**, insignia `VETADO`, banner con motivo/categoría/quién/cuándo, y sin impresión ni emisión de carnet.
- Lista de personal: insignia y acción Vetar por fila; enlace a **Vetados** (`/proyectos/personal/vetados`, con filtros obra/estado, búsqueda y Excel).
- Registro: consulta preventiva al salir del campo documento; si el guardado devuelve `persona_vetada` se muestra «Persona vetada — no se puede registrar».
- Importación: filas vetadas en la vista previa y en el resultado.
- Levantamiento del día: insignia y «Presente» deshabilitado.
- Proyectos › Equipo: tarjeta «Personas vetadas en esta obra (N)» con «Dar de baja de la obra».
- Dashboard: tarjeta «Vetados activos en obra» (solo aparece si hay; no es una sección ocultable EC2, porque esa lista cerrada se valida en el servidor).
- Reclutamiento: aviso sin bloqueo en el detalle del candidato.

## Auditoría

`trg_auditoria` (`fn_auditoria`) está en ambas tablas: vetar y levantar quedan en `sgc.auditoria` (INSERT/UPDATE del veto con antes/después). Cada lectura del motivo desde una alerta (consulta preventiva, expediente, lista por obra, vista previa de importación) inserta un evento `motivo_leido`, que también queda en `sgc.auditoria`. Intentos bloqueados y alertas de candidato igual.

## Pendiente conocido

- La emisión/impresión de carnet se bloquea en la web; el RPC `emitir_carnet_personal` no se tocó (no valida veto en servidor).
- Equivalente en la app móvil `csd-app` (PROMPT-163): las pantallas de registro/levantamiento deben manejar `persona_vetada` y llamar a `personal_obra_veto_registrar_intento`.
