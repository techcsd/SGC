import { AlquilerEstadoCuenta } from '../services/alquiler.service';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v: number, dec = 1) => Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** EM10 — estado de cuenta como documento propio (carta) para imprimir o «Guardar como PDF». */
export function estadoCuentaHtml(k: AlquilerEstadoCuenta, info: { cliente: string; maquina: string; obra: string | null }): string {
  const filas = k.dias
    .map((d) => `<tr><td>${esc(d.fecha)}</td><td class="n">${num(d.horas)}</td><td>${esc(d.talonario ?? '—')}</td><td>${esc(d.que_hizo)}</td></tr>`)
    .join('');
  const minimo = k.minimo_horas ? `<tr><td>Mínimo</td><td class="n">${num(k.minimo_horas)} h por ${k.minimo_periodo === 'dia' ? 'día' : 'mes'}</td></tr>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Estado de cuenta ${esc(k.contrato)}</title>
<style>
  @page { size: letter; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; font-size: 12px; margin: 0; }
  h1 { font-size: 17px; margin: 0 0 2px; }
  .sub { color: #555; margin: 0 0 14px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #ddd; vertical-align: top; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .n { text-align: right; white-space: nowrap; }
  .resumen { width: 55%; margin-left: auto; }
  .total td { font-size: 15px; font-weight: 700; border-top: 2px solid #1a1a1a; }
</style></head><body>
<h1>CONSTRUCTORA SD — Estado de cuenta de alquiler ${esc(k.contrato)}</h1>
<p class="sub">Cliente: ${esc(info.cliente)} · Máquina: ${esc(info.maquina)}${info.obra ? ` · Obra: ${esc(info.obra)}` : ''}<br>Del ${esc(k.desde)} al ${esc(k.hasta)}</p>
<table><thead><tr><th>Fecha</th><th class="n">Horas</th><th>Talonario</th><th>Qué hizo</th></tr></thead>
<tbody>${filas || '<tr><td colspan="4">Sin días aprobados en este rango.</td></tr>'}</tbody></table>
<table class="resumen">
  <tr><td>Horas aprobadas</td><td class="n">${num(k.horas)}</td></tr>
  ${minimo}
  <tr><td>Horas facturables</td><td class="n">${num(k.horas_facturables)}</td></tr>
  <tr><td>Tarifa por hora</td><td class="n">RD$ ${num(k.tarifa_hora, 2)}</td></tr>
  <tr class="total"><td>Total (sin ITBIS)</td><td class="n">RD$ ${num(k.total, 2)}</td></tr>
  <tr><td>Combustible</td><td class="n">${num(k.galones)} gal</td></tr>
</table>
${k.pendientes_de_aprobar > 0 ? `<p>${k.pendientes_de_aprobar} día(s) sin aprobar no están incluidos.</p>` : ''}
<script>window.onload=function(){setTimeout(function(){window.print();},250);};</script>
</body></html>`;
}
