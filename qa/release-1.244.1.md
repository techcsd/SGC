# Release 1.244.1

- Equipo/tester: Claude (por encargo de Xaviel) — pruebas automáticas; sin recorrido en navegador de esta parte
- Qué se probó: tests Deno de las herramientas de Odoo (8), cobertura del conector, evals de Compa (47), build y tests unitarios.
- Versión de origen: 1.244.0
- Resultado: PENDIENTE de la prueba humana en dev
- Probado por: pendiente (Xaviel)
- Fecha: 2026-12-08

## Casillas

- [ ] **Inventario › Almacén › «Actualizar con Odoo»**: muestra «Existencias actualizadas con Odoo» y la hora; si Odoo no responde, avisa y conserva la lectura.
- [ ] **Compa (conector)**: «compara el stock de RADIO BAOFENG entre SGC y Odoo» devuelve una fila por almacén con «coincide» o la causa.
