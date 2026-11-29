// Lote del worker odoo-sync: el lease debe cubrir el PEOR caso del lote completo (si no, un 2.º worker reclama eventos en curso y duplica pickings).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { LEASE_SEGUNDOS, LIMITE_LOTE, limiteLote, PEOR_EVENTO_SEGUNDOS } from "./odoo-lote.ts";

Deno.test("lote: el peor caso del lote entra en el lease con holgura", () => {
  assert(LIMITE_LOTE * PEOR_EVENTO_SEGUNDOS < LEASE_SEGUNDOS, `${LIMITE_LOTE}x${PEOR_EVENTO_SEGUNDOS}s >= ${LEASE_SEGUNDOS}s`);
  assert(LEASE_SEGUNDOS <= 900); // tope de sgc.odoo_v1_reclamar_eventos
});

Deno.test("limiteLote: por defecto y tope; ignora basura (el cron manda 20)", () => {
  assertEquals([limiteLote(undefined), limiteLote(20), limiteLote(2), limiteLote(0), limiteLote(-3), limiteLote("9"), limiteLote(NaN), limiteLote(2.7)],
    [LIMITE_LOTE, LIMITE_LOTE, 2, LIMITE_LOTE, LIMITE_LOTE, LIMITE_LOTE, LIMITE_LOTE, 2]);
});
