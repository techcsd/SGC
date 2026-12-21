# Release 1.247.2 — CSD Chat en App móvil (21-dic-2026)

- Equipo/tester: Claude (build local)
- Versión de origen: 1.247.1
- Resultado: PARCIAL — falta verla en navegador; el APK de CSD Chat aún no está publicado (lo compila la sesión csd-app)
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] **Build** `ng build` pasa (1.247.2) y guards version-notes, i18n (en/ht 9485/9485) y cobertura-conector en verde. _(local)_
- [ ] App móvil › sección «CSD Chat»: botón «Abrir CSD Chat», QR y pasos de iPhone/PC visibles.
- [ ] Con `app-releases/chat/version.json` publicado (`{versionName,url}`), aparece «Descargar CSD Chat» (APK).
- [ ] Sin ese archivo, aparece el aviso «aún no está publicado» y el resto funciona.
