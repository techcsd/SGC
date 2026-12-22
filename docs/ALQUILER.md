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
