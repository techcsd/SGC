# Matriz de correos — tipo × rol × canal × clase

Vigente desde la ronda EF (04-dic-2026). Complementa Administración › **Matriz de notificaciones** (donde se cambia sin tocar código).

## Cómo decide el sistema a quién escribir

1. Se parte de la lista base del correo (por módulo, por equipo de la obra o la persona afectada).
2. Se quitan las cuentas que **no son buzón real**: `qa_…`, `test…`, `*.local`, personas marcadas como prueba (parámetro `correo_filtro_prueba`).
3. Se aplican las reglas de la Matriz. Las reglas «**solo correo**» (tipos `email_…`) **no afectan** la notificación dentro de la app ni el aviso al celular.
4. Se aplican los silencios que cada persona puso en Configuración › Notificaciones.
5. La **puerta única** (`_shared/correo.ts`) vuelve a descartar no-buzones y aplica el **presupuesto diario**.

## Clases y presupuesto (tope `correo_tope_diario`, 80 por defecto; cada destinatario cuenta)

| Clase | Qué es | Presupuesto |
|---|---|---|
| **Crítico** | Incidente, pago, informe de incentivo, alerta de infraestructura | Siempre sale |
| **Accionable** | Alguien tiene que hacer algo (aprobar, despachar, comprar, resolver) | Hasta el 70 % del tope (56) |
| **Informativo** | Solo enterarse | Hasta el 50 % del tope (40) |

Lo que no cabe queda en espera y sale al día siguiente (`correos-reintentar`). Tecnología recibe un aviso dentro de la app al llegar al 80 %.

## Matriz por tipo de correo

| Tipo de correo | Clase | Canal | Quién lo recibe por correo | Cómo se controla |
|---|---|---|---|---|
| Requisición nueva (`solicitud_material`) | Accionable | Correo (más app y celular para todos) | Guarda de almacén, logística, coordinación de compras, quien tenga «puede despachar» y administrador | Lista en `usuarios_destinatarios_requisicion()` + Matriz |
| Requisición aprobada / rechazada | Accionable | Correo | Solo quien la pidió | Silencio personal |
| Solicitud de compra nueva | Accionable | Correo | Coordinación de compras, logística, asistente administrativa, administrador | Tipo `email_compras` (Matriz) |
| Conduce entregado (`entrega`) | Informativo | Correo + app + celular | Correo: guarda de almacén, logística, administrador | Tipo `email_entrega` (Matriz) |
| Avisos de flota (`flota`, consumo anormal…) | Accionable | Correo + app + celular | Correo: jefe de flota, logística, administrador | Tipo `email_flota` (Matriz) |
| Reporte de Soporte (`soporte`) | Accionable | Correo + app + celular | Correo: administrador, desarrollador | Tipo `email_soporte` (Matriz) |
| Incidente de obra (`incidente`) | Crítico | Correo + app + celular | Equipo de la obra + administrador (sin cuentas de prueba ni asesor externo) | Tipo `email_incidente` (Matriz) |
| Incentivo semanal / pagos con descargo / alertas de infraestructura | Crítico | Correo | Sus listas propias | Parámetros de cada envío |
| Resumen semanal, informe de obra, incentivo diario, cronograma, rendimiento de flota | Informativo | Correo | Sus listas propias | Interruptor en Tecnología › Envíos automáticos |
| Nueva versión de la app | Informativo | App + celular (**correo apagado**) | Correo solo si `version_correo_activo = true`: Tecnología y administrador | Parámetro |

## Cómo revertir o ajustar

- **Una regla:** Administración › Matriz de notificaciones → filas `email_…` (el rol permitido se enciende/apaga; una regla global «apagada» + roles «encendidos» = lista de quién sí recibe).
- **Todo EF9:** `sql/_reversa/2026-12-04-ef9-destinatarios.sql`.
- **El tope:** `update sgc.parametros set valor = '100' where clave = 'correo_tope_diario'` (o el número que convenga).
- **Cuentas de prueba en dev:** `correo_filtro_prueba = 'false'`.
