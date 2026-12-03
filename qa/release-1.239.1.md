# Release 1.239.1

- Equipo/tester: Xaviel
- Qué se probó: fix del agente Ingeniero en RRHH › Ausencias (los días laborables se recalculan al cambiar fechas; tiene spec propio) y activación del correo de respaldo con Brevo (dominio autenticado, envío real recibido en Recibidos de tecnologia@, y conmutación Resend→Brevo probada en dev con la llave de Resend inválida a propósito: salió por Brevo).
- Versión de origen: 1.239.0
- Resultado: **OK — Xaviel ordenó en el chat de la sesión "si, corre de dev a prod, ya es tiempo" (2026-12-03), tras ver que el PR a main llevaba el fix de ausencias (#403) y los docs de Brevo.**
- Fecha: 2026-12-03
- Probado por: Xaviel (OK en chat) · el fix de ausencias no se probó a mano en pantalla; solo spec automático (ver nota)

## Casillas

- [x] Spec `ausencias.spec.ts` del agente pasa.
- [x] Correo de prueba por Brevo recibido en la bandeja de Tecnología (no en spam).
- [x] Conmutación Resend→Brevo en dev: `por_proveedor: {brevo: 1}`.
- [ ] Ausencias en pantalla (dev.sgcconstructorasd.com): cambiar fechas y ver que los días se actualizan — pendiente de ojo humano tras el deploy.

> Nota: OK dado en el chat de la sesión, mismo patrón que 1.217.0. Sin migraciones ni edges nuevas en esta versión (EE1, Vault y secrets de Brevo ya están en prod).
