# Release 1.246.3 — Minuta del acta por correo con PDF (18-dic-2026)

- Equipo/tester: Claude (navegador local contra sgc-dev)
- Versión de origen: 1.246.2
- Resultado: OK
- Probado por: Claude · 2026-12-18
- Fecha: 2026-12-18

- [x] **Envío** «Reenviar minuta» en la reunión aprobada: la edge `reunion-minuta` envió el correo por Resend (1 destinatario, registrado en `correo_uso` tipo `reunion_minuta`) y marcó `enviada_at`. _(navegador + BD, dev)_
- [x] **Sin correos válidos** (participantes con correo `.local`): avisa «Ningún participante tiene un correo válido…» y NO marca enviada. _(navegador, dev)_
- [x] **PDF** minuta válida, paginada y sin caracteres fuera de WinAnsi. _(deno test reunion-minuta/pdf.test.ts)_
- [ ] Abrir el correo recibido (Tecnología en dev) y revisar el PDF adjunto — casilla de Xaviel.
