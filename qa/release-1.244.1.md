# Release 1.244.1

- Equipo/tester: Claude en navegador real (Playwright, servidor local contra dev, usuario QA admin), por encargo de Xaviel
- Qué se probó: botón «Actualizar con Odoo» en un almacén de dev con 196 filas; Compa pidiendo comparar el stock de un artículo (tool `comparar_stock_odoo`) en dev; tests Deno de las herramientas de Odoo (8), cobertura del conector, evals de Compa (47), build y tests unitarios.
- Versión de origen: 1.244.0
- Resultado: OK en lo probado; la tabla de comparación por almacén no se vio en dev (el artículo de prueba no existe en el catálogo de dev), falta ojo humano
- Probado por: Claude (por encargo de Xaviel) · 2026-12-08
- Fecha: 2026-12-08

## Casillas

- [x] **Inventario › Almacén › «Actualizar con Odoo»**: con el almacén con filas el botón estaba habilitado; al pulsarlo mostró «Última lectura de Odoo: <hora>» y recargó la lista. El botón queda desactivado si el almacén no tiene artículos.
- [ ] **Compa (conector)**: «compara el stock de RADIO BAOFENG entre SGC y Odoo». En dev, Compa llamó a la herramienta y respondió que el artículo no está homologado en el catálogo de dev (y mostró las existencias de Odoo); falta ver la tabla SGC vs Odoo con un artículo homologado (en prod RADIO BAOFENG sí está vinculado: SGC 18 = Odoo 18).
