# Release 1.249.0 — ronda EM (22-dic-2026): alquiler, códigos RP, OC↔requisición, avisos exactos

- Equipo/tester: Claude (solo dev)
- Versión de origen: 1.248.3
- Resultado: PENDIENTE — falta la prueba humana en el navegador (dev) antes de cualquier paso a prod
- Probado por: Claude · 2026-12-22 (SQL/unitarias); la prueba visual la hace Xaviel
- Fecha: 2026-12-22

## Hecho y verificado (dev)
- [x] `em3`, `em3b`, `em10`, `em10b`, `em10c`, `em11`, `em14`, `em15`, `em17` aplicadas en dev y registradas en el ledger; sus pruebas `sql/tests/em*` pasan.
- [x] Aislamiento del usuario externo (`em10-alquiler-maquinaria.test.sql`): como `alquiler_externo` ninguna tabla de `sgc` devuelve filas ajenas a su contrato; ve 1 contrato por RPC, sin tarifa; no puede aprobar, cerrar ni ver el estado de cuenta.
- [x] Cobro: mínimo diario de 4 h con 3 h trabajadas ⇒ 4 h × RD$1,500 = RD$6,000; sin aprobar no se cobra.
- [x] `audit-sin-sobrecargas` 0 ambiguas; `cobertura-conector` OK; build y 824 pruebas OK; edges `mcp`, `assistant` y `alquiler-crear-externo` desplegadas en dev.

## Casillas manuales (Xaviel, en dev.sgcconstructorasd.com)
- [ ] Admin › Comentarios y Reportes: columna «Código», copiar, buscar «RP-61»; abrir `?id=<uuid>` abre el detalle.
- [ ] Pedirle a Claude (conector) «lee el RP-00005 y mira la foto» — devuelve código y URLs de fotos.
- [ ] Flota › Vehículos › un telehandler: «Alquilar esta máquina…» crea el contrato; desaparece de rutas/combustible/conduce; sigue en Mantenimientos.
- [ ] Alquiler › contrato: «Agregar persona del cliente» crea el acceso; entrar con ese usuario (en dev el login está limitado a Tecnología: probar con un usuario de Tecnología o en prod tras el OK) y comprobar que solo ve su contrato.
- [ ] Aprobar / devolver un día; Estado de cuenta; Devolver la máquina (vuelve a «Activo»).
- [ ] Mi agente: «Ir al pendiente» abre Reportes con «abiertos > 48 h»; las entregas repetidas salen en una fila.
- [ ] Calendario: evento de 45 min, uno de 15 min y entrega de 4:00 p. m. (franja de arriba).
- [ ] Requisición › «Órdenes de compra de Odoo»: vincular P01098; por Claude «vincula la REQ-000195 con la P01098».
- [ ] Tocar avisos de requisición y echada: abren el elemento exacto.
- [ ] Transferencia de un conduce sin vehículo, aceptada desde la app 2.85.x eligiendo vehículo: «Transporta» cambia.

## Casillas manuales añadidas
- [ ] Mi agente › «Oficina 3D»: tu escritorio y los de quienes tienes algo abierto; clic en uno abre el panel con «Ir al pendiente»; en una PC lenta vuelve a la lista con aviso.
- [ ] Mensajes › informe del agente de la mañana/equipo se ve como tarjeta (sin `##` ni `|---|`) y sin cuentas QA; el 7:00 no llega si no hay nada.
- [ ] Modal, panel lateral, aviso, Ctrl K y campana entran/salen suave; con «Reducir movimiento» solo fundido.
- [ ] Claude: «cambia la nota del vehículo X a …» → borrador con antes→después → confirmar; un id «placeholder» se rechaza.
- [ ] Requisición con renglón ya despachado en parte: «Cambiar artículo» funciona y conserva lo despachado.
- [ ] Flota › Transferencias pendientes: «Recordarle» (avisa al chofer; no repite antes de 30 min).
- [ ] Usuario externo de alquiler no aparece en directorio/chat de la empresa.
- [ ] `select sgc.alquiler_avisos()` (o esperar las 6 p. m.): avisa del reporte faltante.

## Pendiente de la ronda (no incluido en 1.249.0)
csd-app (PROMPT-179, otro repo), confirmación dentro del chat (elicitation MCP), `proponer_echada`/`correccion_bitacora`, PDF propio del estado de cuenta, aviso SGC↔Odoo por almacén.
