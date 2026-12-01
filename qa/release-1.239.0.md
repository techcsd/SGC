# Release 1.239.0
- Equipo/tester: Claude Code (ronda ED 01-dic-2026), por instrucción de Xaviel ("do the test by urself" / "promote it to main")
- Qué cambia: ver `release-notes.json` web.1.239.0 y `docs/ED-RONDA-DIAGNOSTICO.md` (veto de personal de obra, CORS Vercel legado, Nómina/Combustible/Transferencias, agentes de Flota/Inventario, requisición con «Comprar», correo Resend→Brevo, tareas a agentes).
- Qué se probó:
  - Navegador headless (Playwright, `qa/ed-ronda.smoke.mjs`) contra sgc-dev con `ng serve` local: Artículos, Categorías, Combustible, Transferencias, Vetados, Oficina Flota, Oficina Inventario y Soporte cargan sin error de página ni «[transporte]» (usuario qa_admin). Nómina carga con qa_direccion y redirige a 403 con qa_admin (diseño: sin bypass de admin). Agentes carga con qa_admin y redirige a 403 con qa_direccion (solo admin).
  - Build con todos los guards; `ng test` 624 pruebas; `verify-i18n` 0 fallos; Deno (correo, cors, agentes) 34 pasan.
  - Dev: 8 migraciones ed-* aplicadas y 27 edges desplegadas; preflight CORS OK; `correos-reintentar` en modo dry; 5 agentes de ámbito corren.
- Qué NO se probó: clics de punta a punta (vetar, aprobar con «Comprar», convertir en tarea), envío real por Brevo (sin llave), validación en teléfono real, medición de red/JS (ED7).
- Versión de origen (si se prueba una actualización): 1.238.1
- Resultado: OK con las salvedades de arriba
- Fecha: 2026-12-01
- OK: Xaviel pidió promover a main al terminar la prueba 2026-12-01
- [x] Build y tests
- [x] Pantallas de la ronda en navegador (dev)
- [ ] Flujos con clic (veto, requisición «Comprar», tarea a agente) con Raykler/Sonia
Probado por: Claude Code · 2026-12-01
