// EJ3 — «Chrome · Windows» legible a partir de un user-agent (para el registro de accesos del Vault).
export function dispositivoLegible(ua: string | null | undefined): string {
  if (!ua) return '—';
  const nav = /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : /okhttp|Dalvik|Capacitor/i.test(ua) ? 'App SGC'
    : 'Navegador';
  const so = /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iOS/.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;
  return so ? `${nav} · ${so}` : nav;
}
