# Alquiler de maquinaria (EM1/EM10)

Módulo `alquiler`, aparte de Flota. Una máquina (vehículo de Flota) pasa a estado `alquilada` mientras dura un contrato.

## Cómo funciona
1. **Contrato** (`alquiler_contratos`, código `ALQ-00001`): máquina, cliente (`clientes`), obra del cliente, fechas, quién opera (`csd`/`cliente`/`ambos`), tarifa por hora, mínimo (por día o por mes), combustible a cargo, horómetro de entrega. Un solo contrato activo por máquina.
2. **Personas** (`alquiler_contrato_personas`): operadores y supervisor. Pueden ser nuestros choferes o **externos** (usuario con rol `alquiler_externo`, creado por la edge `alquiler-crear-externo`, con contraseña temporal; si no hay correo se genera `<teléfono>@externo.constructorasd.com`).
3. **Reporte diario** (`alquiler_reportes_diarios`): horario, almuerzo, horómetro inicial/final (las horas salen del horómetro), qué hizo, número y **foto del talonario** (bucket privado `alquiler`), galones. Un reporte por contrato y día; corregirlo deja historial. Validaciones: no futuro, máx. 7 días atrás (gestión sin límite), horómetro final ≥ inicial, más de 16 h pide motivo. Idempotente por `client_uuid` (outbox de la app).
4. **Revisión**: quien gestiona aprueba o devuelve con nota (avisa a quien reportó). Solo lo aprobado se cobra.
5. **Cobro** (`alquiler_estado_cuenta`): una sola fórmula. Horas facturables = suma de horas aprobadas, con mínimo **por día** (cada día `max(horas, mínimo)`) o **por mes** (cada mes `max(horas del mes, mínimo)`); total = horas facturables × tarifa. **Sin ITBIS.** No toca Odoo.
6. **Devolver a Vehículos** (`alquiler_contrato_cerrar`): horómetro de devolución, la máquina vuelve a `activo` y los externos del contrato pierden acceso.

El combustible del alquiler **no** entra a `combustible` de Flota ni a sus alertas.

## Aislamiento de la persona externa (crítico)
- Rol `alquiler_externo` = solo el módulo `alquiler`.
- Política **restrictiva** `em10_externo_fuera` en cada tabla de `sgc` (suma AND a las existentes: no cambia nada para el personal) y las vistas `SECURITY DEFINER` filtran con `not alquiler_es_externo()`. El externo se ve solo a sí mismo en `usuarios`/`usuarios_roles`.
- **Tabla nueva en `sgc` ⇒ correr `select sgc.alquiler_cerrar_tabla('nombre')`** y la prueba `sql/tests/em10-alquiler-maquinaria.test.sql`, que recorre TODAS las tablas como externo y falla si ve filas ajenas.
- El externo lee por RPC: `alquiler_mis_contratos()` (sin tarifa), `alquiler_reporte_guardar`, `alquiler_reporte_confirmar` (supervisor), `alquiler_combustible_registrar`.

## Contrato para la app móvil (csd-app)
RPC: `alquiler_mis_contratos`, `alquiler_reporte_guardar(p_client_uuid, p_contrato, p_fecha, p_hora_inicio, p_hora_fin, p_almuerzo_min, p_horometro_inicio, p_horometro_fin, p_que_hizo, p_talonario_numero, p_talonario_foto_path, p_galones, p_motivo_exceso)`, `alquiler_reporte_confirmar(p_id)`, `alquiler_combustible_registrar`. Bucket `alquiler`, ruta `<contrato_id>/<YYYY-MM-DD>/talonario-<uuid>.jpg`. Pendiente en la app: tarjeta «Alquiler» en Inicio (solo con el módulo), pantalla del reporte diario con outbox.

## Pendiente
Avisos (reporte del día que falta a las 6 p. m.; días por revisar > 48 h), PDF del estado de cuenta, excluir a los externos del chat/directorio y de los agentes (hoy no tienen plantilla de agente y el calendario los marca `no_empresa`).

## Hotfix 1.249.2 — el operador solo toma una foto del horómetro

- El operador toma **una foto del horómetro** y elige un **motivo** (inicio del día · pausa de comida · pausa · reanudó · fin de jornada). La IA lee el número (edge `alquiler-leer-horometro`, la hace la app), el operador lo confirma y envía. No llena campos.
- `sgc.alquiler_lectura_registrar(p_client_uuid, p_contrato, p_motivo, p_horometro, p_foto_path, p_horometro_ia, p_confianza_ia, p_momento)` guarda la marca en `sgc.alquiler_lecturas` y recalcula el día: **horas = horómetro del fin − horómetro del inicio** (inicio = lectura «inicio del día», o la primera del día). El horómetro no avanza con la máquina parada, así que las pausas no se restan a mano. El día queda `por_revisar` en `alquiler_reportes_diarios` (mismo flujo de aprobación y estado de cuenta).
- Reglas del servidor: la lectura nunca baja respecto a la anterior; más de 16 h desde la lectura anterior del mismo día se rechaza (salvo gestor); solo los últimos 7 días (salvo gestor).
- **Flota**: cada lectura sube `vehiculos.kilometraje` (que para máquinas con `medida_uso = 'horas'` es el horómetro; solo sube).
- **Combustible**: `alquiler_combustible_registrar(…)` acepta foto del horómetro (+ horómetro leído) y, opcional, foto del conduce; los galones se escriben. Con horómetro, también marca una lectura `combustible`.
- **Para Flota/Logística**: `alquiler_horas_resumen(p_contrato, p_dias)` → horas de hoy, semana, mes, promedio 30 días, galones del mes, estado de hoy (trabajando / en pausa / terminó / sin reporte), y tablas por día, semana y mes. Se ve en Alquiler › detalle del contrato › «Horas de uso». `alquiler_lecturas_de(p_contrato, p_dias)` lista las fotos con lo que leyó la IA y si el operador lo corrigió.

## Hotfix 1.251.1 — panel de operador en la web
El detalle de un contrato activo abre con «Hoy» (horas y lecturas), un botón por momento (inicio, comida, pausa, regreso, fin), combustible y reporte del día. Se abre solo el primer contrato activo. Una lectura de un día pasado pide la hora y se guarda con esa fecha (antes se guardaba como hoy). Permisos sin cambio (`sgc.alquiler_gestor()`: admin o rol con el módulo `alquiler`, u operador del contrato).

## Hotfix 1.249.3 — la web hace lo mismo que la app
En cada contrato activo (`/alquiler`) hay tres acciones: **Foto del horómetro** (con motivo), **Registrar combustible** y **Reporte del día**. Usan las mismas RPC (`alquiler_lectura_registrar`, `alquiler_combustible_registrar`, `alquiler_reporte_guardar`), el bucket `alquiler` (`<contrato>/<fecha>/<tipo>-<uuid>.jpg`) y la edge `alquiler-leer-horometro`. Las fotos se reducen a 1600 px antes de subir. El módulo tiene icono SVG propio en el menú.

**Roles con el módulo (28-dic, `em26`):** admin, gerencia, dirección general, logística, jefe de flota, gerente de proyectos, gerente de producción y subadministrador.

- **Operador propio (1.251.3):** en el contrato, «Agregar personal nuestro» pone a alguien de la empresa como operador. Asignar el vehículo en Flota NO lo añade al contrato. Las acciones de gestión solo se muestran a quien pasa `alquiler_gestor()`.
