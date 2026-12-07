// deno-lint-ignore no-explicit-any
type Any = any;

/** EG2 — suma de renglones y verificación aritmética (±1 de tolerancia por redondeo). */
export function verificarMontos(lectura: Any): { subtotal_calculado: number | null; cuadra: boolean | null } {
  const arts: Any[] = Array.isArray(lectura?.articulos) ? lectura.articulos : [];
  let suma = 0;
  let hay = false;
  for (const a of arts) {
    const c = Number(a?.cantidad ?? 1);
    const p = Number(a?.precio);
    if (Number.isFinite(p)) {
      suma += (Number.isFinite(c) && c > 0 ? c : 1) * p;
      hay = true;
    }
  }
  const subtotalCalc = hay ? Math.round(suma * 100) / 100 : null;
  const total = Number(lectura?.total);
  const itbis = Number(lectura?.itbis ?? 0);
  const sub = Number(lectura?.subtotal ?? subtotalCalc);
  let cuadra: boolean | null = null;
  if (Number.isFinite(total) && Number.isFinite(sub)) {
    cuadra = Math.abs(sub + (Number.isFinite(itbis) ? itbis : 0) - total) <= 1;
  }
  return { subtotal_calculado: subtotalCalc, cuadra };
}
