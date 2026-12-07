# Auditoría de correos del SGC — 04 de diciembre de 2026

Para: Xaviel y la gerencia. Escrito sin jerga. Todas las cifras salen de la base de datos real (solo lectura, 30 días: 5 nov – 4 dic) y se pueden repetir con las consultas del final.

## Resumen en 10 líneas

1. El sistema llegó a **100 de 100 correos del día** (el plan gratis de Resend permite 100 por día y **cuenta cada persona que recibe como un correo**).
2. **97 de cada 100 correos son del mismo evento: «requisición nueva»** (2.037 de 2.096 en 30 días).
3. Cada requisición nueva se mandaba a **20 personas** (en promedio 35 antes del 26-nov). Eran todas las que tienen el módulo Inventario: **12 ingenieros de campo, la gerencia, dirección, RRHH, el asesor externo y el administrador**.
4. Quien de verdad actúa sobre una requisición nueva son **3 personas** (almacén, logística y compras, más el administrador).
5. **Sonia** (abogada y gerencia) recibió **67 correos de requisiciones en 30 días**; ninguno era de su trabajo.
6. Un tercio de los correos (**≈ 640 de 2.096**) iban a cuentas que no existen como buzón: cuentas de prueba (`qa_`), de choferes (`.local`) y personas de prueba. El filtro que se hizo el 26-nov solo cubría las requisiciones.
7. «Publicar versión» de la app mandaba un correo a **todos los usuarios activos** (unas 60 personas en un solo clic).
8. El día laboral típico (mediana de los últimos 10 días con envíos) es de **45 correos**; hubo días de 77–84.
9. Hoy (4-dic) salieron 60 correos, **todos de requisiciones**, todos por Resend.
10. Entre el 25 y el 27 de noviembre **886 correos fallaron** porque se acabó la cuota mensual; el respaldo (Brevo) se activó el 3-dic.

## Quién recibe qué, hoy y después del cambio

| Correo | Clase | Quién lo recibía | Quién lo recibe ahora |
|---|---|---|---|
| Requisición nueva | **Accionable** | ~20 personas (todo Inventario + gerentes) | Quien aprueba, despacha o compra: almacén, logística, coordinación de compras y administrador (**3 personas hoy**). El resto la sigue viendo en la app y por aviso en el celular. |
| Requisición aprobada / rechazada | Accionable | Solo quien la pidió | Igual (no cambia). |
| Solicitud de compra nueva | Accionable | Todo el módulo Compras | Coordinación de compras, logística, asistente administrativa y administrador. Quien la pidió siempre recibe la respuesta. |
| Conduce entregado / recibido | Informativo | Todo Inventario | Almacén, logística y administrador. |
| Avisos de flota (bloqueo, consumo anormal) | Accionable | Todo el módulo Flota | Jefes de flota, logística y administrador. |
| Reporte nuevo en Soporte | Accionable | Todo «admin» | Administrador y Tecnología. |
| Incidente o accidente de obra | **Crítico** | Equipo de la obra + admin | Igual (siempre sale), sin cuentas de prueba ni el asesor externo. |
| Informe de incentivo semanal, pagos con descargo, alertas de infraestructura | **Crítico** | Sus listas propias | Igual (siempre salen). |
| Resumen semanal de operaciones, informe de obra, incentivo diario, cronograma | Informativo | Sus listas propias | Igual, pero se pausan si el día ya pasó del 50 % del tope. |
| **Aviso de nueva versión** | Informativo | **Todos los usuarios activos** | **Apagado por correo** (el aviso dentro de la app y por celular sigue llegando a todos). Si se enciende, solo Tecnología y administrador. |

## Qué recibía Sonia y qué debe recibir

- Recibía (30 días): **67 correos de requisición nueva** (38 llegaron, 29 fallaron por cuota). También habría recibido entregas y avisos de flota por tener el rol Gerencia.
- Debe recibir por correo: lo **legal**, los **incidentes y accidentes**, lo de **dirección** y lo que le asignen a ella. Requisiciones, entregas y flota pasan a verse **solo en la app**.
- Lo mismo aplica a Eduardo y Héctor (Gerencia) y a Corianny: ya no reciben por correo lo que no es accionable para ellos. La regla es por **rol**, no por persona; si alguien necesita un correo, se enciende en Administración › Matriz de notificaciones.

## Cuentas que no deberían recibir nada

- Cuentas `qa_*`, de choferes `*.local`, correos de prueba (`test.…`) y personas marcadas como prueba: **fuera de todo correo** (nueva regla en la base de datos y en la puerta de salida de correos).
- **Alejandro Miranda (asesor externo):** fuera de los correos por módulo (requisiciones, entregas, flota, compras, incidentes).

## Consumo en un día laboral típico

| | Antes | Después (estimado) |
|---|---|---|
| Correos por requisición nueva | 20 | 3 |
| Día típico (mediana) | **45** | **≈ 8–12** |
| Día pico | 77–84 | ≈ 20 |
| «Publicar versión» | ≈ 60 en un clic | 0 |

La meta era **≤ 40 por día**; el cálculo la cumple con holgura. **El «después» es una estimación** hecha con los mismos eventos de los últimos días y las listas nuevas; se confirma midiendo 3–5 días hábiles con la tarjeta «Correos hoy» (Tecnología › Envíos automáticos).

## Qué se hizo (todo reversible desde la Matriz)

1. **Puerta única de correos:** descarta cuentas que no son buzón y aplica un **tope diario de 80** (deja margen bajo los 100): lo crítico siempre sale; lo accionable se pausa al 70 % (56); lo informativo al 50 % (40). Lo pausado queda en espera y sale al día siguiente; lo que se ve dentro de la app no se toca.
2. **Tarjeta «Correos hoy»** en Tecnología › Envíos automáticos (por proveedor y por tipo) y **aviso a Tecnología al llegar al 80 %**.
3. **Listas de «quién necesita enterarse»** por tipo de correo (tabla de arriba), guardadas en la Matriz.
4. **Versión sin correo masivo.**
5. **Respaldo Brevo:** probado por pruebas automáticas (si Resend falla o se agota, sale por Brevo y se anota). **Falta probarlo con un fallo real en dev/prod** (ver «Pendiente»).

## Pendiente / decisión de Xaviel

- **Plan de Resend:** limpiando destinatarios el consumo baja de 45 a ≈ 10 al día, y el tope diario es de 80, así que el plan gratis alcanza. Si el negocio crece, el plan Pro (20 USD/mes, 50.000 al mes, sin tope diario) es la salida definitiva; no es urgente.
- Revisar con Eduardo, Héctor, Sonia y Corianny que quedan conformes con lo que ya no les llega por correo.
- Confirmar con 3–5 días de datos reales que el día típico quedó por debajo de 40.

## Consultas para repetir la medición (solo lectura)

```sql
-- Correos enviados por día (últimos 30 días)
select created_at::date as dia, count(*) from sgc.notif_entregas
 where canal = 'email' and estado = 'enviada' and created_at > now() - interval '30 days' group by 1 order by 1;
-- Por tipo y proveedor
select tipo, proveedor, estado, count(*) from sgc.notif_entregas
 where canal = 'email' and created_at > now() - interval '30 days' group by 1, 2, 3 order by 4 desc;
-- Uso de hoy desde la puerta única (después del cambio)
select sgc.correo_uso_hoy();
```
