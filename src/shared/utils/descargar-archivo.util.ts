/** EB-18 — extensión del archivo según la URL (sin query) o el tipo MIME; 'jpg' por defecto. */
export function extensionDe(url: string, mime?: string): string {
  const m = /\.([a-z0-9]{2,5})(?:$|\?)/i.exec(url.split('#')[0]);
  if (m) return m[1].toLowerCase();
  if (mime?.startsWith('image/')) return mime.slice(6).replace('jpeg', 'jpg').replace('+xml', '');
  return 'jpg';
}

/** EB-18 — nombre de archivo seguro: letras, números, guion y punto. */
export function nombreArchivoSeguro(base: string, ext: string): string {
  const limpio = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return `${limpio || 'archivo'}.${ext}`;
}

/**
 * EC1 — agrega `download=<nombre>` a una URL de Storage de Supabase (firmada o pública): el servidor responde con
 * `Content-Disposition: attachment`, así el navegador GUARDA el archivo sin abrir ventana y sin `fetch` (sin CORS).
 * Es lo mismo que hace `createSignedUrl(path, ttl, { download })`; el token firmado no cubre la query, no se invalida.
 * Devuelve null si la URL no es de Storage (otro origen: no se puede forzar el nombre desde aquí).
 */
export function urlConDescarga(url: string, nombre: string): string | null {
  try {
    const u = new URL(url, typeof location !== 'undefined' ? location.href : 'https://x.invalid');
    if (!/\/storage\/v1\/object\/(sign|public|authenticated)\//.test(u.pathname)) return null;
    u.searchParams.set('download', nombre);
    return u.toString();
  } catch {
    return null;
  }
}

/** Dispara la descarga de una URL con `Content-Disposition: attachment` en un iframe oculto (si la URL falla, la página no se mueve). */
function dispararDescargaOculta(href: string): void {
  const f = document.createElement('iframe');
  f.style.display = 'none';
  f.setAttribute('aria-hidden', 'true');
  f.src = href;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 60_000);
}

/**
 * EC1 (rehace EB-18) — descarga REAL de un archivo de Storage. Vía 1: URL con `download=` + iframe oculto (sin fetch, sin CORS,
 * sin ventana). Vía 2 (URL de otro origen o sin Storage): Blob con `res.ok` comprobado. NUNCA abre la imagen en otra ventana:
 * si todo falla devuelve false y el llamador avisa con un mensaje claro.
 */
export async function descargarUrl(url: string, nombreBase: string): Promise<boolean> {
  const nombre = nombreArchivoSeguro(nombreBase, extensionDe(url));
  const directa = urlConDescarga(url, nombre);
  if (directa) {
    // Una firma vencida respondería un error JSON dentro del iframe sin que nadie lo vea: se comprueba antes (si el HEAD no se
    // puede hacer, p. ej. CORS, se intenta igual).
    try {
      const h = await fetch(directa, { method: 'HEAD' });
      if (!h.ok) return false;
    } catch { /* sin HEAD: se intenta igual */ }
    dispararDescargaOculta(directa);
    return true;
  }
  try {
    const r = await fetch(url);
    if (!r.ok) return false;
    const blob = await r.blob();
    descargarBlob(blob, nombreArchivoSeguro(nombreBase, extensionDe(url, blob.type)));
    return true;
  } catch {
    return false;
  }
}

/** EB-9 — guarda un Blob ya generado en memoria con un nombre dado (sin abrir pestañas). */
export function descargarBlob(blob: Blob, nombre: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
