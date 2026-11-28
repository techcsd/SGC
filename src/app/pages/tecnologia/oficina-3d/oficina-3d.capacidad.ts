// EB-F8 — ¿puede este equipo mostrar la escena 3D? Si no, la lista (que es la fuente de verdad) es la vista por defecto.

export interface Capacidad {
  /** Hay WebGL utilizable. */
  webgl: boolean;
  /** WebGL por software (SwiftShader/llvmpipe…): funciona pero va lento. */
  lento: boolean;
  /** El usuario pidió menos movimiento (sistema o ajuste de SGC). */
  menosMovimiento: boolean;
  /** Pantalla pequeña / táctil de teléfono. */
  movil: boolean;
}

const RE_SOFTWARE = /swiftshader|llvmpipe|software|microsoft basic render/i;

export function detectarCapacidad(win: Window = window, doc: Document = document): Capacidad {
  let webgl = false;
  let lento = false;
  try {
    const c = doc.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      webgl = true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const render = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : '';
      lento = RE_SOFTWARE.test(render);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    webgl = false;
  }
  const menosMovimiento =
    !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches || doc.documentElement.classList.contains('motion-reduced');
  const movil = !!win.matchMedia?.('(max-width: 768px)').matches;
  return { webgl, lento, menosMovimiento, movil };
}

/** ¿Arranca en 3D sin que el usuario lo pida? Solo en un equipo con GPU real, sin pedir menos movimiento y fuera del móvil. */
export function arrancaEn3D(c: Capacidad): boolean {
  return c.webgl && !c.lento && !c.menosMovimiento && !c.movil;
}
