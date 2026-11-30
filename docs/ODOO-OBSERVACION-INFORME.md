# Informe de la observación Odoo (#204) — consultas y corte del 30-nov-2026

Complementa `docs/ODOO-PASO-A-PROD.md` §10. **Solo lectura.** Las consultas son `SELECT` y se pueden correr como Tecnología en
Conciliación (RPC `odoo_canary_criterios()`, requiere `es_tecnologia()`) o directamente en SQL como solo lectura.

## Criterio vigente (§10)
2 semanas seguidas con: **SLO 99 % de publicaciones de salida en < 2 min** (ventana de 7 días, mínimo de muestras `odoo_slo_muestras_min`,
por defecto 10), **0 inciertos**, **0 «fuera de canal»** abiertas y errores del outbox explicados. Fecha más temprana de cierre: **2-dic-2026**,
condicionada a #202 (**#202 está CERRADO** desde el 28-nov: eran 24 conduces históricos anteriores al arranque de Odoo, cancelados sin reintentar).

## Consultas (solo lectura)
```sql
-- 1) SLO de publicación, ventana de 7 días (misma lógica que odoo_canary_criterios)
select count(*)                                                                             as muestras,
       count(*) filter (where actualizado_en - creado_en < interval '2 minutes')            as en_menos_de_2_min,
       round(100.0 * count(*) filter (where actualizado_en - creado_en < interval '2 minutes') / nullif(count(*), 0), 1) as pct_en_2_min,
       round(percentile_disc(0.99) within group (order by extract(epoch from (actualizado_en - creado_en)))::numeric, 1) as p99_s
  from sgc.odoo_eventos
 where agregado_tipo = 'salida_inventario' and estado = 'completado' and creado_en > now() - interval '7 days';

-- 2) Inciertos, fuera de canal y errores del outbox
select (select count(*) from sgc.salidas_inventario where odoo_sync_estado = 'incierto')                                  as inciertos,
       (select count(*) from sgc.odoo_discrepancias where tipo = 'fuera_de_canal' and resuelta_en is null)                as fuera_de_canal_abiertas,
       (select count(*) from sgc.odoo_eventos where agregado_tipo = 'salida_inventario' and estado in ('error', 'bloqueado')) as outbox_errores;

-- 3) Derivas abiertas por tipo
select tipo, count(*) from sgc.odoo_discrepancias where resuelta_en is null group by 1 order by 2 desc;

-- 4) Los 10 publicados más lentos de la ventana (para explicar el p99)
select id, creado_en, actualizado_en, round(extract(epoch from (actualizado_en - creado_en))) as segundos
  from sgc.odoo_eventos
 where agregado_tipo = 'salida_inventario' and estado = 'completado' and creado_en > now() - interval '7 days'
 order by segundos desc limit 10;
```

## Resultado del corte — prod, 30-nov-2026 15:59 UTC (solo lectura, cifras agregadas)
| Medida | Valor | Meta | ¿Cumple? |
|---|---|---|---|
| Muestras (7 días) | **5** | ≥ 10 | ❌ `pocas_muestras` |
| Publicadas en < 2 min | 2 de 5 (**40 %**) | ≥ 99 % | ❌ |
| p99 de publicación | **≈ 263 734 s (≈ 3 días)** | informativo | — (hay publicaciones que tardaron días) |
| Inciertos | 0 | 0 | ✅ |
| «Fuera de canal» abiertas | **17** | 0 | ❌ |
| Errores / bloqueados del outbox | 0 | 0 | ✅ |

Derivas abiertas: `picking_a_no_validado` **24**, `fuera_de_canal` **17**, `picking_huerfano` **6**, `transito_vencido` **1**.

## Conclusión y recomendación
**No hay evidencia para cerrar #204 el 2-dic.** El criterio de «0 fuera de canal» no se cumple hoy (17 abiertas), el volumen es bajo (5
publicaciones en 7 días, por debajo del mínimo para decir «cumple») y al menos una publicación tardó días, no minutos. Las 24
`picking_a_no_validado` y 6 `picking_huerfano` merecen revisión (pueden ser los mismos conduces históricos de #202 o pickings creados en Odoo
sin validar). **Propuesta:** mantener #204 abierto, resolver o justificar las 17 «fuera de canal» y las 24 `picking_a_no_validado`, y reiniciar
el conteo de las 2 semanas desde la primera semana limpia. El cierre lo decide Xaviel; este informe no cierra nada.

> Cifras tomadas de prod con consultas de solo lectura (`begin read only`); sin datos personales. Volver a correr las consultas 1–3 antes
> de decidir.

## Plan de cierre de #204 — causas y qué mueve cada número (corte 30-nov-2026, solo lectura)
| Medida | Causa real | Qué la mueve | Cuándo |
|---|---|---|---|
| **p99 ≈ 3 días / 40 % < 2 min** | Dos publicaciones (`crear` del 25-nov y del 27-nov) quedaron atoradas por el problema de Odoo 19 y se reintentaron a mano el 28-nov a las 18:06. Desde entonces: 63 s (29-nov) y 8 s (26-nov). | Nada que arreglar: salen de la ventana de 7 días por `creado_en`. | 25-nov sale el 2-dic; 27-nov sale el 4-dic. |
| **5 muestras (mín. 10)** | Poco volumen: 27 eventos completados en 14 días, solo 2 desde el 28-nov. | Uso normal (≥ 5 conduces publicados por semana, cada uno genera ≥ 2 eventos). | Depende del uso. |
| **24 `picking_a_no_validado`** | Son **conduces históricos de ago–oct** (mismos de #202): siguen en `despachado`, sin confirmar, con su evento cancelado por «sin existencias». 15 tienen ruta, 8 creadores distintos. | Operación decide cada uno: **anular** (desde 1.237.0 es posible aunque A esté publicado; aquí A está cancelado) o cerrarlo. Lista en Administración › Conduces huérfanos. | Cuando operación decida. |
| **17 «fuera de canal»** | «Picking SGC modificado por otro usuario de Odoo»: pickings 896-912, detectados el 22-nov y nunca vistos de nuevo. Los pickings nuevos (981-983 del 25-nov) NO se marcan, así que no es un fallo del detector. Hipótesis: intervención manual de Tecnología con otra cuenta de Odoo el 22-nov. | **Justificar** cada uno con motivo (nuevo en 1.238.0, Tecnología › Conciliación › Justificar); queda resuelto, con quién y cuándo, y el conciliador ya no lo reabre. | Tras confirmar la hipótesis. |
| **6 `picking_huerfano`** | Pickings `SGC-TRAS-<uuid>-A/B/-D1` creados el 30-nov que no corresponden a ninguna salida de SGC: coinciden con las pruebas en vivo de #374 (A y B con devolución). | **Justificar** (misma herramienta) tras confirmarlo con quien las hizo. | Tras confirmar. |
| **1 `transito_vencido`** | Material en tránsito 282 h. | Se resuelve con la recepción/anulación del conduce. | — |

**Calendario realista:** si desde hoy no entran nuevos «fuera de canal», la primera semana limpia termina hacia el **4-dic** (cuando sale de la ventana la publicación lenta del 27-nov) **y** siempre que haya ≥ 10 muestras; las 2 semanas seguidas se cumplirían hacia el **18-dic**. El 2-dic no.
