# QA 1.251.4 — hotfix EN (RP-00068, 00069, 00071)

## Automático (dev, 28-dic)
- [x] `sql/tests/en1`, `en2`, `en3` en dev (con rollback).
- [x] 854+ pruebas web, 749 Deno, `npm run build`, guardianes de prebuild, sin sobrecargas.

## Manual (dev.sgcconstructorasd.com) — pendiente
- [ ] **RP-68** Flota › Mantenimientos: completar un preventivo desde el panel saca al vehículo del aviso sin recargar.
- [ ] **RP-68** Completar un preventivo sin kilometraje (botón de la fila y formulario) no deja y explica por qué.
- [ ] **RP-68** Sale «Próximo mantenimiento: X km (faltan Y)»; un equipo por horas dice «h».
- [ ] **RP-71** Vehículo con intervalo 300 km: no aparece en el aviso faltando 171; sí faltando 100.
- [ ] **RP-71** «Próximo mantenimiento a los» = 956 manda sobre el cálculo en la ficha y en la lista.
- [ ] **RP-69** Mi agente › Mi equipo: tocar a un chofer abre el panel; «Recordarle» una vez; «Escribirle» abre el chat.
- [ ] **RP-69** Sin duplicados en quien tiene dos roles; no sale «QA chofer_transportista».
- [ ] **OK visual** del panel de Mi equipo y del campo de próximo km (maqueta EHhRRxN2TwDwNdWy3wmVTG). Sin CSS nuevo.
