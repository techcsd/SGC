/**
 * EI3 — extrae el número de carnet del texto que entrega el escáner o el lector USB.
 * Acepta la URL del QR (`https://…/verificar/CSD-000009`, prod o dev, con o sin query/hash) y el número suelto.
 * Devuelve null si el texto no parece un número de carnet (basura).
 */
export function parsearCarnetEscaneado(texto: string | null | undefined): string | null {
  const t = (texto ?? '').trim();
  if (!t || t.length > 300) return null;
  const sinQuery = t.replace(/[?#].*$/, '').replace(/\/+$/, '');
  const ultimo = sinQuery.slice(sinQuery.lastIndexOf('/') + 1).trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(ultimo) ? ultimo : null;
}
