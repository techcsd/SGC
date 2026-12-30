# QA release 1.252.0 — ronda EO (29-dic-2026)

Probado por máquina (30-dic): build, 876 pruebas web, 767 de edges, guardianes, pruebas SQL de dev y el recorrido completo de Reuniones contra dev con la edge en local (grabación, acta, rehacer, retranscribir un acta aprobada, fotos, quién es quién).
**Sin probar por una persona:** nada de lo de abajo. Vistas nuevas **pendientes de OK visual**.

## Antes de probar (despliegues a dev)
- [ ] Edges: `reunion-procesar`, `reunion-preguntar`, `rrhh-drive-sugerencias`, `mcp`.

## EO1 · Oficina
- [ ] Con sesión recién cargada (sin abrir Tecnología), Mi agente › Oficina 3D: los nombres flotan sobre cada persona, con el conteo separado.
- [ ] Tecnología › Oficina 3D se ve igual que antes.
- [ ] Persona de mi equipo: editar el mensaje y «Recordarle»; llega y el botón queda «Ya se le recordó hoy».
- [ ] «Escribirle» abre el chat 1 a 1; «Ver detalle en Mi equipo» abre esa persona.
- [ ] A quien le pregunté: «Insistir» envía. Mi escritorio: «Pedirle algo» abre Mensajes.
- [ ] Al abrir el panel el foco va a él y Esc lo cierra.

## EO2 · RRHH › Ingreso
- [ ] Empleado con ingreso hoy aparece en «Ingresos en curso»; uno de hace 1 año no.
- [ ] Candidato a contratado con empleado: se abre su ingreso.
- [ ] Contacto de emergencia, AFP/ARS, banco, usuario y laptop se marcan solos.
- [ ] Subir cédula y foto: quedan en documentos del empleado; «Ver» abre el archivo.
- [ ] «Completar», «No aplica» y «Reabrir» actualizan el «N de M».
- [ ] Imprimir / guardar PDF: carta, blanco y negro, dos firmas y fecha.
- [ ] El empleado entra por Configuración › Cuenta › Tu ingreso y solo marca visto en el bloque 4.
- [ ] Carpetas sugeridas «N de M con este rol», o «Tecnología debe conectar Google Drive»; pedirlas dos veces deja una sola tarea.
- [ ] Claude: `ingreso_empleado` devuelve el estado; sin permiso no se ve el de otro.

## EO4 · Fotos
- [ ] Veo mis fotos; agrego varias; quito una; veo las de los demás.
- [ ] APK actual: dos fotos seguidas en la misma nota quedan las dos.

## EO6 · Grabar desde la web
- [ ] Grabar 7 min (dos partes), pausar, terminar: sale el acta.
- [ ] Cortar el wifi antes de terminar: «Subir lo pendiente» y al volver la señal sube.
- [ ] Cerrar la pestaña grabando: el navegador avisa; al volver aparece «Subir lo pendiente».
- [ ] Arrastrar un audio.

## EO7 / EO8 / EO10 / EO11 · Acta
- [ ] «Claude Enterprise» sale bien escrito.
- [ ] Un acuerdo dicho con nombre sale «lo dijo él»; uno supuesto, «por confirmar».
- [ ] «¿Quién es quién?» → guardar rehace el acta y agrega participantes.
- [ ] Resumen con bloques plegables, cifras y fechas; un acta vieja se ve como antes.
- [ ] «Volver a procesar» (las dos opciones); en un acta aprobada pide confirmación; «Versiones anteriores» muestra la previa.

- [ ] Grabar dos veces la misma reunión: el acta suma las dos.
- [ ] En un acuerdo «por confirmar», elegir responsable y aprobar: sale la tarea.
- [ ] Escribir una nota sin guardar y agregar una foto: la nota no se borra.

## EO9 · Controles
- [ ] Pestañas, botones de archivo y selector de responsable con estilo del sistema.

## EO-H1
- [ ] Tecnología abre `/notas/<id de dev note>` y llega a Dev notes con las fotos; otra persona la ve de solo lectura.
