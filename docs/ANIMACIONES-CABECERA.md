# Animaciones de cabecera (EC5)

Contrato **web ↔ app** (PROMPT-161): los mismos ids, la misma lista de módulos y los mismos tamaños. El diseño es el mock aprobado de
Claude Design (`Main` + `Modulos`); el SVG y los keyframes se portaron sin cambios de forma (solo los colores pasaron a variables).

## Dónde vive en la web
| Pieza | Archivo |
|---|---|
| Componente `app-saludo-animado` (18 SVG inline, `variante` + `tamano`) | `src/shared/ui/saludo-animado/` |
| Mapa ruta → variante (UN solo archivo) + tipos | `src/shared/motion/cabecera-animada.ts` |
| Inserción junto al primer `<h1>` de cada pantalla (sin editar plantillas) | `src/shared/services/cabecera-animada.service.ts` (lo inicia el shell) |
| Id de movimiento / catálogo | `cabecera-animada` en `src/shared/motion/catalogo-movimiento.ts` (nivel **base**) |
| Preferencia por persona | `usuario_preferencias.animaciones_cabecera` (default `true`) vía `set_mi_preferencia('animaciones_cabecera', 'true'\|'false')` |
| Interruptor | Configuración › Apariencia › «Animaciones de cabecera» |

## Variantes (ids) y módulos
| id | Módulo / pantallas | Dibujo (mock) |
|---|---|---|
| `grua` | **Dashboard** (72 px), Configuración, Perfil, Dudas, Soporte y toda pantalla sin módulo | Grúa torre (pluma ±2.5° en 6 s, bloque sube/baja 9 px en 4.5 s) |
| `flota` | Flota, Transporte, Incentivos, Mi rendimiento, Solicitud de movimiento | Camión que rueda |
| `inventario` | Inventario | Cajas que se apilan |
| `compras` | Compras | Carrito que se mece |
| `bitacora` | Bitácora | Línea que se escribe |
| `gerencia` | Dirección / Gerencia | Barras que crecen |
| `rrhh` | RRHH | Equipo que se mece |
| `proyectos` | Proyectos, Obra | Edificio que se ilumina |
| `documentos` | Documentos | Sello que se estampa |
| `legal` | Legal | Balanza que se equilibra |
| `ingenieria` | Ingeniería (pagos) | Escuadra que oscila |
| `tareas` | Tareas y **Notas** (sin variante propia en el mock) | Checks que se marcan |
| `reuniones` | Reuniones | Reloj en marcha |
| `tecnologia` | Tecnología | Chip con luz que late |
| `developer` | Tecnología › Notas de desarrollo / QA / Issues | Cursor que parpadea |
| `sistema` | Administración | Engranaje lento |
| `compa` | Asistente / Claude | La mascota, sin saludar |
| `mensajes` | Mensajes | Puntos escribiendo |

La opción B del mock (Compa saludando) y la C (sol) **no** se usan: la respuesta de Xaviel fue «A · Grúa torre».

## Tamaños
`72` solo junto a «Bienvenido» del Dashboard · `40` junto al título de cada pantalla (módulo y pantallas internas heredan la variante de su
módulo) · `32` reservado para el respaldo de barra superior (no se usa hoy).

## Reglas
- Solo `transform` / `opacity` / `stroke-dashoffset`. Decorativa: `aria-hidden="true"`, sin foco, sin texto alternativo.
- Quieta con `prefers-reduced-motion` y con «movimiento reducido» (`html.motion-reduced`), con la pestaña oculta y fuera de pantalla.
- Máximo un movimiento de este tipo por pantalla. En móvil ≤ 480 px se oculta junto al título (no le quita espacio).
- Una ruta de primer nivel nueva **debe** agregarse a `VARIANTE_POR_SEGMENTO`: la prueba `cabecera-animada.spec.ts` recorre todas las rutas del
  menú del shell y falla si alguna no tiene variante explícita.

## Para la app (csd-app)
Misma lista de ids, mismo mapa módulo → variante, mismo ajuste por persona (`animaciones_cabecera`, ya viaja en `mis_preferencias()`).
Los SVG/keyframes se pueden copiar de `saludo-animado.html` / `saludo-animado.scss` (colores por variables `--sa-*`; hay una paleta clara y una oscura).
