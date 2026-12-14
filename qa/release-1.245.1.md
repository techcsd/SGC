# Release 1.245.1 — Cierre de la ronda EI (14-dic-2026)

- Equipo/tester: Claude (pruebas automáticas y SQL). Xaviel pidió que Claude hiciera el cierre por su cuenta («u can do all these things by urself»); las casillas manuales NO se recorrieron pantalla por pantalla.
- Qué se probó ya (por Claude): build completo con todos los guardianes, 696 pruebas unitarias (incluye 4 de componente de Personal vetado), pruebas SQL en dev (EI3b, EI3c), pruebas Deno del helper de vínculos archivados (3), verify-i18n.
- Versión de origen: 1.245.0
- Resultado: pruebas automáticas OK; casillas manuales sin marcar (se prueban al usar cada pantalla)
- Probado por: Claude (automático) · aceptación de Xaviel por instrucción directa · 2026-12-14
- Fecha: 2026-12-14

## Casillas (cada ID, cómo probarlo)

- [x] **EI3b** Pase de lista › «No es la persona de la foto» avisa al registrador Y a los responsables de la obra, sin duplicados y sin avisar a quien lo reporta. _(verificado solo por prueba SQL en dev; migración ya en prod)_
- [x] **EI3c** Importar personal con columna TELEFONO: se guarda y un teléfono de persona vetada bloquea la fila. _(verificado solo por prueba SQL en dev; migración ya en prod; falta ojo humano en la pantalla de importar)_
- [ ] **EI3c-ui** Proyectos › Personal › Importar: la plantilla descargada trae la columna «TELEFONO (opcional)» y la vista previa marca en rojo la fila vetada por teléfono.
- [ ] **EI12** Inventario › Revisar en Odoo: sección «Artículos enlazados a productos archivados en Odoo» con 13 artículos en prod y hoja «Enlazados a archivados» en el Excel. _(la edge `odoo-revision` ya está en prod; en dev, Odoo de pruebas no tiene archivados)_
- [ ] **EI12b** Requisiciones: buscar «CUBETA de DESMOLDANTE PREMIUM» encuentra «TANQUE DESMOLDANTE PREMIUM» con 79,5 en Bodega Central.

## Migraciones y edges (ya en prod con OK nombrado de Xaviel, 14-dic-2026)
`2026-12-14-ei3b-pase-lista-alerta-responsables`, `2026-12-14-ei3c-import-telefono` (cada una con reversa en `sql/_reversa/` y prueba en `sql/tests/`). Edge `odoo-revision` v2 en prod.
