# Release 1.245.0 — Ronda EI (14-dic-2026)

- Equipo/tester: Xaviel (aceptación) + Claude (pruebas automáticas y SQL). Xaviel aceptó el QA el 14-dic-2026 y pidió que Claude lo registrara; la lista de casillas de abajo NO se recorrió pantalla por pantalla antes de aceptar.
- Qué se probó ya (por Claude): build completo con todos los guardianes, 692 pruebas unitarias, pruebas SQL en dev (EI5, EI3, EI11), pruebas Deno de `wa-extract` (41), medición de páginas con Playwright (carta 1, lote 1, CR80 2).
- Versión de origen: 1.244.2
- Resultado: ACEPTADO por Xaviel (14-dic-2026), con las casillas manuales sin marcar: se prueban en prod/dev conforme se use cada pantalla
- Probado por: Xaviel (aceptación explícita, registrada por Claude) · Claude (automático) · 2026-12-14
- Fecha: 2026-12-14

## Casillas (cada ID, cómo probarlo en dev)

- [ ] **EI1** Tecnología › Compa en WhatsApp › Estado: tarjeta por equipo con «Funcionando / Necesita vincular / Sin conexión…», «desde hace N», pasos para vincular; solo admin/Tecnología ven el QR (requiere el listener nuevo, ver `qa/ei1-listener-propuesta.md`). Banner rojo en Hallazgos y Resúmenes si Compa no lee.
- [ ] **EI2** Proyectos › Personal › Personal vetado: filtros en una fila, búsqueda mientras escribes, Vigentes/Levantados/Todos con conteos, «Ver prueba» (admin), filas con avatar, estado vacío que cuenta lo oculto, Excel activo con filas, tarjetas en móvil.
- [ ] **EI3** Personal de obra › «Pase de lista»: elegir obra, escanear un carnet (o escribir `CSD-000009` + Enter) → «misma obra» marca presente; carnet de otra obra / vetado / inactivo no marcan; «No es la persona de la foto» deja evento. La página pública `/verificar` no cambió.
- [ ] **EI3b** Carnet sin banda azul, QR grande, mismo diseño en pantalla e impresión.
- [ ] **EI4** Clic en la barra de búsqueda de Personal de obra: borde y halo visibles; «×» para borrar.
- [x] **EI5** Registrar a alguien con el mismo documento / mismos dígitos / mismo nombre (cualquier orden, con o sin acentos) / mismo teléfono que un vetado → «Registro bloqueado… Coincide: …», «Siguiente» deshabilitado; «Es otra persona» con motivo ≥10 caracteres lo deja pasar. También en Importar Excel. _(verificado solo por prueba SQL en dev: bloqueo por documento/dígitos/nombre/teléfono y excepción; falta ojo humano en la pantalla)_
- [ ] **EI6** Buscar «mesie» con «Activos»: sale «1 coincidencia oculta · de prueba» con «Mostrar coincidencia»; chip «Ver prueba» en la barra (admin).
- [ ] **EI7** Registrar personal › paso 2 pide 3 fotos; las 2 del carnet aparecen en el Resumen (paso 5) como «Entrega del carnet (opcional)».
- [ ] **EI8/EI10** Expediente: carnet arriba a la derecha (fijo en escritorio, debajo de las fotos en pantalla estrecha); Evidencia fotográfica justo bajo los datos, 5 casillas 3:4, «N de 5», visor con flechas y descarga.
- [x] **EI9** Expediente › Imprimir: «Hoja carta (normal)» sale en 1 hoja con frente y dorso lado a lado; «Impresora de carnets (CR80)» 2 páginas; «Hoja con 8 carnets (lote)» 1 hoja. El dorso ya no dice «(809) 000-0000». _(verificado automáticamente por Claude: PDF carta=1 página, lote=1, CR80=2; sin ojo humano en impresora real)_
- [x] **EI11** (dev) Con el listener de dev retirado no llega ningún correo `[DEV → …]`. En prod: 1 correo al caer, 1 recordatorio al día (8 a. m.), 1 al volver, tope 20/día. _(verificado solo por prueba SQL y pruebas Deno: tope 20/día y alerta por cambio de estado)_
- [ ] **EI12** Inventario › Requisiciones › aprobar: un artículo con «Stock: 0» muestra «Hay en otros almacenes: N en …». **Pendiente de Xaviel (datos de prod):** unir «CUBETA de DESMOLDANTE PREMIUM» (CSD-03-013, Odoo 1527 archivado) con «TANQUE DESMOLDANTE PREMIUM» (CSD-03-012, Odoo 1374, 79,5 en Odoo).
- [ ] **EI-H4** Inventario › Conduces: filtro «Todos los estados».

## Migraciones (solo dev hasta el OK a prod)
`2026-12-14-ei11-alertas-listener`, `2026-12-14-ei5-veto-coincidencias`, `2026-12-14-ei3-pase-lista-carnet` (cada una con reversa en `sql/_reversa/` y prueba en `sql/tests/`). Edges `wa-extract` y `wa-ingest` desplegadas a dev.
