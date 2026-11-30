# Diseño — Recepción de conduce "por excepción"

Estado: propuesta (sin implementar). Origen: diagnóstico de prod del 2026-11-08 (solo lectura).

## Problema (medido en prod, sin `es_prueba`)
- 160 de 258 salidas reales están en `entregado_incompleto`; **156 por `cantidad_recibida` NULL** y solo 4 por faltante real.
- Causa: `conduce_confirmar_receptor` (`sql/2026-08-31-bd2-recibir-foto-firma.sql`) y `entregar_conduce` (`sql/2026-08-19-au1-…`) marcan incompleto si `cantidad_recibida is null or < cantidad`. El cliente que confirma sin mandar `p_items` (flujo del receptor en dispositivo, probablemente csd-app) deja NULL.
- La pantalla web (`conduce.html` ~L295, `conduce.ts` L502) ya precarga `cantidad_recibida = cantidad`, pero muestra un input numérico por línea: parece que hay que revisar todo.
- Tendencia: oct-2026 87 incompletas vs 7 completas.

## Principio
La recepción asume "llegó todo". El receptor solo toca lo que falló. Nunca se infiere del silencio.

## Pantalla (web `conduce` y paridad móvil)
1. **Decisión inicial (2 botones grandes)**
   - `Recibí todo completo` (primario)
   - `Hubo faltantes` (secundario)
2. **Si "Recibí todo completo"**: colapsa la lista de líneas (solo resumen "12 artículos · todo OK"), pide firma + foto como hoy, y confirma.
3. **Si "Hubo faltantes"**: lista con todas las líneas en OK. Cada línea tiene un toggle "Falló". Solo al tocarlo aparece:
   - Stepper **"Faltaron ___ de N"** (se captura lo que faltó, no lo que llegó; guardado = `cantidad − faltante`). Teclado numérico, máx = N.
   - Motivo en chips: `No llegó` · `Llegó de menos` · `Dañado`. `Dañado` pide foto de la línea.
4. **Resumen antes de firmar**: "3 de 12 líneas con faltante" en rojo + detalle. Si no marcó ninguna línea en modo faltantes, el botón de confirmar queda deshabilitado con el mensaje "Marca al menos una línea o elige 'Recibí todo'".
5. Reglas de UI del proyecto: iconos SVG (AW12), textos con `t()` y claves en `public/i18n/en.json` (BS4), OnPush + signals, a11y AA (toggle con `role="switch"`, objetivos táctiles ≥44 px), `prefers-reduced-motion` (CJ4, nivel "simple").

## Servidor (migración; dev primero → ledger → prod, reglas BU1/CD10)
Cambiar `entregar_conduce` y `conduce_confirmar_receptor` para exigir intención explícita:
- Nuevo parámetro `p_recibido_completo boolean default null` (retrocompatible).
- `p_recibido_completo = true` → el servidor fija `cantidad_recibida = cantidad` en todas las líneas; estado `entregado`.
- `p_items` con líneas (incluye faltantes) → igual que hoy; `entregado_incompleto` solo si alguna línea `< cantidad`.
- Ninguno de los dos (o `p_items` vacío con líneas sin cantidad) → `raise exception 'Indica si recibiste todo completo o registra los faltantes.'`
- Se elimina `cantidad_recibida is null` como causa de incompleto; NULL pasa a ser un estado inválido post-confirmación.
- Faltante guarda motivo: columnas `detalle_salidas.faltante_motivo text check (… in ('no_llego','de_menos','danado'))` y `faltante_foto_path text` (AT11: lo que se captura debe verse → mostrar en detalle de salida, dashboard y aviso al encargado).
- RLS/grants: columnas nuevas heredan la política de `detalle_salidas`; verificar `grant` y que `security definer` mantenga `search_path` (regla 3).

## Interconexión (regla 1)
- Dashboard: KPI "Salidas con faltante" cuenta solo faltantes reales (hoy infla con NULL). `dashboard.ts`.
- `notificar-entrega` y aviso al encargado (bq4): disparar solo con faltante real.
- `confirmaciones.ts`, `salidas.html` (muestra `cantidad_recibida` y `—`): mostrar faltante y motivo.
- Stock destino: confirmar que la entrada a bodega destino usa `cantidad_recibida` (no verificado).

## Datos históricos (decisión de operación, no técnica)
156 salidas con líneas NULL. Solo se pueden pasar a `entregado` si operación confirma que llegaron completas. Si se aprueba: `scripts/data-fixes/2026-MM-DD-…sql` versionado + ledger, dev antes que prod.

## Pruebas
- SQL: confirmar completo (todas las líneas = cantidad), con faltante (estado incompleto + motivo), sin intención (error), cantidad > enviada (error existente).
- Web: modo completo no muestra inputs; modo faltantes exige ≥1 línea; stepper respeta máximo.
- `npm run build`, `npm test`, y flujo e2e en dev.sgcconstructorasd.com antes de `release-check` (CP5).

## Abiertos
1. ¿"Recibí todo completo" exige foto como hoy exige firma?
2. Código de csd-app (no está en este repo): hay que aplicar el mismo flujo; hasta entonces el servidor rechazará sus confirmaciones sin intención → coordinar release o aceptar `p_recibido_completo` por defecto solo durante una ventana de transición.
3. Aprobación operativa de la corrección de las 156 históricas.
