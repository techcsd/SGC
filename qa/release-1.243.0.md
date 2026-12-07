# Release 1.243.0

- Equipo/tester: Claude en navegador real contra dev (app local, usuario QA admin), por encargo de Xaviel
- Qué se probó: migración `eg11` en dev (grupo «Almacén Central» sembrado con 3 almacenes, guardia de «un almacén en un solo grupo», RPC de stock total/desglose) y la pantalla Inventario › Grupos de almacenes en navegador (total y «Por almacén» ALMA | RM | WH).
- Versión de origen: 1.242.0
- Resultado: OK
- Probado por: Claude (por encargo de Xaviel) · 2026-12-08
- Fecha: 2026-12-08

## Casillas

- [x] **Inventario › Grupos de almacenes**: aparece «Almacén Central» con sus 3 almacenes; «Ver stock» muestra el total y «Por almacén» una columna por almacén más el total.
- [x] Un almacén que ya está en un grupo no se puede meter en otro (el servidor lo rechaza: «Ya están en otro grupo»).
- [ ] (Xaviel) En prod: confirmar que el grupo sembrado trae WH + ALMA + RM y ajustarlo con «Editar» si hace falta.
