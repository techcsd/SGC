/** EG7 — los productos duplicados de Odoo («… (copia)») confunden al despachar: se marcan y los sin existencia bajan. */
export function esPosibleDuplicado(nombre: string | null | undefined): boolean {
  return /\(\s*copia\b[^)]*\)/i.test(nombre ?? '');
}

/** Los que tienen existencia primero (mayor a menor); 0 y sin dato al final. Estable: respeta el orden de la búsqueda. */
export function ordenarConExistenciaPrimero<T extends { disponible?: number | null }>(filas: readonly T[]): T[] {
  const conExistencia = (f: T) => (f.disponible ?? 0) > 0;
  return filas
    .map((f, i) => ({ f, i }))
    .sort((a, b) => Number(conExistencia(b.f)) - Number(conExistencia(a.f)) || (conExistencia(a.f) ? (b.f.disponible ?? 0) - (a.f.disponible ?? 0) : 0) || a.i - b.i)
    .map((x) => x.f);
}
