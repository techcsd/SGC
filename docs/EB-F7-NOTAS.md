# EB F7 — Notas 1–4: verificación (28-nov-2026)

Sin secretos ni datos reales: el smoke de EB2 usó una imagen **sintética** (datos inventados) y el de EB4 un archivo de prueba que se borró.

| Nota | Estado | Evidencia |
|---|---|---|
| **EB1** Proveedores de tecnología (puertas/cerraduras) | **Pendiente de dato** (el módulo funciona) | Prod solo tiene 5 proveedores (Google Cloud, Google Firebase, Resend, Supabase, Vercel; todos de API, origen `backfill`). Búsqueda de `cerradura\|puerta\|acceso\|keypad\|canpro\|rfid\|token` en cotizaciones, equipos, trabajos, facturas, proveedores y contactos de prod: **0 candidatos reales** (5 falsos positivos: equipos DJI del 28-oct por «control remoto»/«acceso»). `buscar_tec_proveedores` ya busca en nombre, servicio, etiquetas, contactos, trabajos, facturas y cotizaciones, y el alta de proveedor no exige cotización: no hay nada que corregir. **Falta de Xaviel: nombre y teléfono del proveedor** (no se dio de alta nada). |
| **EB2** Personal de obra, cédulas (`leer-cedulas-lote`) | **Funciona** (dev) | Smoke como `qa_admin` (con consentimiento de IA) con una cédula sintética: `ok:true`, `tipo_imagen: cedula_frente`, número `000-0000000-0`, nombre y apellido leídos, nacionalidad, `confianza 0.95` (mínimo 0.85), modelo `claude-haiku-4-5`. Sin cambios de código. No se repitió en prod (necesitaría una sesión de prod con consentimiento): el código es el mismo. |
| **EB3** Ver F8/F0.5 | Hecho en F8 | Oficina 3D (1.227.0). |
| **EB4** Logo de «Empresa» | **Funciona** (política y repro por API en dev) | Políticas de `storage.objects` en prod para `sgc-avatars/empresa/`: SELECT (todos), INSERT/UPDATE/DELETE solo admin. Repro en dev: admin sube y lee el logo (200/200); un usuario NO admin lo **lee** (200) y **no puede subir** (403 RLS); archivos de prueba borrados. La web servida es ≥ 1.225.1 (hoy 1.232.0). Si Xaviel aún ve «0/1», es un build anterior en caché: **Ctrl+F5**. No se probó en navegador. |
