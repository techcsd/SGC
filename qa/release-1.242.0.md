# Release 1.242.0

- Equipo/tester: Xaviel (presente) + Claude en navegador real contra dev (app local, usuario QA admin)
- Qué se probó: pantalla «Revisar en Odoo» en navegador (duplicados, negativo real de Odoo -12 PUNTAL ACERO, 9 almacenes sin vincular, 16 cuarentenas activas); RPC de preferencias de la Oficina con rollback; pruebas unitarias (orden/marca de duplicados); script de medición de carga validado contra el servidor local.
- Versión de origen: 1.241.0
- Resultado: OK
- Probado por: Xaviel (presente durante la revisión en navegador hecha por Claude) · 2026-12-07
- Fecha: 2026-12-07

## Casillas

- [x] **Inventario › Revisar en Odoo** (solo admin): carga las cuatro listas y «Descargar Excel para Chai» genera el archivo.
- [x] **Conduce › artículo** (almacenes con fuente Odoo): los de existencia primero; un «(copia)» sale como «posible duplicado».
- [x] **Oficina de agentes**: ocultar el Resumen y cambiar la vista 3D/lista se guarda en el servidor (`oficina_prefs`).
